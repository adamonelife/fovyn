import {useEffect,useMemo,useState} from 'react';
import {ArrowLeft,Calculator,ChevronRight,Trophy,TrendingUp,X} from 'lucide-react';
import {buildStrengthAnalytics,calculateE1RM,REP_RECORD_TARGETS,weightConventionLabel,type ExerciseStrengthRecords,type StrengthPBEvent,type StrengthPoint,type StrengthRecord,type StrengthSet} from './strengthDomain';
import {loadStrengthSets} from './strengthRepository';
import './personal-bests.css';
import {DialogLayer} from './ui';

const kg=(value:number)=>`${Number(value.toFixed(2)).toLocaleString('en-GB',{maximumFractionDigits:2})} kg`;
const dateLabel=(date:string)=>new Date(`${date.slice(0,10)}T12:00:00`).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
const performance=(set:StrengthSet)=>`${set.weightKg===null?'—':kg(set.weightKg)} × ${set.reps??'—'}${set.side?` · ${set.side==='left'?'Left':'Right'}`:''}`;
const setContext=(set:StrengthSet)=>[dateLabel(set.date),set.gymName??(set.gymId?'Gym':'Gym not recorded')].join(' · ');
const titleFor=(record:StrengthPBEvent['records'][number])=>record.type==='weight'?'Heaviest set':record.type==='e1rm'?'Estimated 1RM':`${record.reps===1?'Single':`${record.reps} reps`} record`;

export function E1RMCalculator({initialWeight,initialReps,onClose}:{initialWeight?:number;initialReps?:number;onClose?:()=>void}={}){
 const[weight,setWeight]=useState(initialWeight===undefined?'':String(initialWeight)),[reps,setReps]=useState(initialReps===undefined?'':String(initialReps));
 const estimate=calculateE1RM(Number(weight),Number(reps));
 const displayEstimate=weight!==''&&reps!==''&&estimate!==null?estimate:null;
 const content=<section className="pb-card pb-calculator" aria-label="Estimated one repetition maximum calculator">
  <div className="pb-section-heading"><div><h2><Calculator size={19}/> e1RM calculator</h2><p>Estimate only · Epley formula</p></div>{onClose&&<button className="pb-icon-button" type="button" aria-label="Close 1RM calculator" onClick={onClose}><X/></button>}</div>
  <div className="pb-fields"><label>Weight (kg)<input data-dialog-initial-focus aria-label="Weight in kilograms" type="number" min="0.01" step="any" inputMode="decimal" value={weight} onChange={e=>setWeight(e.target.value)} placeholder="e.g. 60"/></label><label>Repetitions<input aria-label="Repetitions" type="number" min="1" step="1" inputMode="numeric" value={reps} onChange={e=>setReps(e.target.value)} placeholder="e.g. 5"/></label></div>
  <div className="pb-calculated" aria-live="polite"><span>{Number(reps)===1&&displayEstimate!==null?'Recorded single-rep weight':'Estimated 1RM'}</span><strong>{displayEstimate===null?'—':kg(displayEstimate)}</strong><small>{displayEstimate===null?'Enter a positive weight and whole-number repetition count.':Number(reps)>10?'Higher-repetition estimates are less reliable and not eligible for official e1RM PBs.':Number(reps)===1?'For one repetition, the recorded weight is used.':'Weight × (1 + repetitions / 30)'}</small></div>
  {displayEstimate!==null&&<details className="pb-loading-table"><summary>Formula-based estimated loads</summary><p>These are mathematical estimates, not training prescriptions. Use the same equipment and logged weight convention.</p><dl>{[1,3,5,8,10].map(target=><div key={target}><dt>{target} {target===1?'rep':'reps'}</dt><dd>{kg(target===1?displayEstimate:displayEstimate/(1+target/30))}</dd></div>)}</dl></details>}
 </section>;
 return onClose?<DialogLayer className="pb-calculator-modal" title="e1RM calculator" close={onClose} dismissOnBackdrop><div>{content}</div></DialogLayer>:content;
}

export const PB_RANGES=['30 days','90 days','6 months','1 year','All time']as const;
type Range=(typeof PB_RANGES)[number];
export function cutoffFor(range:Range,today=new Date()):string|null{
 if(range==='All time')return null;
 const date=new Date(today.getFullYear(),today.getMonth(),today.getDate(),12);
 if(range==='30 days'||range==='90 days')date.setDate(date.getDate()-(range==='30 days'?29:89));
 else {const day=date.getDate();date.setDate(1);date.setMonth(date.getMonth()-(range==='6 months'?6:12));const max=new Date(date.getFullYear(),date.getMonth()+1,0).getDate();date.setDate(Math.min(day,max));}
 return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}

