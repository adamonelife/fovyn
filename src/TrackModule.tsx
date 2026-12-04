import {useEffect,useState} from 'react';import {Archive,ChevronRight,Pause,Play,Plus,Settings2,Trash2,X} from 'lucide-react';import {modules,type ModuleKey} from './modules';import {createTracker,deleteEmptyTracker,loadTrackers,setTrackerStatus,updateTracker,type Tracker,type TrackerInput,type TrackerOptions} from './trackerRepository';import type {MeasurementType} from './goalsDomain';import{formatDisplayLabel}from'./displayLabels';import{FunctionalIcon,FunctionalIconPicker,suggestFunctionalIcon,type FunctionalIconKey}from'./functionalIcons';import{defaultMetricSummary}from'./metricSummary';import{DialogLayer}from'./ui';
const types:MeasurementType[]=['count','duration','distance','weight','mass','percentage','volume','energy','money','rating','time','custom'];
function Editor({options,tracker,close,saved}:{options:TrackerOptions;tracker?:Tracker;close:()=>void;saved:()=>void}){const defaults=defaultMetricSummary(tracker?.measurement_type??'count'),[name,setName]=useState(tracker?.name??''),[module,setModule]=useState<ModuleKey>(tracker?.module??'metrics'),[area,setArea]=useState(tracker?.area_key??'health'),[subcategory,setSubcategory]=useState(tracker?.subcategory_id??''),[measurement,setMeasurement]=useState<MeasurementType>(tracker?.measurement_type??'count'),[unit,setUnit]=useState(tracker?.unit_key??'count'),[customUnit,setCustomUnit]=useState(tracker?.custom_unit??''),[summaryMode,setSummaryMode]=useState<TrackerInput['metricSummaryMode']>(tracker?.metric_summary_mode??defaults.mode),[summaryPeriod,setSummaryPeriod]=useState<TrackerInput['metricSummaryPeriod']>(tracker?.metric_summary_period??defaults.period),[cardinality,setCardinality]=useState<TrackerInput['metricRecordCardinality']>(tracker?.metric_record_cardinality??'multiple'),[iconKey,setIconKey]=useState<FunctionalIconKey>(tracker?.icon_key??suggestFunctionalIcon(tracker?.name??'',tracker?.module??'metrics',tracker?.measurement_type??'count')),[iconTouched,setIconTouched]=useState(Boolean(tracker)),[frequency,setFrequency]=useState<TrackerInput['frequency']>(tracker?.schedule?.frequency_type??'anytime'),[days,setDays]=useState<number[]>(tracker?.schedule?.days_of_week??[1,2,3,4,5]),[times,setTimes]=useState(String(tracker?.schedule?.times_per_week??'')),[daypart,setDaypart]=useState<TrackerInput['daypart']>(tracker?.schedule?.daypart??null),[specificTime,setSpecificTime]=useState(tracker?.schedule?.specific_time?.slice(0,5)??''),[error,setError]=useState(''),[busy,setBusy]=useState(false);const units=options.units.filter(u=>u.measurement_type===measurement);useEffect(()=>{if(measurement!=='custom'&&!units.some(u=>u.key===unit))setUnit(units[0]?.key??'')},[measurement]);const input:TrackerInput={name,module,iconKey,areaKey:area,subcategoryId:subcategory||undefined,measurementType:measurement,unitKey:unit||undefined,customUnit:customUnit||undefined,metricSummaryMode:summaryMode,metricSummaryPeriod:summaryPeriod,metricRecordCardinality:cardinality,frequency,days,timesPerWeek:times===''?undefined:Number(times),daypart,specificTime};const valid=name.trim()&&(measurement!=='custom'||customUnit.trim())&&(frequency!=='specific_days'||days.length)&&(frequency!=='times_per_week'||times!=='');return <DialogLayer title={tracker?"Edit tracking item":"Add tracking item"} close={close} busy={busy} dismissOnBackdrop>
<section className="tracker-editor" onMouseDown={e=>e.stopPropagation()}>
<button className="sheet-close" onClick={close} aria-label="Close">
<X/>
</button>
<p className="eyebrow">{tracker?'EDIT TRACKER':'+ ADD ITEM'}</p>
<h2>{tracker?'Refine this tracker.':'What would you like to configure?'}</h2>
<div className="tracker-grid">
<label className="wide">Name<input autoFocus value={name} onChange={e=>{setName(e.target.value);if(!iconTouched)setIconKey(suggestFunctionalIcon(e.target.value,module,measurement))}}/>
</label>
<label>Module<select value={module} onChange={e=>{const next=e.target.value as ModuleKey;setModule(next);if(!iconTouched)setIconKey(suggestFunctionalIcon(name,next,measurement))}}>{modules.map(m=>
<option value={m.key} key={m.key}>{m.name}</option>)}</select>
</label>
<label>Area<select value={area} onChange={e=>{setArea(e.target.value);setSubcategory('')}}>{options.areas.map(a=>
<option value={a.key} key={a.key}>{a.name}</option>)}</select>
</label>
<label>Subcategory<select value={subcategory} onChange={e=>setSubcategory(e.target.value)}>
<option value="">None</option>{options.subcategories.filter(s=>s.area_key===area).map(s=>
<option value={s.id} key={s.id}>{s.name}</option>)}</select>
</label>
<label>Measurement<select value={measurement} onChange={e=>{const next=e.target.value as MeasurementType,defaults=defaultMetricSummary(next);setMeasurement(next);setSummaryMode(defaults.mode);setSummaryPeriod(defaults.period);if(!iconTouched)setIconKey(suggestFunctionalIcon(name,module,next))}}>{types.map(t=>
<option value={t} key={t}>{formatDisplayLabel(t)}</option>)}</select>
</label>{measurement==='custom'?<label>Custom unit<input value={customUnit} onChange={e=>setCustomUnit(e.target.value)}/>
</label>:<label>Unit<select value={unit} onChange={e=>setUnit(e.target.value)}>{units.map(u=>
<option value={u.key} key={u.key}>{u.name} ({u.symbol})</option>)}</select>
</label>}<FunctionalIconPicker value={iconKey} onChange={value=>{setIconKey(value);setIconTouched(true)}}/>
{module==='metrics'&&<><label>Card summary<select value={summaryMode} onChange={e=>setSummaryMode(e.target.value as TrackerInput['metricSummaryMode'])}>
<option value="latest">Latest value</option><option value="sum">Period total</option><option value="average">Period average</option><option value="minimum">Period minimum</option><option value="maximum">Period maximum</option>
</select></label>{summaryMode!=='latest'&&<label>Summary period<select value={summaryPeriod} onChange={e=>setSummaryPeriod(e.target.value as TrackerInput['metricSummaryPeriod'])}>
<option value="day">Today</option><option value="week">This week</option><option value="month">This month</option><option value="total">All time</option>
</select></label>}<label>Entries per day<select value={cardinality} onChange={e=>setCardinality(e.target.value as TrackerInput['metricRecordCardinality'])}>
<option value="multiple">Allow multiple</option><option value="one_per_day">One canonical entry</option>
</select></label></>}
<label>Schedule<select value={frequency} onChange={e=>setFrequency(e.target.value as TrackerInput['frequency'])}>
<option value="anytime">Any time</option>
<option value="daily">Daily</option>
<option value="specific_days">Specific days</option>
<option value="times_per_week">Times per week</option>
</select>
</label>{frequency==='times_per_week'&&<label>Times weekly<input type="number" inputMode="decimal" min="1" max="7" value={times} onChange={e=>setTimes(e.target.value)}/>
</label>}{frequency!=='anytime'&&<>
<label>Daypart (optional)<select value={daypart??''} onChange={e=>setDaypart((e.target.value||null) as TrackerInput['daypart'])}>
<option value="">None</option>
<option value="morning">Morning</option>
<option value="day">Day</option>
<option value="evening">Evening</option>
</select>
</label>
<label>Specific time (optional)<input type="time" value={specificTime} onChange={e=>setSpecificTime(e.target.value)}/>
</label>
</>}</div>{frequency==='specific_days'&&<div className="tracker-days">{['S','M','T','W','T','F','S'].map((d,i)=>
<button className={days.includes(i)?'active':''} onClick={()=>setDays(days.includes(i)?days.filter(x=>x!==i):[...days,i])} key={i}>{d}</button>)}</div>}{error&&<p className="goal-error" role="alert">{error}</p>}<button className="save-record" disabled={!valid||busy} onClick={async()=>{setBusy(true);try{tracker?await updateTracker(tracker,input):await createTracker(input);saved()}catch(e){setError(e instanceof Error?e.message:'Unable to save')}finally{setBusy(false)}}}>{busy?'Saving…':tracker?'Save changes':'Add item'}</button>
</section>
</DialogLayer>}
export default function TrackModule({onFirstSetupComplete,onRoutines,onMakeGoal}:{onFirstSetupComplete?:()=>Promise<void>|void;onRoutines?:()=>void;onMakeGoal?:(trackerId:string)=>void}={}){const[trackers,setTrackers]=useState<Tracker[]>([]),[options,setOptions]=useState<TrackerOptions>({areas:[],subcategories:[],units:[]}),[filter,setFilter]=useState<'active'|'paused'|'archived'>('active'),[editing,setEditing]=useState<Tracker|undefined>(),[creating,setCreating]=useState(false),[error,setError]=useState(''),[loading,setLoading]=useState(true);const load=async()=>{setLoading(true);try{const x=await loadTrackers();setTrackers(x.trackers.filter(t=>t.module!=='routines'));setOptions(x.options)}catch(e){setError(e instanceof Error?e.message:'Unable to load trackers')}finally{setLoading(false)}};useEffect(()=>{load()},[]);const act=async(fn:()=>Promise<unknown>)=>{try{await fn();await load()}catch(e){setError(e instanceof Error?e.message:'Unable to update tracker')}};if(loading)return <div className="page-wrap tracker-loading">Loading Log setup…</div>;return <div className="page-wrap">
<header className="page-head">
<div>
<p className="eyebrow">LOG SETUP</p>
<h1>Log setup</h1>
</div>
<div className="tracker-actions">
<button onClick={onRoutines}>
<Plus/> Routine</button>
<button className="soft-button" onClick={()=>setCreating(true)}>
<Plus/> Add item</button>
</div>
</header>{error&&<p className="goal-error" role="alert">{error}</p>}<div className="goal-tabs">{(['active','paused','archived'] as const).map(x=>
<button className={filter===x?'active':''} onClick={()=>setFilter(x)} key={x}>{formatDisplayLabel(x)}</button>)}</div>
<div className="tracker-list">{trackers.filter(t=>t.status===filter).map(t=>{const module=modules.find(m=>m.key===t.module);const unit=options.units.find(u=>u.key===t.unit_key)?.symbol??t.custom_unit??'';return <article key={t.id}>
<span className="tracker-icon" style={{background:module?.color}}>
<FunctionalIcon iconKey={t.icon_key}/>
</span>
<div>
<small>{module?.name} · {options.areas.find(a=>a.key===t.area_key)?.name}</small>
<h2>{t.name}</h2>
<p>{formatDisplayLabel(t.measurement_type)} {unit} · {formatDisplayLabel(t.schedule?.frequency_type??'anytime')} · {t.recordCount} records</p>
{t.relatedGoals.length>0&&<p>Related Goals: {t.relatedGoals.map(goal=>goal.title).join(', ')}</p>}
</div>
<div className="tracker-actions">
<button onClick={()=>setEditing(t)}>Edit</button>{t.status==='active'&&onMakeGoal&&<button onClick={()=>onMakeGoal(t.id)}>Make This a Goal</button>}{t.status==='active'&&<button onClick={()=>act(()=>setTrackerStatus(t,'paused'))}>
<Pause/> Pause</button>}{t.status==='paused'&&<button onClick={()=>act(()=>setTrackerStatus(t,'active'))}>
<Play/> Resume</button>}{t.status!=='archived'&&<button onClick={()=>act(()=>setTrackerStatus(t,'archived'))}>
<Archive/> Archive</button>}{!t.recordCount&&<button className="danger" onClick={()=>confirm('Delete this empty tracker?')&&act(()=>deleteEmptyTracker(t))}>
<Trash2/>
</button>}<ChevronRight/>
</div>
</article>})}{!trackers.some(t=>t.status===filter)&&<div className="empty-state">
<Settings2/>
<h2>No {formatDisplayLabel(filter)} trackers</h2>
<p>Add a structured item to begin.</p>
</div>}</div>{(creating||editing)&&<Editor options={options} tracker={editing} close={()=>{setCreating(false);setEditing(undefined)}} saved={async()=>{const first=!trackers.length&&!editing;setCreating(false);setEditing(undefined);if(first&&onFirstSetupComplete)await onFirstSetupComplete();else await load()}}/>}</div>}
