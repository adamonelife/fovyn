import {useEffect,useMemo,useRef,useState} from 'react';
import {Archive,Check,ChevronRight,Leaf,Pause,Play,Plus,Square,Trash2,X} from 'lucide-react';
import {supabase} from './supabase';
import {goalProgress,targetLabel,type Aggregation,type GoalPeriod,type MeasurementType,type TargetOperator} from './goalsDomain';
import {addGoalRecord,createGoal,deleteEmptyGoal,deleteGoalRecord,listGoals,loadGoalOptions,pruneGoal,setGoalStatus,updateGoal,updateGoalMetadata,updateGoalRecord,type AreaRow,type GoalBundle,type GoalInput,type GoalTracker,type RecordRow,type SubcategoryRow,type UnitRow} from './goalsRepository';
import GrovesPanel from './GrovesPanel';
import {formatDisplayLabel} from './displayLabels';
import {fovynDateKey,shiftDateKey} from './fovynDate';
import {DialogLayer,LogDatePicker} from './ui';
import TreeThumbnail from './TreeThumbnail';
import TreeGuide from './TreeGuide';
import {activePresentation as productPresentation} from './adam/presentation';
import {goalTreeIdentity,treeLevelLabel} from './forestGoalState';
import {goalSourceMetrics,metricDefinition,compatibleSourceUnit,type GoalSourceMetric} from './goalSourceProgress';
import {currencyCodes} from './currencies';
import {subscribeActivityChanges} from './activityInvalidation';

type Options={areas:AreaRow[];units:UnitRow[];subcategories:SubcategoryRow[];trackers:GoalTracker[];timezone:string;weekStartsOn:number;currency:string;categories:{key:string;name:string}[]};
export const recentGoalStart=(timezone='UTC')=>shiftDateKey(fovynDateKey(timezone),-7);

function SignIn({onDone}:{onDone:()=>void}){
  const[email,setEmail]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState('');
  return <div className="goals-auth">
<Leaf/>
<h1>Your Goals grow here.</h1>
<p>Sign in to load your private Goals and progress.</p>
<input type="email" autoComplete="username" aria-label="Email" placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)}/>
<input type="password" autoComplete="current-password" aria-label="Password" placeholder="Password" value={password} onChange={e=>setPassword(e.target.value)}/>{error&&<p className="goal-error" role="alert">{error}</p>}<button onClick={async()=>{setError('');const{error}=await supabase!.auth.signInWithPassword({email,password});if(error)setError(error.message);else onDone();}}>Sign in</button>
</div>;
}