function ProgressionChart({record}:{record:ExerciseStrengthRecords}){
 const[metric,setMetric]=useState<'e1rm'|'weight'>(record.progression.e1rm.length?'e1rm':'weight'),[range,setRange]=useState<Range>('All time'),[selected,setSelected]=useState<string>();
 const points=useMemo(()=>{const cutoff=cutoffFor(range);return record.progression[metric].filter(p=>!cutoff||p.date>=cutoff)},[record,metric,range]);
 const point=points.find(p=>p.sessionId===selected)??points.at(-1);
 const times=points.map(p=>Date.parse(`${p.date.slice(0,10)}T12:00:00Z`));
 const first=times[0]??0,last=times.at(-1)??0;
 const values=points.map(p=>p.value),low=Math.max(0,Math.floor(Math.min(...values)*.95/5)*5),high=Math.max(low+5,Math.ceil(Math.max(...values)*1.05/5)*5);
 const x=(i:number)=>last===first?187:50+274*(times[i]-first)/(last-first),y=(p:StrengthPoint)=>136-112*(p.value-low)/(high-low);
 return <section className="pb-card pb-chart-card"><div className="pb-section-heading"><div><h2><TrendingUp size={19}/> Strength progression</h2><p>Best qualifying set per workout</p></div></div>
  <div className="pb-segment" aria-label="Chart metric"><button type="button" aria-pressed={metric==='e1rm'} onClick={()=>{setMetric('e1rm');setSelected(undefined)}}>Estimated 1RM</button><button type="button" aria-pressed={metric==='weight'} onClick={()=>{setMetric('weight');setSelected(undefined)}}>Heaviest weight</button></div>
  <div className="pb-ranges" aria-label="Chart time period">{PB_RANGES.map(r=><button type="button" aria-pressed={range===r} key={r} onClick={()=>{setRange(r);setSelected(undefined)}}>{r}</button>)}</div>
  {points.length===0?<p className="pb-empty">No qualifying sets in this time period. Try another metric or time range.</p>:<><p className="pb-chart-note">{weightConventionLabel(record.weightConvention)} · kg {metric==='e1rm'?'(estimated)':''}</p><svg className="pb-chart" viewBox="0 0 350 170" role="group" aria-label={`${metric==='e1rm'?'Estimated 1RM':'Heaviest set'} progression chart in kilograms`}>
    {[0,1,2,3,4].map(i=>{const v=low+(high-low)*i/4,yy=136-112*i/4;return <g key={i}><line x1="50" x2="324" y1={yy} y2={yy} stroke="currentColor" opacity=".14"/><text x="44" y={yy+4} textAnchor="end" fontSize="10" fill="currentColor">{Number(v.toFixed(1))}</text></g>})}
    {points.length>1&&<polyline points={points.map((p,i)=>`${x(i)},${y(p)}`).join(' ')} fill="none" stroke="var(--pb-chart-accent,var(--green,#184235))" strokeWidth="2" strokeLinejoin="round"/>}
    {points.map((p,i)=><g key={p.sessionId} role="button" tabIndex={0} aria-label={`${dateLabel(p.date)}: ${kg(p.value)}, ${performance(p.set)}`} aria-pressed={point?.sessionId===p.sessionId} onClick={()=>setSelected(p.sessionId)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(p.sessionId)}}}><circle cx={x(i)} cy={y(p)} r="11" fill="transparent"/><circle cx={x(i)} cy={y(p)} r={point?.sessionId===p.sessionId?5:3.5} fill={point?.sessionId===p.sessionId?'var(--pb-chart-accent,var(--green,#184235))':'#fff'} stroke="var(--pb-chart-accent,var(--green,#184235))" strokeWidth="2"/></g>)}
    <text x={points.length===1?187:50} y="158" textAnchor={points.length===1?'middle':'start'} fontSize="10" fill="currentColor">{dateLabel(points[0].date)}</text>{points.length>1&&first!==last&&<text x="324" y="158" textAnchor="end" fontSize="10" fill="currentColor">{dateLabel(points.at(-1)!.date)}</text>}
  </svg>{point&&<div className="pb-point-detail" aria-live="polite"><div><strong>{kg(point.value)}</strong><span>{metric==='e1rm'?'Estimated 1RM':'Heaviest set'}</span></div><p>{performance(point.set)} · {setContext(point.set)}</p><label>Inspect workout<select aria-label="Inspect workout point" value={point.sessionId} onChange={e=>setSelected(e.target.value)}>{points.map(p=><option key={p.sessionId} value={p.sessionId}>{dateLabel(p.date)} · {kg(p.value)}</option>)}</select></label></div>}{points.length===1&&<p className="pb-chart-note">One qualifying workout logged. More sessions will reveal progression.</p>}</>}
 </section>;
}

