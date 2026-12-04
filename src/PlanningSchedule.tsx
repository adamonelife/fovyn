import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {CalendarDays,ChevronLeft,ChevronRight,Clock,Plus,X,Check,AlertCircle,ArrowRight} from 'lucide-react';
import {DialogLayer} from './ui';
import {fovynDateKey,shiftDateKey,dateWeekday} from './fovynDate';
import {captureLocalTime,captureLocalTimestamp} from './quickCaptureTime';
import {loadWeek} from './weeklyRepository';
import {categoriesForWeek,displayAmount,monday} from './weeklyDomain';
import {loadQuickCaptureOptions,quickCaptureRouteIdentity,type QuickCaptureOption} from './quickCaptureRouting';
import {loadPlannedActivities,createPlannedActivity,savePlannedOccurrence,endPlannedActivitySeries} from './plannedActivityRepository';
import type {PlannedActivityInput,PlannedOccurrence} from './plannedActivityDomain';
import {useCalendar,CalendarConnectionPanel} from './calendarConnection';
import {subscribeActivityChanges} from './activityInvalidation';
import {conflictsFor,intersectsDate,plannedBlock,potentialOpenings,scheduleTargets,type TimeBlock} from './planningScheduleDomain';
import type {ActivityFact} from './activityProjection';
import type {Task} from './adam/planning';
import './planning-schedule.css';

export type PlanningCaptureRequest={initialCategoryKey?:string;initialDate?:string;initialAmount?:number;plannedOccurrence?:PlannedOccurrence};
type Props={ownerId:string;isTest:boolean;timezone:string;initialCategoryKey?:string;initialDate?:string;openCapture:(request:PlanningCaptureRequest)=>void;openTraining?:(occurrence?:PlannedOccurrence)=>void;tasks?:Task[]};
type Draft={id:string;optionKey:string;categoryKey?:string;date:string;time:string;amount:string;duration:string;recurrence:PlannedActivityInput['recurrence'];weekdays:number[];endDate:string;occurrence?:PlannedOccurrence};
const statusLabel:Record<PlannedOccurrence['status'],string>={planned:'Planned',in_progress:'In progress',completed:'Completed',skipped:'Skipped',cancelled:'Cancelled'};
const days=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const labelDate=(date:string,full=false)=>new Intl.DateTimeFormat(undefined,{timeZone:'UTC',weekday:full?'long':'short',day:'numeric',month:'short'}).format(new Date(`${date}T12:00:00Z`));
const displayRange=(week:string)=>`${labelDate(week)} – ${labelDate(shiftDateKey(week,6))}`;
const clock=(iso:string,zone:string)=>new Intl.DateTimeFormat(undefined,{timeZone:zone,hour:'numeric',minute:'2-digit'}).format(new Date(iso));
const timeLabel=(o:PlannedOccurrence)=>o.startTime?`${o.startTime.slice(0,5)}${o.durationMinutes?` · ${displayAmount(o.durationMinutes)}m`:''}`:'Anytime';
const live=(o:PlannedOccurrence)=>o.status==='planned'||o.status==='in_progress';
const isSingle=(o:QuickCaptureOption)=>o.route==='training'||o.route==='rehab';
const eligible=(o:QuickCaptureOption)=>o.categoryKey!==null&&o.route!=='nutrition'&&o.route!=='module';
const amountLabel=(o:QuickCaptureOption)=>isSingle(o)?'session':o.unit||'amount';
const amountFor=(o:QuickCaptureOption)=>String(isSingle(o)?1:o.defaultAmount||1);
const durationFor=(o:QuickCaptureOption)=>o.measurement==='duration'?String(o.defaultAmount||30):o.route==='training'?'60':o.route==='rehab'?'15':'';
const draftFor=(date:string,categoryKey?:string,time=''):Draft=>({id:crypto.randomUUID(),optionKey:categoryKey??'',categoryKey,date,time,amount:'',duration:'',recurrence:'none',weekdays:[dateWeekday(date)],endDate:''});
const errorText=(reason:unknown)=>reason instanceof Error?reason.message:'Could not load planning data. Please retry.';