function Editor({options,goal,initialTrackerId='',first=false,close,saved}:{options:Options;goal?:GoalBundle;initialTrackerId?:string;first?:boolean;close:()=>void;saved:()=>void}){
  const rule=goal?.rule;
  const today=()=>fovynDateKey(options.timezone),yesterday=()=>shiftDateKey(today(),-1);
  const[title,setTitle]=useState(goal?.title??'');
  const[description,setDescription]=useState(goal?.description??'');
  const[area,setArea]=useState(goal?.area_key??options.areas[0]?.key??'health');
  const[subcategory,setSubcategory]=useState(goal?.subcategory_id??'');
  const[measurement,setMeasurement]=useState<MeasurementType>(rule?.measurement_type??'count');
  const[unit,setUnit]=useState(rule?.unit_key??'count');
  const[customUnit,setCustomUnit]=useState(rule?.custom_unit??'');
  const[operator,setOperator]=useState<TargetOperator>(rule?.target_operator??'minimum');
  const[targetMin,setTargetMin]=useState(String(rule?.target_min??1));
  const[targetMax,setTargetMax]=useState(String(rule?.target_max??''));
  const[period,setPeriod]=useState<GoalPeriod>(rule?.period??'week');
  const[aggregation,setAggregation]=useState<Aggregation>(rule?.aggregation??'sum');
  const[kind,setKind]=useState<GoalInput['goalKind']>(goal?.goal_kind??'finite');
  const[priority,setPriority]=useState<GoalInput['priority']>(goal?.presentation_priority??(first?'primary':'secondary'));
  const[negotiability,setNegotiability]=useState<GoalInput['negotiability']>(goal?.negotiability??'negotiable');
  const[startsOn,setStartsOn]=useState(goal?.starts_on??today());
  const[endsOn,setEndsOn]=useState(goal?.ends_on??'');
  const[trackerId,setTrackerId]=useState(goal?.tracker_id??initialTrackerId);
  const[saving,setSaving]=useState(false),[error,setError]=useState('');
  const[metric,setMetric]=useState<GoalSourceMetric|''>(goal?.progress_metric??'');
  const[category,setCategory]=useState(goal?.progress_category_key??'');
  const[currency,setCurrency]=useState(goal?.progress_currency??options.currency);
  const definition=metric?metricDefinition(metric):null;
  const units=options.units.filter(x=>x.measurement_type===measurement&&(!metric||compatibleSourceUnit(metric,measurement,x.key)));
  const selectedTracker=!metric?options.trackers.find(x=>x.id===trackerId):undefined;
  useEffect(()=>{if(!goal&&selectedTracker){setArea(selectedTracker.area_key);setSubcategory(selectedTracker.subcategory_id??'');setMeasurement(selectedTracker.measurement_type);setUnit(selectedTracker.unit_key??'');setCustomUnit(selectedTracker.custom_unit??'');if(!title)setTitle(selectedTracker.name)}},[trackerId]);
  useEffect(()=>{if(measurement!=='custom'&&!units.some(x=>x.key===unit))setUnit(units[0]?.key??'');},[measurement,metric]);
  const input=():GoalInput=>({title:title.trim(),description:description.trim(),areaKey:area,subcategoryId:subcategory||undefined,goalKind:kind,priority,negotiability,startsOn,endsOn:endsOn||undefined,measurementType:measurement,unitKey:unit||undefined,customUnit:customUnit.trim()||undefined,operator,targetMin:Number(targetMin),targetMax:targetMax===''?undefined:Number(targetMax),period,aggregation,trackerId:trackerId||undefined,trackerModule:'metrics',trackerName:title.trim(),binding:{progress_metric:metric||null,progress_category_key:definition?.category?category||null:null,progress_currency:definition?.measurement==='money'?currency:null}});
  const valid=title.trim()&&Number.isFinite(Number(targetMin))&&(operator!=='range'||Number.isFinite(Number(targetMax)))&&(measurement!=='custom'||customUnit.trim())&&(Boolean(goal)||startsOn>=recentGoalStart(options.timezone))&&(!metric||Boolean(unit));
  return <DialogLayer title={goal?'Edit Goal':'Add Goal'} close={close} dismissOnBackdrop busy={saving}>
<section className="goal-editor-v1" onMouseDown={e=>e.stopPropagation()}>
<button className="sheet-close" onClick={close} aria-label="Close Goal editor" disabled={saving}>
<X/>
</button>
<p className="eyebrow">{goal?'EDIT GOAL':'+ ADD GOAL'}</p>
<h2>{goal?'Edit Goal':'What would you like to grow?'}</h2>
<div className="goal-form-grid">
<label className="span-2">Goal name<input autoFocus value={title} onChange={e=>setTitle(e.target.value)}/>
</label>
<label className="span-2">Description<textarea value={description} onChange={e=>setDescription(e.target.value)} placeholder="Optional context"/>
</label>
<label className="span-2">Progress source<select value={metric} onChange={e=>{const selected=e.target.value as GoalSourceMetric|'';setMetric(selected);setCategory('');if(selected){const def=metricDefinition(selected);setMeasurement(def.measurement);setUnit(options.units.find(u=>compatibleSourceUnit(selected,u.measurement_type,u.key))?.key??'');setAggregation('sum')}}}><option value="">Manual or existing linked log item</option>{Object.entries(goalSourceMetrics).map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select></label>{definition?.category&&<label className="span-2">Activity category<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">All matching activities</option>{options.categories.map(x=><option value={x.key} key={x.key}>{x.name}</option>)}{category&&!options.categories.some(x=>x.key===category)&&<option value={category}>{category}</option>}</select></label>}{definition?.measurement==='money'&&<label>Currency<select value={currency} onChange={e=>setCurrency(e.target.value)}>{currencyCodes.map(x=><option key={x}>{x}</option>)}</select></label>}{metric&&<p className="span-2">Progress comes directly from recorded {definition?.label.toLowerCase()}. Previous contributions remain in history and are not added again.</p>}{!goal&&!metric&&<label className="span-2">How will this Goal be tracked?<select value={trackerId} onChange={e=>setTrackerId(e.target.value)}><option value="">Create New Log Item</option>{options.trackers.map(x=><option value={x.id} key={x.id}>Use {x.name} · {formatDisplayLabel(x.module)}</option>)}</select></label>}
<label>Area<select value={area} disabled={Boolean(selectedTracker)} onChange={e=>{setArea(e.target.value);setSubcategory('')}}>{options.areas.map(x=>
<option value={x.key} key={x.key}>{x.name}</option>)}</select>
</label>
<label>Subcategory<select value={subcategory} disabled={Boolean(selectedTracker)} onChange={e=>setSubcategory(e.target.value)}>
<option value="">None</option>{options.subcategories.filter(x=>x.area_key===area).map(x=>
<option value={x.id} key={x.id}>{x.name}</option>)}</select>
</label>
<label>Measure<select value={measurement} disabled={Boolean(selectedTracker)||Boolean(metric)} onChange={e=>setMeasurement(e.target.value as MeasurementType)}>{['weight','distance','duration','money','energy','mass','percentage','volume','count','time','rating','custom'].map(x=>
<option value={x} key={x}>{formatDisplayLabel(x)}</option>)}</select>
</label>{measurement==='custom'?<label>Custom unit<input value={customUnit} onChange={e=>setCustomUnit(e.target.value)} placeholder="e.g. chapters"/>
</label>:<label>Unit<select value={unit} onChange={e=>setUnit(e.target.value)}>{units.map(x=>
<option value={x.key} key={x.key}>{x.name} ({x.symbol})</option>)}</select>
</label>}<label>Target rule<select value={operator} onChange={e=>setOperator(e.target.value as TargetOperator)}>
<option value="minimum">At least</option>
<option value="maximum">At most</option>
<option value="exact">Exactly</option>
<option value="range">Range</option>
</select>
</label>
<label>Target<input type="number" inputMode="decimal" step="any" value={targetMin} onChange={e=>setTargetMin(e.target.value)}/>
</label>{operator==='range'&&<label>Upper target<input type="number" inputMode="decimal" step="any" value={targetMax} onChange={e=>setTargetMax(e.target.value)}/>
</label>}<label>Period<select value={period} onChange={e=>setPeriod(e.target.value as GoalPeriod)}>
<option value="day">Daily</option>
<option value="week">Weekly</option>
<option value="month">Monthly</option>
<option value="total">Overall</option>
</select>
</label>
<label>Calculate using<select value={aggregation} onChange={e=>setAggregation(e.target.value as Aggregation)}>
<option value="sum">Total</option>
<option value="count" disabled={!!metric}>Number of records</option>
<option value="latest">Latest amount</option>
<option value="average">Average</option>
</select>
</label>
<label>Goal type<select value={kind} onChange={e=>setKind(e.target.value as GoalInput['goalKind'])}>
<option value="finite">Finite</option>
<option value="permanent">Permanent</option>
<option value="maintenance">Maintenance</option>
</select>
</label>
<label>Show on Home?<select value={priority} onChange={e=>setPriority(e.target.value as GoalInput['priority'])}>
<option value="primary">Yes</option>
<option value="secondary">No</option>
</select>
</label>
<label>Commitment<select value={negotiability} onChange={e=>setNegotiability(e.target.value as GoalInput['negotiability'])}>
<option value="negotiable">Negotiable</option>
<option value="non_negotiable">Non-Negotiable</option>
</select>
</label>
<label className="span-2 goal-start-date">Starts<div><button type="button" className={startsOn===today()?'active':''} onClick={()=>setStartsOn(today())}>Today</button><button type="button" className={startsOn===yesterday()?'active':''} onClick={()=>setStartsOn(yesterday())}>Yesterday</button><input aria-label="Select Goal start date" type="date" min={goal?undefined:recentGoalStart(options.timezone)} value={startsOn} onChange={e=>setStartsOn(e.target.value)}/></div><small>{goal?"Existing dates are preserved":"Up to seven days ago"}</small></label>
<label>Ends<input type="date" value={endsOn} min={startsOn} onChange={e=>setEndsOn(e.target.value)} disabled={kind==='permanent'}/>
</label>
</div>{error&&<p className="goal-error">{error}</p>}<button className="save-record" disabled={!valid||saving} onClick={async()=>{setSaving(true);setError('');try{goal?await updateGoal(goal,input()):await createGoal(input());saved();}catch(e){setError(e instanceof Error?e.message:'Unable to save Goal')}finally{setSaving(false)}}}>{saving?'Saving…':goal?'Save Goal changes':'Add Goal'}</button>
</section>
</DialogLayer>;
}

function MetadataEditor({goal,options,close,saved}:{goal:GoalBundle;options:Options;close:()=>void;saved:()=>void}){const[title,setTitle]=useState(goal.title),[description,setDescription]=useState(goal.description??''),[area,setArea]=useState(goal.area_key),[subcategory,setSubcategory]=useState(goal.subcategory_id??''),[priority,setPriority]=useState(goal.presentation_priority),[error,setError]=useState(''),[busy,setBusy]=useState(false);return <DialogLayer title="Edit Goal details" close={close} dismissOnBackdrop busy={busy}>
<section className="goal-editor-v1" onMouseDown={e=>e.stopPropagation()}>
<button className="sheet-close" onClick={close} aria-label="Close Goal details editor" disabled={busy}>
<X/>
</button>
<p className="eyebrow">EDIT GOAL</p>
<h2>Update how this Goal is presented.</h2>
<div className="goal-form-grid">
<label className="span-2">Goal name<input autoFocus value={title} onChange={e=>setTitle(e.target.value)}/>
</label>
<label className="span-2">Description<textarea value={description} onChange={e=>setDescription(e.target.value)}/>
</label>
<label>Area<select value={area} onChange={e=>{setArea(e.target.value);setSubcategory('')}}>{options.areas.map(x=>
<option value={x.key} key={x.key}>{x.name}</option>)}</select>
</label>
<label>Subcategory<select value={subcategory} onChange={e=>setSubcategory(e.target.value)}>
<option value="">None</option>{options.subcategories.filter(x=>x.area_key===area).map(x=>
<option value={x.id} key={x.id}>{x.name}</option>)}</select>
</label>
<label>Show on Home?<select value={priority} onChange={e=>setPriority(e.target.value as typeof priority)}>
<option value="primary">Yes</option>
<option value="secondary">No</option>
</select>
</label>
</div>{error&&<p className="goal-error">{error}</p>}<button className="save-record" disabled={!title.trim()||busy} onClick={async()=>{setBusy(true);try{await updateGoalMetadata(goal,{title,description,areaKey:area,subcategoryId:subcategory||undefined,priority});saved()}catch(e){setError(e instanceof Error?e.message:'Unable to edit Goal')}finally{setBusy(false)}}}>{busy?'Saving…':'Save Goal details'}</button>
</section>
</DialogLayer>}

function PruneEditor({goal,options,close,saved}:{goal:GoalBundle;options:Options;close:()=>void;saved:()=>void}){const rule=goal.rule!,unit=options.units.find(x=>x.key===rule.unit_key)?.symbol??rule.custom_unit??'',[operator,setOperator]=useState<TargetOperator>(rule.target_operator),[targetMin,setTargetMin]=useState(String(rule.target_min)),[targetMax,setTargetMax]=useState(String(rule.target_max??'')),[period,setPeriod]=useState<GoalPeriod>(rule.period),[aggregation,setAggregation]=useState<Aggregation>(rule.aggregation),[error,setError]=useState(''),[busy,setBusy]=useState(false);const valid=Number.isFinite(Number(targetMin))&&(operator!=='range'||Number.isFinite(Number(targetMax)));return <DialogLayer title="Change Goal target" close={close} dismissOnBackdrop busy={busy}>
<section className="goal-editor-v1" onMouseDown={e=>e.stopPropagation()}>
<button className="sheet-close" onClick={close} aria-label="Close Goal target editor" disabled={busy}>
<X/>
</button>
<p className="eyebrow">PRUNE GOAL</p>
<h2>Change the expectation going forward.</h2>
<p>The previous rule remains attached to the history it governed.</p>
<section className="goal-rule-live">
<span>CURRENT RULE</span>
<b>{targetLabel(rule,unit)}</b>
</section>
<div className="goal-form-grid">
<label>Target rule<select value={operator} onChange={e=>setOperator(e.target.value as TargetOperator)}>
<option value="minimum">At least</option>
<option value="maximum">At most</option>
<option value="exact">Exactly</option>
<option value="range">Range</option>
</select>
</label>
<label>Target<input type="number" inputMode="decimal" step="any" value={targetMin} onChange={e=>setTargetMin(e.target.value)}/>
</label>{operator==='range'&&<label>Upper target<input type="number" inputMode="decimal" step="any" value={targetMax} onChange={e=>setTargetMax(e.target.value)}/>
</label>}<label>Period<select value={period} onChange={e=>setPeriod(e.target.value as GoalPeriod)}>
<option value="day">Daily</option>
<option value="week">Weekly</option>
<option value="month">Monthly</option>
<option value="total">Overall</option>
</select>
</label>
<label>Calculate using<select value={aggregation} onChange={e=>setAggregation(e.target.value as Aggregation)}>
<option value="sum">Total</option>
<option value="count">Number of records</option>
<option value="latest">Latest reading</option>
<option value="average">Average</option>
</select>
</label>
</div>{error&&<p className="goal-error">{error}</p>}<button className="save-record" disabled={!valid||busy} onClick={async()=>{setBusy(true);try{await pruneGoal(goal,{operator,targetMin:Number(targetMin),targetMax:targetMax===''?undefined:Number(targetMax),period,aggregation});saved()}catch(e){setError(e instanceof Error?e.message:'Unable to Prune Goal')}finally{setBusy(false)}}}>{busy?'Pruning…':'Confirm prospective Prune'}</button>
</section>
</DialogLayer>}

function Detail({goal,options,close,changed,openLog,openSource}:{goal:GoalBundle;options:Options;close:()=>void;changed:()=>void;openLog?:(module:string,name:string)=>void;openSource?:(module:string,id?:string,date?:string,sourceType?:string)=>void}){
  const[editing,setEditing]=useState<'details'|'prune'|null>(null),[guideOpen,setGuideOpen]=useState(false),[value,setValue]=useState(''),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const currentDate=fovynDateKey(options.timezone),minimumDate=[goal.starts_on,shiftDateKey(currentDate,-7)].sort().at(-1)!,[occurrenceDate,setOccurrenceDate]=useState(currentDate);
  const[correcting,setCorrecting]=useState<RecordRow|null>(null),[correctedValue,setCorrectedValue]=useState(''),[correctedNote,setCorrectedNote]=useState(''),[correctedDate,setCorrectedDate]=useState(currentDate);
  const submitGuard=useRef(false);
  const unit=goal.progress_currency??goal.recordCurrency??options.units.find(x=>x.key===goal.rule?.unit_key)?.symbol??goal.rule?.custom_unit??'';
  const progress=goal.rule?goalProgress(goal.rule,goal.progressRecords,new Date(),options.weekStartsOn,goal.starts_on,goal.ends_on,options.timezone):{actual:0,percent:0,hasData:false};
  const act=async(fn:()=>Promise<unknown>)=>{setBusy(true);setError('');try{await fn();changed();close();}catch(e){setError(e instanceof Error?e.message:'Unable to update Goal')}finally{setBusy(false)}};
  if(editing==='details')return <Editor options={options} goal={goal} close={()=>setEditing(null)} saved={()=>{setEditing(null);changed();close()}}/>;
  if(editing==='prune')return <PruneEditor options={options} goal={goal} close={()=>setEditing(null)} saved={()=>{setEditing(null);changed();close()}}/>;
  if(productPresentation.forest&&guideOpen)return <TreeGuide goal={{title:goal.title,tree_stage:goal.tree_stage,tree_asset_key:goal.tree_asset_key,tree_species:goal.tree_species}} close={()=>setGuideOpen(false)}/>;
  return <DialogLayer title={goal.title} close={close} dismissOnBackdrop busy={busy}>
<section className="goal-detail-v1" onMouseDown={e=>e.stopPropagation()}>
<button className="sheet-close" onClick={close} aria-label="Close Goal" disabled={busy}>
<X/>
</button>
<p className="eyebrow">{formatDisplayLabel(goal.area_key)} · {formatDisplayLabel(goal.status)} Goal</p>
<div className="goal-tree-identity">{productPresentation.forest&&<TreeThumbnail stage={goal.tree_stage} assetKey={goal.tree_asset_key} species={goal.tree_species}/>}<div><h1>{goal.title}</h1>{productPresentation.forest&&<button className="goal-tree-guide-link" onClick={()=>setGuideOpen(true)}>{treeLevelLabel(goal.tree_stage)} <ChevronRight/></button>}<small>{formatDisplayLabel(goal.area_key)}</small></div></div>{goal.description&&<p>{goal.description}</p>}{goal.progress_metric?<section className="goal-tracked-by"><span>Automatically tracked from</span><b>{metricDefinition(goal.progress_metric).label}</b>{goal.progress_category_key&&<small>{options.categories.find(x=>x.key===goal.progress_category_key)?.name??goal.progress_category_key}</small>}<small>Update the original activity; this Goal recalculates automatically.</small></section>:goal.tracker&&<section className="goal-tracked-by"><span>Tracked by</span><b>{goal.tracker.name}</b>{openLog&&<button onClick={()=>openLog(goal.tracker!.module,goal.tracker!.name)}>Log {goal.tracker.name}</button>}</section>}<div className="goal-live-progress">
<div>
<b>{Math.round(progress.percent)}%</b>
<span>Current progress</span>
</div>
<div>
<b>{progress.hasData?`${progress.actual.toLocaleString(undefined,{maximumFractionDigits:2})} ${unit}`:'No records'}</b>
<span>Recorded this {formatDisplayLabel(goal.rule?.period)}</span>{goal.progressWarning&&<small>{goal.progressWarning}</small>}
</div>
</div>{goal.rule&&<section className="goal-rule-live">
<span>CURRENT RULE</span>
<b>{targetLabel(goal.rule,unit)}</b>
<small>Effective from {new Date(goal.rule.effective_from+'T12:00').toLocaleDateString()}</small>
</section>}{goal.status==='active'&&!goal.progress_metric&&<section className="goal-contribute">
<h3>Log a real contribution</h3>
<LogDatePicker selectedDate={occurrenceDate} today={currentDate} minDate={minimumDate} maxDate={currentDate} existingDates={goal.records.map(record=>fovynDateKey(options.timezone,new Date(record.occurred_at)))} onSelect={setOccurrenceDate}/>{goal.records.some(record=>fovynDateKey(options.timezone,new Date(record.occurred_at))===occurrenceDate)&&<p className="log-date-note">A contribution already exists on this date. Logging will add another.</p>}<div>
<input type="number" inputMode="decimal" step="any" aria-label={`Contribution value ${unit}`} value={value} onChange={e=>setValue(e.target.value)} placeholder={`Value ${unit}`}/>
<input aria-label="Optional contribution note" value={note} onChange={e=>setNote(e.target.value)} placeholder="Optional note"/>
<button disabled={busy||!Number.isFinite(Number(value))||value==='' } onClick={async()=>{if(submitGuard.current)return;submitGuard.current=true;try{await act(()=>addGoalRecord(goal,Number(value),occurrenceDate,options.timezone,note))}finally{submitGuard.current=false}}}>
<Plus/> Log</button>
</div>
</section>}<section className="goal-record-list">
<h3>{goal.progress_metric?'Source records this period':'Contribution history'}</h3>{(goal.progress_metric?goal.progressRecords:goal.records).slice().sort((a,b)=>b.occurred_at.localeCompare(a.occurred_at)).map(r=>
<div key={r.id}>{correcting?.id===r.id?<div className="record-correction">
<input aria-label="Contribution date" type="date" min={minimumDate} max={currentDate} value={correctedDate} onChange={e=>setCorrectedDate(e.target.value)}/>
<input type="number" inputMode="decimal" step="any" aria-label="Corrected contribution value" value={correctedValue} onChange={e=>setCorrectedValue(e.target.value)}/>
<input aria-label="Corrected contribution note" value={correctedNote} onChange={e=>setCorrectedNote(e.target.value)}/>
<button disabled={busy||correctedValue===''} onClick={()=>act(()=>updateGoalRecord(goal,r,Number(correctedValue),correctedDate,options.timezone,correctedNote))}>Save</button>
<button onClick={()=>setCorrecting(null)}>Cancel</button>
</div>:<>
<span>
<b>{r.value} {r.custom_unit??unit}</b>
<small>{r.note||'Contribution'}{r.corrected_at?' · corrected':''}</small>
</span>
<time>{new Date(r.occurred_at).toLocaleString(undefined,{timeZone:options.timezone})}</time>
<span className="record-buttons">
{r.derived?<>{openSource&&r.source_module&&<button onClick={()=>openSource(r.source_module!,r.source_id,r.activity_date??fovynDateKey(options.timezone,new Date(r.occurred_at)),r.source_type)}>Open source</button>}</>:<><button onClick={()=>{setCorrecting(r);setCorrectedValue(String(r.value));setCorrectedNote(r.note??'');setCorrectedDate(fovynDateKey(options.timezone,new Date(r.occurred_at)))}}>Correct</button>
<button className="danger" onClick={()=>{if(confirm('Remove this contribution from progress?'))act(()=>deleteGoalRecord(r))}}>Remove</button></>}
</span>
</>}</div>)}{!(goal.progress_metric?goal.progressRecords:goal.records).length&&<p>No qualifying records yet.</p>}</section>{goal.progress_metric&&goal.records.length>0&&<section className="goal-record-list"><h3>Previous linked contributions</h3><p>Preserved for reference. These are not counted again while automatic progress is enabled.</p>{goal.records.map(r=><div key={r.id}><span>{r.value} {r.custom_unit??r.unit_key??''} · {r.note??'Contribution'}</span><time>{fovynDateKey(options.timezone,new Date(r.occurred_at))}</time></div>)}</section>}{goal.ruleHistory.length>1&&<section className="goal-record-list">
<h3>Rule history</h3>{goal.ruleHistory.map(rule=>
<div key={rule.id}>
<span>
<b>{targetLabel(rule,options.units.find(x=>x.key===rule.unit_key)?.symbol??rule.custom_unit??'')}</b>
<small>{rule.effective_to?'Previous rule':'Current rule'}</small>
</span>
<time>{rule.effective_from} → {rule.effective_to??'now'}</time>
</div>)}</section>}{goal.events.some(event=>productPresentation.forest||event.event_type!=='tree_grew')&&<section className="goal-record-list growth-rings">
<h3>{productPresentation.forest?'Growth Rings':'Goal history'}</h3>{goal.events.filter(event=>productPresentation.forest||event.event_type!=='tree_grew').map(event=>
<div key={event.id}>
{event.event_type==='tree_grew'?<TreeThumbnail className="growth-ring-tree" stage={Number(event.details.tree_stage??goal.tree_stage)} species={goalTreeIdentity(Number(event.details.tree_stage??goal.tree_stage)).species}/>:null}
<span>
<b>{event.event_type==='tree_grew'?`Grew to ${treeLevelLabel(Number(event.details.tree_stage??goal.tree_stage))}`:formatDisplayLabel(event.event_type)}</b>
</span>
<time>{new Date(event.occurred_at).toLocaleString()}</time>
</div>)}</section>}{error&&<p className="goal-error">{error}</p>}<div className="goal-actions">
<button onClick={() => setEditing('details')}>Edit Goal</button>{goal.status==='active'&&goal.rule&&<button onClick={() => setEditing('prune')}>Prune Goal</button>}{goal.status==='active'&&<button onClick={()=>act(()=>setGoalStatus(goal,'dormant'))}>
<Pause/> Make Dormant</button>}{goal.status==='dormant'&&<button onClick={()=>act(()=>setGoalStatus(goal,'active'))}>
<Play/> Awaken</button>}{!['completed','archived'].includes(goal.status)&&<button onClick={()=>act(()=>setGoalStatus(goal,'completed'))}>
<Check/> Complete</button>}{!['ended','archived'].includes(goal.status)&&<button onClick={()=>act(()=>setGoalStatus(goal,'ended'))}>
<Square/> End</button>}{!goal.records.length&&!goal.progress_metric&&<button className="danger" onClick={()=>{if(confirm('Delete this empty Goal permanently?'))act(()=>deleteEmptyGoal(goal))}}>
<Trash2/> Delete</button>}</div>
</section>
</DialogLayer>;
}

export default function GoalsModule({onFirstSetupComplete,initialTrackerId='',initialGoalId,startCreating=false,onInitialGoalHandled,onInitialTrackerHandled,openLog,openSource}:{onFirstSetupComplete?:()=>Promise<void>|void;initialTrackerId?:string;initialGoalId?:string;startCreating?:boolean;onInitialGoalHandled?:()=>void;onInitialTrackerHandled?:()=>void;openLog?:(module:string,name:string)=>void;openSource?:(module:string,id?:string,date?:string,sourceType?:string)=>void}={}){
  const[sessionChecked,setSessionChecked]=useState(false),[signedIn,setSignedIn]=useState(false),[goals,setGoals]=useState<GoalBundle[]>([]),[options,setOptions]=useState<Options>({areas:[],units:[],subcategories:[],trackers:[],timezone:'UTC',weekStartsOn:1,currency:'USD',categories:[]}),[loading,setLoading]=useState(true),[error,setError]=useState(''),[creating,setCreating]=useState(Boolean(initialTrackerId)||startCreating),[selected,setSelected]=useState<GoalBundle|null>(null),[filter,setFilter]=useState<'primary'|'secondary'|'dormant'|'completed'|'ended'>('primary'),[view,setView]=useState<'goals'|'groves'>('goals');
  const load=async()=>{setLoading(true);setError('');try{const[o,g]=await Promise.all([loadGoalOptions(),listGoals()]);setOptions(o);setGoals(g);setSignedIn(true);}catch(e){setError(e instanceof Error?e.message:'Unable to load Goals')}finally{setLoading(false);setSessionChecked(true)}};
  useEffect(()=>{supabase.auth.getSession().then(x=>{if(x.data.session)load();else{setSessionChecked(true);setLoading(false)}});const{data}=supabase.auth.onAuthStateChange((_e,s)=>{setSignedIn(Boolean(s));if(s)load()});return()=>data.subscription.unsubscribe();},[]);
  useEffect(()=>subscribeActivityChanges(()=>{if(signedIn)void load()}),[signedIn]);
  useEffect(()=>{if(selected)setSelected(goals.find(g=>g.id===selected.id)??null)},[goals]);
  useEffect(()=>{if(initialGoalId&&goals.length){const goal=goals.find(g=>g.id===initialGoalId);if(goal){setSelected(goal);onInitialGoalHandled?.();}}},[initialGoalId,goals]);
  useEffect(()=>{if(startCreating)onInitialGoalHandled?.();},[startCreating]);
  const visible=useMemo(()=>goals.filter(g=>filter==='primary'||filter==='secondary'?g.status==='active'&&g.presentation_priority===filter:g.status===filter),[goals,filter]);
  if(!sessionChecked||loading)return <div className="page-wrap goals-loading" role="status">Loading Goals…</div>;
  if(!signedIn)return <div className={productPresentation.forest?"page-wrap":"page-wrap goals-without-forest"}>
<SignIn onDone={load}/>
</div>;
  return <div className={productPresentation.forest?"page-wrap":"page-wrap goals-without-forest"}>
<header className="page-head">
<div>
<p className="eyebrow">GOALS</p>
<h1>Your goals.</h1>
</div>{view==='goals'&&<button className="soft-button" onClick={()=>setCreating(true)}>
<Plus size={17}/> Add Goal</button>}</header>{error&&<p className="goal-error" role="alert">{error}</p>}<div className="goals-view-switch" aria-label="Goals views">
<button aria-pressed={view==='goals'} className={view==='goals'?'active':''} onClick={()=>setView('goals')}>Goals</button>
<button aria-pressed={view==='groves'} className={view==='groves'?'active':''} onClick={()=>setView('groves')}>Groves</button>
</div>{view==='groves'?<GrovesPanel goals={goals}/>:<>
<div className="goal-tabs goal-tabs-primary">{(['primary','secondary'] as const).map(x=>
<button aria-pressed={filter===x} className={filter===x?'active':''} onClick={()=>setFilter(x)} key={x}>{formatDisplayLabel(x)}</button>)}</div>
<div className="goal-tabs goal-tabs-secondary">{(['dormant','completed','ended'] as const).map(x=>
<button aria-pressed={filter===x} className={filter===x?'active':''} onClick={()=>setFilter(x)} key={x}>{formatDisplayLabel(x,{dormant:productPresentation.forest?'Dormant Woods':'Dormant Goals'})}</button>)}</div>
<div className="goals-list">{visible.map(goal=>{const unit=goal.progress_currency??goal.recordCurrency??options.units.find(x=>x.key===goal.rule?.unit_key)?.symbol??goal.rule?.custom_unit??'';const progress=goal.rule?goalProgress(goal.rule,goal.progressRecords,new Date(),options.weekStartsOn,goal.starts_on,goal.ends_on,options.timezone):{actual:0,percent:0,hasData:false};return <article className="goal-card" key={goal.id}>
{productPresentation.forest&&<TreeThumbnail stage={goal.tree_stage} assetKey={goal.tree_asset_key} species={goal.tree_species}/>}
<div className="goal-info">
<span>{options.areas.find(x=>x.key===goal.area_key)?.name??formatDisplayLabel(goal.area_key)} · {formatDisplayLabel(goal.negotiability)}</span>
<h2>{goal.title}</h2>
{productPresentation.forest&&<strong className="goal-card-tree-label">{treeLevelLabel(goal.tree_stage)}</strong>}
<p>{goal.rule?targetLabel(goal.rule,unit):'No active rule'}</p>
<div className="goal-metrics">
<span>
<b>{Math.round(progress.percent)}%</b> current period</span>
<span>
<b>{progress.hasData?`${progress.actual.toLocaleString(undefined,{maximumFractionDigits:2})} ${unit}`:'No records'}</b> recorded</span>
<span>
<b>{formatDisplayLabel(goal.goal_kind)}</b> Goal</span>
</div>
<div className="goal-progress" role="meter" aria-label={`${goal.title} progress`} aria-valuemin={0} aria-valuemax={Math.max(100,Math.round(progress.percent))} aria-valuenow={Math.round(progress.percent)} aria-valuetext={`${Math.round(progress.percent)}% current period`}>
<i style={{width:`${progress.percent}%`}}/>
</div>
</div>
<button className="goal-open" onClick={()=>setSelected(goal)} aria-label={`View Goal: ${goal.title}`}>
<ChevronRight/>
</button>
</article>})}{!visible.length&&<div className="empty-state">
<Leaf/>
<h2>No {formatDisplayLabel(filter,{dormant:productPresentation.forest?'Dormant Woods':'Dormant Goals'})} Goals</h2>
<p>{filter==='primary'?'Choose “Show on Home” when planting or editing a Goal.':'Nothing is stored here yet.'}</p>
</div>}</div>
</>}{creating&&<Editor options={options} initialTrackerId={initialTrackerId} first={!goals.length} close={()=>{setCreating(false);onInitialTrackerHandled?.()}} saved={async()=>{const first=!goals.length;setCreating(false);onInitialTrackerHandled?.();if(first&&onFirstSetupComplete)await onFirstSetupComplete();else await load()}}/>}{selected&&<Detail goal={selected} options={options} close={()=>setSelected(null)} changed={load} openLog={openLog} openSource={openSource}/>}</div>;
}