function BestRecord({label,record,estimated=false}:{label:string;record:StrengthRecord|null;estimated?:boolean}){
 return <div className="pb-record"><span>{label}</span><strong>{record?kg(record.value):'—'}</strong>{record?<><small>{performance(record.set)}</small><small>{setContext(record.set)}</small>{estimated&&<small>{record.set.reps===1?'Recorded single':'Epley estimate'}</small>}</>:<small>No qualifying set</small>}</div>;
}

export function ExerciseDetail({record}:{record:ExerciseStrengthRecords}){
 return <><section className="pb-card"><div className="pb-section-heading"><div><p className="eyebrow">{record.familyName??'Exercise variation'}</p><h2>{record.exerciseName}</h2><p>{record.variationLabel&&record.variationLabel!==record.exerciseName?`${record.variationLabel} · `:''}{weightConventionLabel(record.weightConvention)}</p></div></div><div className="pb-best-grid"><BestRecord label="Heaviest working set" record={record.heaviest}/><BestRecord label="Highest estimated 1RM" record={record.e1rm} estimated/></div><h3 className="pb-subheading">Actual rep-specific PBs</h3><div className="pb-rep-grid">{REP_RECORD_TARGETS.map(reps=><BestRecord key={reps} label={reps===1?'Best single':`Best ${reps} reps`} record={record.repRecords[reps]??null}/>)}</div></section><ProgressionChart key={record.exerciseId} record={record}/></>;
}