export default function PlanningSchedule({ownerId,isTest,timezone,initialCategoryKey,initialDate,openCapture,openTraining,tasks=[]}:Props){
 const today=fovynDateKey(timezone),[date,setDate]=useState(initialDate||today),[view,setView]=useState<'day'|'week'>('day'),week=monday(date),end=shiftDateKey(week,7);
 const rangeKey=JSON.stringify([ownerId,isTest,week,timezone]);
 const [storedOccurrences,setOccurrences]=useState<PlannedOccurrence[]>([]),[storedActual,setActual]=useState<Awaited<ReturnType<typeof loadWeek>>>(),[planLoadedKey,setPlanLoaded]=useState(''),[actualLoadedKey,setActualLoaded]=useState(''),[planError,setPlanError]=useState(''),[actualError,setActualError]=useState(''),[revision,setRevision]=useState(0);
 const planLoaded=planLoadedKey===rangeKey,occurrences=planLoaded?storedOccurrences:[],actual=actualLoadedKey===rangeKey?storedActual:undefined;
 const [draft,setDraft]=useState<Draft|undefined>(()=>initialCategoryKey?draftFor(initialDate||today,initialCategoryKey):undefined),[options,setOptions]=useState<QuickCaptureOption[]>([]),[optionsDate,setOptionsDate]=useState(''),[optionError,setOptionError]=useState(''),[formError,setFormError]=useState(''),[working,setWorking]=useState(false),guard=useRef(false),[notice,setNotice]=useState('');
 const [detail,setDetail]=useState<PlannedOccurrence>(),[closingSeries,setClosingSeries]=useState(false);
 const calendar=useCalendar(ownerId,isTest,week,end,timezone);
 const refresh=()=>setRevision(v=>v+1);
 useEffect(()=>{let active=true;setPlanLoaded('');setOccurrences([]);setPlanError('');setActual(undefined);setActualLoaded('');setActualError('');
  // One preceding date is required for an overnight reserved plan extending
  // into the first day. Weekly target totals separately filter by this week.
  void loadPlannedActivities(ownerId,isTest,shiftDateKey(week,-1),end).then(value=>{if(active){setOccurrences(value);setPlanLoaded(rangeKey)}}).catch(reason=>{if(active)setPlanError(errorText(reason))});
  void loadWeek(ownerId,week,timezone).then(value=>{if(active){setActual(value);setActualLoaded(rangeKey)}}).catch(reason=>{if(active)setActualError(errorText(reason))});
  return()=>{active=false};
 },[ownerId,isTest,week,timezone,revision]);
 useEffect(()=>subscribeActivityChanges(refresh,['planned_activities','planned_activity_occurrences','weekly_activity_entries','training_sessions','tracking_records','hobby_entries','cardio_entries']),[ownerId,isTest]);
 const renderedScope=useRef(`${ownerId}:${isTest}`);renderedScope.current=`${ownerId}:${isTest}`;const mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 const draftDate=draft?.date??'';
 useEffect(()=>{if(!draftDate||draft?.occurrence)return;let active=true;setOptionsDate('');setOptionError('');
  void loadQuickCaptureOptions(ownerId,isTest,draftDate).then(values=>{if(!active)return;const next=values.filter(eligible);setOptions(next);setOptionsDate(draftDate);setDraft(previous=>{if(!previous||previous.occurrence||previous.date!==draftDate)return previous;const exact=next.find(o=>o.key===previous.optionKey),matches=next.filter(o=>o.categoryKey===previous.categoryKey),choice=exact??(matches.length===1?matches[0]:undefined);return choice?{...previous,optionKey:choice.key,amount:previous.amount||amountFor(choice),duration:previous.duration||durationFor(choice)}:{...previous,optionKey:'',amount:'',duration:''}})}).catch(reason=>{if(active)setOptionError(errorText(reason))});
  return()=>{active=false};
 },[ownerId,isTest,draftDate,revision,Boolean(draft?.occurrence)]);
 const selectedOption=options.find(o=>o.key===draft?.optionKey);
 const calendarBlocks=useMemo(()=>calendar.events.map(event=>({key:`calendar:${event.calendarId}:${event.id}`,title:event.title,startAt:event.startAt,endAt:event.endAt,busy:event.busy})),[calendar.events]);
 const planBlockMap=useMemo(()=>new Map(occurrences.map(o=>[o.key,plannedBlock(o,timezone)])),[occurrences,timezone]);
 const planBlocks=useMemo(()=>[...planBlockMap.values()].flatMap(b=>b?[b]:[]),[planBlockMap]);
 const blocks=[...calendarBlocks,...planBlocks];
 const targets=actual? scheduleTargets(categoriesForWeek(actual.versions,week),actual.entries,actual.training,actual.existing,occurrences,week,end,timezone):[];
 const facts=(actual?.supplements??[]).filter(f=>f.categoryKey!=='nutrition');
 const activeLinked=new Set(occurrences.filter(o=>o.status==='completed'&&o.actualSource&&o.actualId).map(o=>`${o.actualSource}:${o.actualId}`));
 const shownDays=view==='week'?Array.from({length:7},(_,i)=>shiftDateKey(week,i)):[date];
 const validPlanTimes=occurrences.every(o=>!live(o)||!o.startTime||!o.durationMinutes||Boolean(planBlockMap.get(o.key)));
 const completeness=calendar.complete&&planLoaded&&validPlanTimes;
 const potential=potentialOpenings(date,timezone,blocks,completeness);
 const suggested=potential.slots.find(s=>Date.parse(s.endAt)-Math.ceil(Date.parse(s.startAt)/60000)*60000>=30*60000);
 const suggestedLocal=suggested?captureLocalTime(timezone,new Date(Math.ceil(Date.parse(suggested.startAt)/60000)*60000)).slice(11):'';
 const navigate=(delta:number)=>{setDate(d=>shiftDateKey(d,delta*(view==='week'?7:1)));setNotice('')};
 const newDraft=(forDate=date,categoryKey?:string,time='')=>{setFormError('');setOptionsDate('');setDetail(undefined);setDraft(draftFor(forDate,categoryKey,time));};
 const editOccurrence=(o:PlannedOccurrence)=>{setDetail(undefined);setFormError('');setDraft({id:o.activity.id,optionKey:o.activity.option_key,categoryKey:o.activity.category_key,date:o.date,time:o.startTime?.slice(0,5)??'',amount:String(o.activity.amount),duration:o.durationMinutes==null?'':String(o.durationMinutes),recurrence:o.activity.recurrence,weekdays:o.activity.weekdays,endDate:o.activity.ends_on??'',occurrence:o});};
 const updateDraft=(patch:Partial<Draft>)=>setDraft(previous=>previous?{...previous,...patch}:previous);
 const chooseOption=(key:string)=>{const option=options.find(o=>o.key===key);updateDraft({optionKey:key,categoryKey:option?.categoryKey??undefined,amount:option?amountFor(option):'',duration:option?durationFor(option):''})};
 const launch=(o:PlannedOccurrence)=>{setDetail(undefined);const workout=o.activity.category_key==='gym';if(workout&&openTraining)openTraining(o);else openCapture({initialCategoryKey:o.activity.option_key,initialDate:o.date,initialAmount:o.activity.amount,plannedOccurrence:o})};
 async function mutate(fn:()=>Promise<unknown>,message:string,after?:()=>void){if(guard.current)return false;guard.current=true;setWorking(true);setFormError('');const scope=renderedScope.current;const active=()=>mounted.current&&scope===renderedScope.current;try{await fn();if(!active())return false;setNotice(message);refresh();after?.();return true}catch(reason){if(active())setFormError(errorText(reason));return false}finally{guard.current=false;if(active())setWorking(false)}}
 const changeStatus=(o:PlannedOccurrence,status:'planned'|'in_progress'|'skipped'|'cancelled')=>{let saved=o;void mutate(async()=>{saved=await savePlannedOccurrence(ownerId,isTest,o,{status})},status==='in_progress'?'Activity started. Log the actual record to complete it.':`Activity ${statusLabel[status].toLowerCase()}.`,()=>{setDetail(undefined);if(status==='in_progress')launch(saved)})};
 const endSeries=(o:PlannedOccurrence)=>void mutate(async()=>{await endPlannedActivitySeries(ownerId,isTest,o.activity,o.occurrenceOn)},'Series ends after this occurrence. Other saved occurrences are preserved.',()=>{setClosingSeries(false);setDetail(undefined)});
 function submit(event:FormEvent){event.preventDefault();if(!draft||working)return;const d=draft;
  try{
   if(d.time)captureLocalTimestamp(`${d.date}T${d.time}`,timezone);
   const duration=d.duration.trim()?Number(d.duration):null;
   if(duration!=null&&(!Number.isInteger(duration)||duration<=0||duration>1440))throw new Error('Enter whole reserved minutes between 1 and 1,440.');
   if(d.occurrence){const prior=d.occurrence;void mutate(async()=>{await savePlannedOccurrence(ownerId,isTest,prior,{date:d.date,startTime:d.time||null,durationMinutes:duration})},'Occurrence rescheduled. The series is unchanged.',()=>{setDate(d.date);setDraft(undefined)});return}
   if(optionsDate!==d.date||!selectedOption||!selectedOption.categoryKey)throw new Error('Choose an available activity for this date.');
   const amount=Number(d.amount);if(!Number.isFinite(amount)||amount<=0||amount>=100000)throw new Error('Enter a positive amount.');
   if(isSingle(selectedOption)&&amount!==1)throw new Error('Each Training or mobility plan represents one session.');
   if(d.endDate&&d.endDate<d.date)throw new Error('Repeat end date cannot precede the first occurrence.');
   if(d.recurrence==='weekdays'&&!d.weekdays.length)throw new Error('Choose at least one weekday.');
   const input:PlannedActivityInput={id:d.id,category_key:selectedOption.categoryKey,option_key:selectedOption.key,route_identity:quickCaptureRouteIdentity(selectedOption),label:selectedOption.label,amount,unit:amountLabel(selectedOption),starts_on:d.date,start_time:d.time||null,duration_minutes:duration,recurrence:d.recurrence,weekdays:d.recurrence==='weekdays'?d.weekdays:[],ends_on:d.recurrence==='none'?null:d.endDate||null};
   void mutate(async()=>{await createPlannedActivity(ownerId,isTest,input)},'Activity planned. Completed progress is unchanged.',()=>{setDate(d.date);setDraft(undefined)});
  }catch(reason){setFormError(errorText(reason))}
 }
 const draftBlock:TimeBlock|null=(()=>{if(!draft?.time||!Number(draft.duration)||Number(draft.duration)<0)return null;try{const startAt=captureLocalTimestamp(`${draft.date}T${draft.time}`,timezone);return{key:draft.occurrence?.key??'draft',title:selectedOption?.label??draft.occurrence?.activity.label??'Activity',startAt,endAt:new Date(Date.parse(startAt)+Number(draft.duration)*60000).toISOString(),busy:true}}catch{return null}})();
 const draftConflicts=draftBlock?conflictsFor(draftBlock,blocks):[];
 const linkedFact=(o:PlannedOccurrence)=>facts.find(f=>f.source===o.actualSource&&f.sourceId===o.actualId);
 const renderFact=(f:ActivityFact)=><div className="ps-record ps-done" key={f.identity}><Check size={16}/><div><b>{f.title}</b><small>{f.detail}{f.timeKnown?` · ${clock(f.occurredAt,timezone)}`:''}</small></div><span className="ps-status">Recorded</span></div>;
 return <section className="planning-schedule" aria-label="Activity scheduling">
  <header className="ps-header"><div><p className="eyebrow">YOUR SCHEDULE</p><h2>Plan your time</h2><small>{timezone.replaceAll('_',' ')}</small></div><button type="button" className="ps-primary" onClick={()=>newDraft()}><Plus size={18}/> Plan activity</button></header>
  <div className="ps-controls"><div className="ps-toggle" aria-label="Calendar view"><button aria-pressed={view==='day'} onClick={()=>setView('day')}>Day</button><button aria-pressed={view==='week'} onClick={()=>setView('week')}>Week</button></div><button onClick={()=>{setDate(today);setNotice('')}}>Today</button></div>
  <div className="ps-date-nav"><button aria-label={`Previous ${view}`} onClick={()=>navigate(-1)}><ChevronLeft/></button><div><b>{view==='week'?displayRange(week):labelDate(date,true)}</b><label><span className="ps-sr">Choose date</span><input type="date" value={date} onChange={e=>e.target.value&&setDate(e.target.value)} aria-label="Choose schedule date"/></label></div><button aria-label={`Next ${view}`} onClick={()=>navigate(1)}><ChevronRight/></button></div>
  {view==='day'&&<div className="ps-week-strip" aria-label="Week days">{Array.from({length:7},(_,i)=>shiftDateKey(week,i)).map(day=><button key={day} type="button" aria-label={labelDate(day,true)} aria-pressed={date===day} onClick={()=>setDate(day)}><small>{days[dateWeekday(day)]}</small><b>{Number(day.slice(-2))}</b>{occurrences.some(o=>o.date===day&&live(o))&&<i aria-hidden="true"/>}</button>)}</div>}
  {notice&&<p className="ps-notice" role="status">{notice}</p>}
  {planError&&<div className="ps-error" role="alert">Planned activities unavailable: {planError} <button onClick={refresh}>Retry</button></div>}
  {actualError&&<div className="ps-error" role="alert">Completed totals unavailable: {actualError} <button onClick={refresh}>Retry</button></div>}
  <details className="ps-disclosure"><summary><CalendarDays size={17}/> Google Calendar <small>{calendar.status==='connected'?'Connected':calendar.status==='loading'?'Loading':'Set up availability'}</small></summary><CalendarConnectionPanel calendar={calendar}/></details>
  {calendar.error&&<p role="status" className="ps-muted">Calendar commitments may be incomplete: {calendar.error}</p>}
  {view==='day'&&<section className="ps-availability"><div><Clock size={19}/><div><b>{potential.known?`${displayAmount(potential.minutes/60)} h potentially open`:'Availability not confirmed'}</b><small>{potential.known?'07:00–22:00 · selected calendars and timed plans only':!calendar.complete?'Connect and select calendars to see potential open slots.':!validPlanTimes?'A timed repeating plan falls at an ambiguous or unavailable local time; reschedule it to assess availability.':'Current commitments could not all be confirmed.'}</small>{potential.known&&<small>Untimed tasks and unshared commitments are not included.</small>}</div></div>{suggested&&suggestedLocal&&<button onClick={()=>newDraft(date,undefined,suggestedLocal)}>Suggest {suggestedLocal}</button>}</section>}
  <div className="ps-days">{shownDays.map(day=>{
   const plans=occurrences.filter(o=>o.date===day).sort((a,b)=>(a.startTime??'99').localeCompare(b.startTime??'99')||a.activity.label.localeCompare(b.activity.label)),events=calendar.events.filter(e=>intersectsDate(e,day,timezone)).sort((a,b)=>Number(b.allDay)-Number(a.allDay)||a.startAt.localeCompare(b.startAt)),dayFacts=facts.filter(f=>f.dateKey===day&&!activeLinked.has(f.identity)&&!activeLinked.has(`${f.source}:${f.sourceId}`)),dayTasks=tasks.filter(t=>t.owner_id===ownerId&&t.is_test===isTest&&t.scheduled_on===day&&t.status!=='cancelled');
   const dayBlocks=blocks.filter(b=>intersectsDate(b,day,timezone)),overlap=dayBlocks.some(b=>conflictsFor(b,dayBlocks).length>0);
   // Interleave actual commitments and schedule intentions in their local time
   // order; all-day and overnight events precede times, untimed plans follow.
   const order=(iso:string)=>{const local=captureLocalTime(timezone,new Date(iso));return local.slice(0,10)<day?'00:00':local.slice(11)};
   const timeline=[...events.map(event=>({id:`calendar:${event.calendarId}:${event.id}`,time:event.allDay?'00:00':order(event.startAt),node:<div className="ps-record ps-calendar" key={`${event.calendarId}:${event.id}`}><CalendarDays size={17}/><div><b>{event.title}</b><small>{event.allDay?'All day':`${clock(event.startAt,timezone)} – ${clock(event.endAt,timezone)}${fovynDateKey(timezone,new Date(event.startAt))!==fovynDateKey(timezone,new Date(event.endAt))?' · Spans dates':''}`} · {event.busy?'Busy':'Free'} · Calendar</small></div></div>})),...dayTasks.map(task=>({id:task.id,time:task.scheduled_time?.slice(0,5)||'99:99',node:<div key={task.id} className="ps-record ps-task"><Clock size={17}/><div><b>{task.title}</b><small>{task.scheduled_time?.slice(0,5)||'Anytime'} · Goal task (duration unknown)</small></div><span className="ps-status">{task.status==='done'?'Done':'Task'}</span></div>})),...plans.map(o=>{const actualFact=linkedFact(o),block=planBlockMap.get(o.key),hasConflict=Boolean(block&&conflictsFor(block,dayBlocks).length);return{id:o.key,time:o.startTime?.slice(0,5)||'99:99',node:<button className={`ps-record ps-plan ps-${o.status}`} key={o.key} type="button" onClick={()=>{setFormError('');setClosingSeries(false);setDetail(o)}}><span className="ps-marker">{o.status==='completed'?<Check size={17}/>:<Clock size={17}/>}</span><span className="ps-record-copy"><b>{o.activity.label}</b><small>{timeLabel(o)} · {displayAmount(o.activity.amount)} {o.activity.unit}{o.activity.recurrence!=='none'?' · Repeats':''}{hasConflict?' · Overlap':''}{live(o)&&o.date<today?' · Overdue':''}</small>{live(o)&&o.startTime&&o.durationMinutes&&!block&&<small>Local time unavailable — reschedule.</small>}{actualFact&&<small>Actual: {actualFact.detail}</small>}{o.linkNeedsReview&&<small>Previous completion changed — review before logging again.</small>}</span><span className="ps-status">{statusLabel[o.status]} <ChevronRight size={14}/></span></button>}})].sort((a,b)=>a.time.localeCompare(b.time)||a.id.localeCompare(b.id));
   const open=potentialOpenings(day,timezone,dayBlocks,completeness,new Date(0));
   return <article className="ps-day" key={day}><header><div><h3>{view==='week'?labelDate(day):day===today?'Today’s schedule':'Daily schedule'}</h3><small>{plans.filter(live).length} planned · {events.length} calendar{!calendar.complete?' (may be incomplete)':''}{view==='week'&&open.known?` · ${displayAmount(open.minutes/60)} h potentially open`:''}</small></div>{view==='week'&&<button onClick={()=>{setDate(day);setView('day')}} aria-label={`Open ${labelDate(day,true)}`}><ArrowRight size={18}/></button>}</header>
    {overlap&&<div className="ps-warning"><AlertCircle size={15}/> Overlapping commitments — review before scheduling.</div>}
    {!planLoaded&&!planError&&<p role="status" className="ps-muted">Loading planned activities…</p>}
    {timeline.map(item=>item.node)}
    {dayFacts.length>0&&<details className="ps-completed" open={view==='day'}><summary>Completed activities ({dayFacts.length})</summary>{dayFacts.map(renderFact)}</details>}
    {planLoaded&&!plans.length&&!events.length&&!dayTasks.length&&!dayFacts.length&&<p className="ps-muted">No commitments or activities shown.{!calendar.complete?' Calendar availability is unknown.':''}</p>}
    {view==='week'&&<button className="ps-add-day" onClick={()=>newDraft(day)}><Plus size={16}/> Plan here</button>}
   </article>
  })}</div>
  {view==='day'&&<section className="ps-upcoming"><header><h3>Upcoming this week</h3><button onClick={()=>setView('week')}>View week</button></header>{occurrences.filter(o=>o.date>date&&live(o)).sort((a,b)=>a.date.localeCompare(b.date)||(a.startTime??'99').localeCompare(b.startTime??'99')).slice(0,4).map(o=><button key={o.key} className="ps-record" onClick={()=>{setDetail(o);setClosingSeries(false);setFormError('')}}><Clock size={17}/><span className="ps-record-copy"><b>{o.activity.label}</b><small>{labelDate(o.date)} · {timeLabel(o)}</small></span><ChevronRight size={16}/></button>)}{planLoaded&&!occurrences.some(o=>o.date>date&&live(o))&&<p className="ps-muted">Nothing else planned in this week.</p>}</section>}
  <section className="ps-targets"><header><h3>Weekly goals to schedule</h3><small>{displayRange(week)}</small></header>{!actual&&!actualError&&<p className="ps-muted" role="status">Loading actual progress…</p>}{targets.map(t=><article className="ps-target" key={t.category.key}><header><b>{t.category.name}</b><span>{displayAmount(t.category.target)} {t.category.unit} target</span></header><div className="ps-target-metrics"><span><b>{displayAmount(t.completed)}</b><small>Completed</small></span><span><b>{planLoaded?displayAmount(t.scheduled):'—'}</b><small>Scheduled</small></span><span><b>{planLoaded?displayAmount(t.unscheduled):'—'}</b><small>To schedule</small></span></div><button onClick={()=>newDraft(date,t.category.key)}><Plus size={16}/> Plan {t.category.name}</button></article>)}</section>
  {draft&&<DialogLayer title={draft.occurrence?'Reschedule activity':'Plan activity'} close={()=>setDraft(undefined)} busy={working} className="sheet-shade ps-shade" dismissOnBackdrop><section className="ps-sheet"><header><div><p className="eyebrow">PLAN, NOT LOG</p><h2>{draft.occurrence?'Reschedule occurrence':'Plan activity'}</h2></div><button aria-label="Close planning form" type="button" onClick={()=>setDraft(undefined)} disabled={working}><X/></button></header><form onSubmit={submit} id="ps-plan-form"><div className="ps-sheet-body">{formError&&<p role="alert" className="ps-error">{formError}</p>}{!draft.occurrence?<><label>Activity<select value={draft.optionKey} disabled={optionsDate!==draft.date||working} onChange={e=>chooseOption(e.target.value)} required><option value="">Choose an activity</option>{options.map(o=><option value={o.key} key={o.key}>{o.label}</option>)}</select></label>{optionError?<p role="alert" className="ps-error">{optionError} <button type="button" onClick={refresh}>Retry</button></p>:optionsDate!==draft.date&&<p role="status" className="ps-muted">Loading activity options…</p>}</>:<p><b>{draft.occurrence.activity.label}</b><br/><small>Only this occurrence changes, not the whole series.</small></p>}
   <div className="ps-form-grid"><label>Date<input type="date" required value={draft.date} onChange={e=>{const next=e.target.value;updateDraft({date:next});if(next)setDate(next)}}/></label><label>Start time (optional)<input type="time" value={draft.time} onChange={e=>updateDraft({time:e.target.value})}/></label></div>
   {!draft.occurrence&&selectedOption&&<label>Amount ({amountLabel(selectedOption)})<input type="number" min="0.01" max="99999" step="any" inputMode="decimal" value={draft.amount} onChange={e=>updateDraft({amount:e.target.value,...(selectedOption.measurement==='duration'?{duration:Number(e.target.value)>0?String(Math.ceil(Number(e.target.value))):''}:{})})} disabled={isSingle(selectedOption)} required/></label>}
   <label>Reserved minutes (planning estimate)<input type="number" min="1" max="1440" step="1" inputMode="numeric" value={draft.duration} onChange={e=>updateDraft({duration:e.target.value})} placeholder="Optional"/></label>
   {draft.time&&!draft.duration&&<p className="ps-muted">Without a duration, this is a time marker, not a reserved block.</p>}
   {draftConflicts.length>0&&<div className="ps-warning" role="status"><AlertCircle size={17}/><div><b>Overlaps {draftConflicts.length} commitment{draftConflicts.length===1?'':'s'}</b><small>{draftConflicts.map(b=>b.title).join(', ')}. Review the time before saving; nothing is rearranged automatically.</small></div></div>}
   {!draft.occurrence&&<><label>Repeat<select value={draft.recurrence} onChange={e=>updateDraft({recurrence:e.target.value as Draft['recurrence']})}><option value="none">Once</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="weekdays">Specific weekdays</option></select></label>{draft.recurrence==='weekdays'&&<div className="ps-weekdays" aria-label="Repeat weekdays">{[1,2,3,4,5,6,0].map(n=><button key={n} type="button" aria-pressed={draft.weekdays.includes(n)} onClick={()=>updateDraft({weekdays:draft.weekdays.includes(n)?draft.weekdays.filter(x=>x!==n):[...draft.weekdays,n]})}>{days[n]}</button>)}</div>}{draft.recurrence!=='none'&&<label>Ends on (optional)<input type="date" min={draft.date} value={draft.endDate} onChange={e=>updateDraft({endDate:e.target.value})}/></label>}</>}
   <p className="ps-muted">Planning does not add completed Weekly or Goals progress. Actual activity is logged when completed.</p></div><footer><button className="ps-primary" type="submit" disabled={working||(!draft.occurrence&&(optionsDate!==draft.date||!selectedOption))}>{working?'Saving…':draft.occurrence?'Save this occurrence':'Save planned activity'}</button></footer></form></section></DialogLayer>}
  {detail&&<DialogLayer title={detail.activity.label} close={()=>{setDetail(undefined);setClosingSeries(false)}} className="sheet-shade ps-shade" busy={working} dismissOnBackdrop><section className="ps-sheet"><header><div><p className="eyebrow">{statusLabel[detail.status].toUpperCase()}</p><h2>{detail.activity.label}</h2></div><button aria-label="Close occurrence" type="button" onClick={()=>{setDetail(undefined);setClosingSeries(false)}} disabled={working}><X/></button></header><div className="ps-sheet-body ps-detail">{formError&&<p role="alert" className="ps-error">{formError}</p>}<p><b>{labelDate(detail.date,true)}</b><br/>{timeLabel(detail)} · {displayAmount(detail.activity.amount)} {detail.activity.unit}</p>{detail.activity.recurrence!=='none'&&<small>Repeating plan · original occurrence {detail.occurrenceOn}</small>}
   {live(detail)&&<>{detail.linkNeedsReview&&<p className="ps-warning">The linked actual record changed or was removed. Review it in Log before creating a new activity.</p>}{detail.date<=today&&<button className="ps-primary" onClick={()=>launch(detail)}>Log completed activity</button>}{detail.status==='planned'&&detail.date===today&&<button disabled={working} onClick={()=>changeStatus(detail,'in_progress')}>Start activity</button>}<button disabled={working} onClick={()=>editOccurrence(detail)}>Reschedule this occurrence</button><div className="ps-form-grid"><button disabled={working} onClick={()=>changeStatus(detail,'skipped')}>Skip</button><button disabled={working} onClick={()=>changeStatus(detail,'cancelled')}>Cancel occurrence</button></div></>}
   {detail.status==='completed'&&<p className="ps-notice"><Check size={17}/> Completed from an authoritative activity record. Edit the original activity in its module or Log.</p>}
   {['skipped','cancelled'].includes(detail.status)&&<button disabled={working} onClick={()=>changeStatus(detail,'planned')}>Restore occurrence</button>}
   {detail.activity.recurrence!=='none'&&<>{closingSeries?<div className="ps-warning"><div>End this repeating series after {detail.occurrenceOn}? Saved occurrence exceptions and historical records are retained.</div><button disabled={working} onClick={()=>endSeries(detail)}>End series</button><button onClick={()=>setClosingSeries(false)}>Keep repeating</button></div>:<button disabled={working} onClick={()=>setClosingSeries(true)}>End repeating series</button>}</>}
  </div></section></DialogLayer>}
 </section>
}