export default function PersonalBests({close,initialExerciseId}:{close:()=>void;initialExerciseId?:string}){
 const[sets,setSets]=useState<StrengthSet[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[attempt,setAttempt]=useState(0),[query,setQuery]=useState(''),[family,setFamily]=useState(''),[variation,setVariation]=useState(initialExerciseId??''),[gym,setGym]=useState(''),[showAllEvents,setShowAllEvents]=useState(false),[calculator,setCalculator]=useState(false);
 useEffect(()=>{let active=true;setLoading(true);setError('');loadStrengthSets().then(result=>{if(active)setSets(result)}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Strength history is unavailable.')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[attempt]);
 const families=useMemo(()=>[...new Map(sets.filter(s=>s.familyId&&s.familyName).map(s=>[s.familyId!,s.familyName!])).entries()].sort((a,b)=>a[1].localeCompare(b[1])),[sets]);
 const gyms=useMemo(()=>[...new Map(sets.filter(s=>s.gymId).map(s=>[s.gymId!,s.gymName??'Gym'])).entries()].sort((a,b)=>a[1].localeCompare(b[1])),[sets]);
 const filtered=useMemo(()=>sets.filter(set=>(!gym||(gym==='unknown'?!set.gymId:set.gymId===gym))&&(!family||(family==='unknown'?!set.familyId:set.familyId===family))&&(!query.trim()||[set.exerciseName,set.variationLabel,set.familyName].join(' ').toLowerCase().includes(query.trim().toLowerCase()))),[sets,gym,family,query]);
 const analytics=useMemo(()=>buildStrengthAnalytics(filtered),[filtered]);
 const records=analytics.exercises.filter(r=>!variation||r.exerciseId===variation);
 const qualifyingRecords=records.filter(r=>r.heaviest||r.e1rm);
 const events=analytics.recentPBs.filter(e=>!variation||e.set.exerciseId===variation);
 const improvements=[...new Map(events.filter(e=>e.records.some(r=>r.previous&&(r.type==='weight'||r.type==='e1rm'))).filter((e,i,a)=>a.findIndex(other=>other.set.exerciseId===e.set.exerciseId)===i).map(e=>[e.set.exerciseId,e])).values()].slice(0,4);
 const selected=records.find(r=>r.exerciseId===variation);
 const choose=(id:string)=>{setVariation(id);setShowAllEvents(false)};
 return <div className="workout-full personal-bests"><header><div><p className="eyebrow">TRAINING</p><h1>Personal Bests</h1></div><button type="button" aria-label="Close Personal Bests" onClick={close}><X/></button></header><main className="pb-content">
  <div className="pb-intro"><div><p>Strength records calculated from your completed workouts.</p><small>Variations and logged weight conventions are kept separate.</small></div><button type="button" className="soft-button" onClick={()=>setCalculator(true)}><Calculator size={18}/> Calculator</button></div>
  {loading?<p role="status" className="pb-empty">Loading strength history…</p>:error?<section className="pb-card"><p role="alert" className="goal-error">{error}</p><button type="button" className="soft-button" onClick={()=>setAttempt(n=>n+1)}>Retry</button></section>:<>
   <div className="pb-filters"><label className="pb-search">Search exercises<input type="search" placeholder="e.g. Incline Chest Press" value={query} onChange={e=>{setQuery(e.target.value);choose('')}}/></label><label>Movement family<select value={family} onChange={e=>{setFamily(e.target.value);choose('')}}><option value="">All movement families</option>{families.map(([id,name])=><option key={id} value={id}>{name}</option>)}{sets.some(s=>!s.familyId)&&<option value="unknown">No family recorded</option>}</select></label><label>Gym<select value={gym} onChange={e=>{setGym(e.target.value);choose('')}}><option value="">All gyms</option>{gyms.map(([id,name])=><option key={id} value={id}>{name}</option>)}{sets.some(s=>!s.gymId)&&<option value="unknown">Gym not recorded</option>}</select></label><label>Exercise variation<select value={variation} onChange={e=>choose(e.target.value)}><option value="">All variations</option>{variation&&!analytics.exercises.some(r=>r.exerciseId===variation)&&<option value={variation}>Selected exercise</option>}{analytics.exercises.map(r=><option key={r.exerciseId} value={r.exerciseId}>{r.exerciseName}</option>)}</select></label></div>
   {gym&&<p className="pb-chart-note">Showing records only from workouts matching this gym filter, not all-time records across every gym.</p>}
   {variation?<><button type="button" className="pb-back" onClick={()=>choose('')}><ArrowLeft size={16}/> All exercise variations</button>{selected?<ExerciseDetail record={selected}/>:<p className="pb-empty">This exercise doesn't have a qualifying loaded set yet. Log a completed weighted repetition set to establish a record.</p>}</>:<>
   <section className="pb-card"><div className="pb-section-heading"><div><h2><Trophy size={19}/> Recent personal bests</h2><p>One entry per record-breaking set</p></div></div>{events.length===0?<p className="pb-empty">No qualifying personal bests match these filters yet.</p>:<><div className="pb-event-list">{events.slice(0,showAllEvents?events.length:6).map(event=><button type="button" className="pb-event" key={event.set.id} onClick={()=>choose(event.set.exerciseId)}><span className="pb-event-icon"><Trophy size={18}/></span><span><strong>{event.set.exerciseName}</strong><small>{performance(event.set)} · {setContext(event.set)}</small><span className="pb-badges">{event.records.map(record=><span key={`${record.type}-${record.reps??0}`}>{titleFor(record)}{record.type==='e1rm'?` ${kg(record.value)}`:''}{record.previous&&record.value>record.previous.value?` (+${kg(record.value-record.previous.value)})`:''}</span>)}</span></span><ChevronRight size={17}/></button>)}</div>{events.length>6&&<button type="button" className="pb-back" onClick={()=>setShowAllEvents(v=>!v)}>{showAllEvents?'Show fewer':'Show all recent PBs'}</button>}</>}</section>
   <section className="pb-card"><div className="pb-section-heading"><div><h2>{gym?'Gym records by variation':'All-time records by variation'}</h2><p>Tap any exercise to inspect sets and progression.</p></div></div>{qualifyingRecords.length===0?<p className="pb-empty">No qualifying weighted repetition sets match these filters. Completed working sets will appear here.</p>:<div className="pb-exercise-list">{qualifyingRecords.map(record=><button type="button" className="pb-exercise-row" key={record.exerciseId} onClick={()=>choose(record.exerciseId)}><span><strong>{record.exerciseName}</strong><small>{record.familyName??'Exercise variation'} · {weightConventionLabel(record.weightConvention)}</small><span className="pb-row-values"><span><b>{record.heaviest?kg(record.heaviest.value):'—'}</b><small>Heaviest</small></span><span><b>{record.e1rm?kg(record.e1rm.value):'—'}</b><small>Estimated 1RM</small></span></span>{record.progression.weight.length>1&&<small><TrendingUp size={12}/> {record.progression.weight.length} workouts for progression</small>}</span><ChevronRight size={18}/></button>)}</div>}{improvements.length>0&&<div className="pb-improvement"><h3>Recently improved variations</h3>{improvements.map(event=><p key={event.set.exerciseId}><strong>{event.set.exerciseName}</strong> · {dateLabel(event.set.date)} · {event.records.filter(r=>r.previous&&(r.type==='weight'||r.type==='e1rm')).map(r=>`${titleFor(r)} +${kg(r.value-r.previous!.value)}`).join(' · ')}</p>)}</div>}</section>
   </>}
  </>}
  <details className="pb-card pb-method"><summary>How records are calculated</summary><p>Completed, positive-weight repetition sets are considered working sets unless marked warm-up, failed or otherwise ineligible. Historic sets without working-set classification retain their valid logged performance. Official Epley e1RM records use 1–10 reps; singles use recorded weight. Rep-specific records use actual sets only. Assisted and bodyweight-only exercise loads are not treated as strength records; added external load is shown independently, without assuming bodyweight. Per-hand or per-side values are never doubled. Unknown weight conventions retain the recorded kilograms. Records are always separate by exercise variation and use the logged workout date.</p></details>
 </main>{calculator&&<E1RMCalculator onClose={()=>setCalculator(false)}/>}</div>;
}
