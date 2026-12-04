import type { Session } from "@supabase/supabase-js";
import './recovery-programmes.css';
import { useEffect, useMemo, useRef, useState } from "react";
import { Calculator, Check, HeartPulse, MoreHorizontal, Plus, Timer, Trophy, X, BookOpen, Dumbbell, ChevronRight, CalendarDays } from "lucide-react";
import { loadWorkoutWithCache } from "./workoutReadCache";
import {ExerciseLibrary,TrainingTemplates,GymManager,PersonalBests,E1RMCalculator,TrainingHistorySheet,RouteBoundary} from './lazyRoutes';
import UnifiedExercisePicker from './UnifiedExercisePicker';
import {subscribeActivityChanges} from './activityInvalidation';
import {backRequestEvent} from './v24Navigation';
import {DialogLayer} from './ui';
import {loadStrengthSets} from './strengthRepository';
import type {StrengthPBEvent,StrengthSet} from './strengthDomain';
import {liveSetKey,liveWorkoutBests,savedWorkoutBestNames,type LiveStrengthSet} from './liveWorkoutStrength';
import './workout-strength.css';
import {normalizeExerciseReference} from './exerciseReference';
import {loadGymContext,quickCreateExercise,rankExercise,saveGymTemplatePreference,selectGym,type GymProfile,type MovementFamily} from './gymRepository';
import { formatDisplayLabel } from './displayLabels';
import { supabase } from "./supabase";
import type {PlannedOccurrence} from './plannedActivityDomain';
import {completePlanForActual,readPendingWorkoutPlanLink,keepPendingWorkoutPlanLink,clearPendingWorkoutPlanLink,type CompletedActivity,type PlanReference,type PlanCompletion} from './planningCompletion';
import {PlanCompletionFeedback} from './PlanCompletionFeedback';
import {quickCaptureDefaultOptions,quickCaptureRouteIdentity} from './quickCaptureRouting';
import {getDataContext} from './testMode';
import {fovynDateKey,shiftDateKey} from './fovynDate';
import {blankHistoricalSets,historicalWorkoutMetadata,validateHistoricalSets} from './historicalWorkout';
import {loadWeeklyTimezone} from './weeklyRepository';
import {prepareRecoveryWorkout,recoveryPrescriptionSetCount,type RecoveryProgrammeData} from './recoveryProgrammeRepository';
import {
  listTemplates,
  loadWorkout,
  saveWorkout,
  reviewHistoricalWorkoutDuplicates,
  saveTemplate,
  type WorkoutTemplate,
  type WorkoutSave,
} from "./trainingRepository";
import {
  calculateTarget,
  latestForExercise,
  recommendationLabel,
  type BuiltExercise,
  type Exercise,
  type ExerciseRule,
  type LoggedExercise,
  type SetPerformance,
} from "./trainingEngine";
import {
  queueWorkout,
  queuedWorkouts,
} from "./trainingOffline";
type Item = BuiltExercise & {
  sets: LiveStrengthSet[];
  sideSets?:{left:LiveStrengthSet[];right:LiveStrengthSet[]};
  rpe: string;
  notes: string;
};
const isBodyweight = (exercise: Exercise) =>
  ["bodyweight", "assisted_bodyweight"].includes(exercise.resistanceType ?? "") ||
  (exercise.weightConvention??'').startsWith('bodyweight_') ||
  exercise.equipment === "Bodyweight" || exercise.equipment === "Pull-up Bar";
function TrainingPreviousPerformance({last}:{last:LoggedExercise}){
  return <div className="previous"><span>Previous</span><div>{last.sets.map((set,index)=><b key={index}>{set.kg||'—'}×{set.value??'—'}</b>)}</div></div>;
}
const strengthNumber=(value:number)=>new Intl.NumberFormat(undefined,{maximumFractionDigits:2}).format(value);
function LivePersonalBest({event}:{event:StrengthPBEvent}){
  return <details className="live-pb"><summary><Trophy size={14}/> PB if saved <span>· View previous</span></summary><ul>{event.records.map(record=><li key={`${record.type}:${record.reps??''}`}><b>{record.type==='weight'?'Heaviest set':record.type==='e1rm'?'Estimated 1RM':`Best ${record.reps} rep${record.reps===1?'':'s'}`}: {strengthNumber(record.value)} kg</b>{record.previous?<span>Previous: {strengthNumber(record.previous.value)} kg ({strengthNumber(record.previous.set.weightKg??0)} kg × {record.previous.set.reps??'—'})</span>:<span>First recorded best</span>}</li>)}</ul></details>;
}
function TrainingSetRow({exercise,set,index,onChange,pb}:{exercise:Exercise;set:SetPerformance;index:number;onChange:(key:'kg'|'value',value:string)=>void;pb?:StrengthPBEvent}){
  return <><div className="live-set"><b><span>Set </span>{index+1}</b><input type="number" inputMode="decimal" step="any" min="0" value={set.kg} placeholder={isBodyweight(exercise)?"BW":"kg"} aria-label={`${exercise.exerciseName} set ${index+1} load`} onChange={event=>onChange('kg',event.target.value)}/><input type="number" inputMode="numeric" step="1" min="0" value={set.value??''} aria-label={`${exercise.exerciseName} set ${index+1} ${exercise.trackingType}`} onChange={event=>onChange('value',event.target.value)}/></div>{pb&&<LivePersonalBest event={pb}/>}</>;
}
function TrainingExerciseActions({first,last,onMove,onReplace,onRemove}:{first:boolean;last:boolean;onMove:(direction:number)=>void;onReplace:()=>void;onRemove:()=>void}){
  return <details className="exercise-action-menu"><summary aria-label="Exercise actions"><MoreHorizontal/></summary><div><button disabled={first} onClick={()=>onMove(-1)}>Move up</button><button disabled={last} onClick={()=>onMove(1)}>Move down</button><button onClick={onReplace}>Replace exercise</button><button className="danger" onClick={onRemove}>Remove exercise</button></div></details>;
}
function TrainingRestControl({seconds,setSeconds,start}:{seconds:string;setSeconds:(value:string)=>void;start:()=>void}){
  return <div className="rest-control"><input type="number" inputMode="numeric" step="1" min="1" value={seconds} onChange={event=>setSeconds(event.target.value)} aria-label="Rest seconds"/><button onClick={start}><Timer/>Start rest</button></div>;
}
export default function WorkoutModule({
  close,
  onSaved,
  embedded=false,ownerId,isTest,initialTrainingId,onInitialTrainingHandled,openHistory,plannedOccurrence,
}: {
  close: () => void;
  onSaved: (t: string, v: string) => void;
  embedded?:boolean;ownerId?:string;isTest?:boolean;initialTrainingId?:string;onInitialTrainingHandled?:()=>void;openHistory?:()=>void;plannedOccurrence?:PlannedOccurrence;
}) {
  const [session, setSession] = useState<Session | null>(),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    if(ownerId)return;
    supabase?.auth.getSession().then((x) => setSession(x.data.session));
    const { data } = supabase!.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [ownerId]);
  const owner=ownerId??session?.user.id;
  if (!owner)
    return (
      <DialogLayer title="Training sign in" close={close}>
        <section className="workout-auth">
          <button className="sheet-close" onClick={close} aria-label="Close">
            <X />
          </button>
          <p className="eyebrow">TRAINING</p>
          <h2>Sign in to your workout library.</h2>
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
          />
          {error && <p className="workout-error">{error}</p>}
          <button
            className="save-record"
            onClick={async () => {
              const { error } = await supabase!.auth.signInWithPassword({
                email,
                password,
              });
              if (error) setError(error.message);
            }}
          >
            Sign in
          </button>
        </section>
      </DialogLayer>
    );
  return <Start key={`${owner}:${isTest??getDataContext()==='test'}`} ownerId={owner} isTest={isTest??getDataContext()==='test'} plannedOccurrence={plannedOccurrence} embedded={embedded} close={close} onSaved={onSaved} initialTrainingId={initialTrainingId} onInitialTrainingHandled={onInitialTrainingHandled} openHistory={openHistory}/>;
}
function Start(p: {
  ownerId:string;isTest:boolean;plannedOccurrence?:PlannedOccurrence;embedded?:boolean;initialTrainingId?:string;onInitialTrainingHandled?:()=>void;openHistory?:()=>void;
  close: () => void;
  onSaved: (t: string, v: string) => void;
}) {
  const [templates, setTemplates] = useState<WorkoutTemplate[]>([]),
    [choice, setChoice] = useState<{
      type: string;
      variant: string;
      manual: boolean;
      templateId?:string;
      templateName?:string;
      gymId?:string;
      gymName?:string;
      historical?:boolean;
    }>(),
    [libraryOpen,setLibraryOpen]=useState(false),
    [pbOpen,setPbOpen]=useState(false),
    [gymManagerOpen,setGymManagerOpen]=useState(false),
    [gyms,setGyms]=useState<GymProfile[]>([]),
    [gymId,setGymId]=useState(''),
    [templatesOpen,setTemplatesOpen]=useState(false),
    [pending, setPending] = useState(0),
    [queueError, setQueueError] = useState(''),
    [templateError,setTemplateError]=useState(''),[templatesLoading,setTemplatesLoading]=useState(true),
    [recent,setRecent]=useState<{id:string;performed_on:string;workout_type:string;variant:string;duration_min:number|null}[]>(),[recentError,setRecentError]=useState(''),[trainingRecord,setTrainingRecord]=useState<string|undefined>(p.initialTrainingId);
  const [pendingPlanLink,setPendingPlanLink]=useState(()=>readPendingWorkoutPlanLink(p.ownerId,p.isTest)),[pendingLinkBusy,setPendingLinkBusy]=useState(false),[pendingLinkResult,setPendingLinkResult]=useState<PlanCompletion>();
  const retryPendingLink=async(reference?:PlanReference)=>{if(!pendingPlanLink||pendingLinkBusy)return;setPendingLinkBusy(true);const result=await completePlanForActual(p.ownerId,p.isTest,pendingPlanLink.actual,reference??pendingPlanLink.reference);setPendingLinkResult(result);setPendingLinkBusy(false);if(result.kind==='none'||result.kind==='linked'){clearPendingWorkoutPlanLink(p.ownerId,p.isTest,pendingPlanLink.actual.id);setPendingPlanLink(undefined)}};
  const loadTemplates=()=>{setTemplatesLoading(true);setTemplateError('');return listTemplates().then(setTemplates).catch(error=>setTemplateError(error instanceof Error?error.message:'Could not load workout templates')).finally(()=>setTemplatesLoading(false))};
  useEffect(()=>{if(p.initialTrainingId){setTrainingRecord(p.initialTrainingId);p.onInitialTrainingHandled?.()}},[p.initialTrainingId]);
  useEffect(()=>{
    if(!p.embedded)return;
    let active=true;
    const load=async()=>{try{const result=await supabase.from('training_sessions').select('id,performed_on,workout_type,variant,duration_min').eq('owner_id',p.ownerId).order('performed_on',{ascending:false}).order('id',{ascending:false}).limit(5);if(result.error)throw result.error;if(active){setRecent((result.data??[]) as typeof recent);setRecentError('')}}catch(reason){if(active)setRecentError(reason instanceof Error?reason.message:'Could not load recent workouts')}};
    void load();const unsubscribe=subscribeActivityChanges(()=>{void load()},['training_sessions']);return()=>{active=false;unsubscribe()};
  },[p.embedded,p.ownerId]);
  useEffect(() => {
    void loadTemplates();
    loadGymContext().then(x=>{setGyms(x.gyms);setGymId(x.selectedGymId??x.gyms[0]?.id??'')}).catch(e=>setQueueError(e.message));
    let active = true;
    queuedWorkouts().then(items => { if (active) setPending(items.length); }).catch(error => { if (active) setQueueError(error instanceof Error ? error.message : 'Could not read local workout drafts.'); });
    return () => { active = false; };
  }, []);
  useEffect(()=>{
    if(choice||(!pbOpen&&!libraryOpen&&!gymManagerOpen&&!templatesOpen&&!trainingRecord))return;
    const back=(event:Event)=>{if(event.defaultPrevented)return;event.preventDefault();if(trainingRecord)setTrainingRecord(undefined);else if(pbOpen)setPbOpen(false);else if(libraryOpen)setLibraryOpen(false);else if(gymManagerOpen)setGymManagerOpen(false);else setTemplatesOpen(false)};
    window.addEventListener(backRequestEvent,back);return()=>window.removeEventListener(backRequestEvent,back);
  },[choice,pbOpen,libraryOpen,gymManagerOpen,templatesOpen,trainingRecord]);
  const closeEditor=()=>{if(p.embedded){setChoice(undefined);setPendingPlanLink(readPendingWorkoutPlanLink(p.ownerId,p.isTest));setPendingLinkResult(undefined);void loadTemplates()}else p.close()};
  if (choice) return <Editor {...choice} {...p} close={closeEditor} />;
  if(pbOpen)return <RouteBoundary routeKey="personal-bests" close={()=>setPbOpen(false)}><PersonalBests close={()=>setPbOpen(false)}/></RouteBoundary>;
  if(libraryOpen)return <RouteBoundary routeKey="exercise-library" close={()=>setLibraryOpen(false)}><ExerciseLibrary close={()=>{setLibraryOpen(false);void loadTemplates()}}/></RouteBoundary>;
  if(gymManagerOpen)return <RouteBoundary routeKey="gym-manager" close={()=>setGymManagerOpen(false)}><GymManager close={()=>{setGymManagerOpen(false);loadGymContext().then(x=>{setGyms(x.gyms);setGymId(x.selectedGymId??x.gyms[0]?.id??'')})}}/></RouteBoundary>;
  if(templatesOpen)return <RouteBoundary routeKey="training-templates" close={()=>setTemplatesOpen(false)}><TrainingTemplates close={()=>{setTemplatesOpen(false);void loadTemplates()}} onStart={template=>{setTemplatesOpen(false);setChoice({type:template.type,variant:template.variant,manual:false,templateId:template.id,templateName:template.name,gymId,gymName:gyms.find(g=>g.id===gymId)?.name})}}/></RouteBoundary>;
  if(p.embedded)return <section className="page-wrap v24-training-landing">
    <header><h1>Training</h1></header>
    {p.plannedOccurrence&&<p className="v24-training-notice" role="status">Planned {p.plannedOccurrence.activity.label} · {p.plannedOccurrence.date}. Choose a workout to log; your plan is only completed after the workout is saved.</p>}
    {pendingPlanLink&&<section className="v24-training-notice"><p role="status">A saved workout on {pendingPlanLink.actual.date} has an unconfirmed planning link. Do not record the workout again.</p><button type="button" className="soft-button" disabled={pendingLinkBusy} onClick={()=>void retryPendingLink()}>Check saved workout link</button><PlanCompletionFeedback busy={pendingLinkBusy} completion={pendingLinkResult} choose={reference=>void retryPendingLink(reference)} retry={()=>void retryPendingLink()}/><button type="button" className="soft-button" disabled={pendingLinkBusy} onClick={()=>{clearPendingWorkoutPlanLink(p.ownerId,p.isTest,pendingPlanLink.actual.id);setPendingPlanLink(undefined);setPendingLinkResult(undefined)}}>Keep saved workout unlinked</button></section>}
    <div className="gym-selector"><label>Gym<select value={gymId} onChange={async e=>{
      const previous=gymId,next=e.target.value;setGymId(next);
      try{await selectGym(next)}catch(error){setGymId(previous);setQueueError(error instanceof Error?error.message:'Could not select gym')}
    }}>{gyms.length===0&&<option value="">No gym selected</option>}{gyms.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label></div>
    {queueError&&<p role="alert" className="goal-error">{queueError}</p>}
    {pending>0&&<p className="v24-training-notice" role="status">{pending} preserved workout draft{pending===1?'':'s'} on this device. Not confirmed uploaded; replay is paused.</p>}
    <button className="manual-workout" type="button" onClick={()=>setChoice({type:'Manual',variant:'Custom',manual:true,gymId,gymName:gyms.find(g=>g.id===gymId)?.name})}><Plus size={22}/><span><b>Start workout</b><small>Manual workout</small></span><ChevronRight/></button>
    {!p.plannedOccurrence&&<button className="manual-workout" type="button" onClick={()=>setChoice({type:'Manual',variant:'Custom',manual:true,historical:true,gymId,gymName:gyms.find(g=>g.id===gymId)?.name})}><CalendarDays size={22}/><span><b>Log past workout</b><small>Enter a completed session</small></span><ChevronRight/></button>}
    <section><h2>Saved programmes</h2>
      {templatesLoading&&<p role="status" className="v24-training-notice">Loading programmes…</p>}
      {templateError&&<p role="alert" className="goal-error">{templateError} <button type="button" onClick={()=>void loadTemplates()}>Retry</button></p>}
      <div className="template-grid">{templates.map(t=><button type="button" key={t.id} onClick={()=>setChoice({type:t.type,variant:t.variant,manual:false,templateId:t.id,templateName:t.name,gymId,gymName:gyms.find(g=>g.id===gymId)?.name})}><b>{t.name}</b><span>{t.exerciseCount} exercise{t.exerciseCount===1?'':'s'}</span></button>)}</div>
      {!templatesLoading&&!templateError&&templates.length===0&&<p className="v24-training-empty">No saved programmes. <button type="button" onClick={()=>setTemplatesOpen(true)}>Create template</button></p>}
    </section>
    <section className="v24-training-recent"><h2>Recent workouts</h2>
      {recentError&&<p role="alert" className="goal-error">{recentError}</p>}
      {!recent&&!recentError&&<p role="status">Loading recent workouts…</p>}
      {recent?.map(row=><button type="button" key={row.id} onClick={()=>setTrainingRecord(row.id)}><Dumbbell size={20}/><span><strong>{row.workout_type} {row.variant}</strong><small>{row.performed_on}{row.duration_min!=null?` · ${row.duration_min} min`:''}</small></span><ChevronRight size={18}/></button>)}
      {recent?.length===0&&<p className="v24-training-empty">No workout history yet.</p>}
      {p.openHistory&&<button type="button" onClick={p.openHistory}><CalendarDays size={18}/><span>View full history</span><ChevronRight size={18}/></button>}
    </section>
    <section><h2>Training tools</h2><div className="v24-training-tools">
      <button type="button" onClick={()=>setPbOpen(true)}><Trophy size={20}/> Personal Bests</button>
      <button type="button" onClick={()=>setLibraryOpen(true)}><BookOpen size={20}/> Exercise Library</button>
      <button type="button" onClick={()=>setChoice({type:'Recovery',variant:'Programme',manual:true,gymId,gymName:gyms.find(g=>g.id===gymId)?.name})}><HeartPulse size={20}/> Recovery workout</button>
    </div></section>
    <details className="v24-admin"><summary>Manage training</summary><div className="v24-training-tools"><button type="button" onClick={()=>setGymManagerOpen(true)}>Manage gyms</button><button type="button" onClick={()=>setTemplatesOpen(true)}>Manage templates</button></div><p className="v24-training-notice">Automatic offline replay is paused while safe retries are prepared. Existing drafts are preserved on this device.</p></details>
    {trainingRecord&&<RouteBoundary routeKey={trainingRecord} close={()=>setTrainingRecord(undefined)}><TrainingHistorySheet id={trainingRecord} close={()=>setTrainingRecord(undefined)} saved={()=>setTrainingRecord(undefined)}/></RouteBoundary>}
  </section>;
  return (
    <DialogLayer title="Start a workout" close={p.close}>
      <section className="workout-start">
        <button className="sheet-close" onClick={p.close} aria-label="Close training">
          <X />
        </button>
        <p className="eyebrow">START A WORKOUT</p>
        <h2>Manual or saved template?</h2><div className="gym-selector"><label>Where are you training today?<select value={gymId} onChange={async e=>{setGymId(e.target.value);await selectGym(e.target.value)}}>{gyms.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label><button className="exercise-library-link" onClick={()=>setGymManagerOpen(true)}>Manage gyms</button></div>{queueError && <p role="alert">{queueError}</p>}<p role="status">Automatic offline replay is paused while safe retries are prepared. Existing drafts are preserved on this device.</p>
        {pending > 0 && (
          <p className="sync-note">
            {pending} workout{pending > 1 ? "s" : ""} preserved on this device (automatic replay paused)
          </p>
        )}
        <button
          className="manual-workout"
          onClick={() =>
            setChoice({ type: "Manual", variant: "Custom", manual: true, gymId, gymName:gyms.find(g=>g.id===gymId)?.name })
          }
        >
          <Plus /> Manual workout
        </button>
        <button className="manual-workout" onClick={()=>setChoice({type:'Recovery',variant:'Programme',manual:true,gymId,gymName:gyms.find(g=>g.id===gymId)?.name})}><HeartPulse/> Recovery workout</button>
        <button className="manual-workout" onClick={()=>setPbOpen(true)}><Trophy/> Personal Bests</button>
        <button className="exercise-library-link" onClick={()=>setLibraryOpen(true)}>Exercise Library</button>
        <button className="exercise-library-link" onClick={()=>setTemplatesOpen(true)}>Manage Templates</button>
        <p className="choice-label">SAVED TEMPLATES</p>
        <div className="template-grid">
          {templates.map((t) => (
            <button
              key={t.id}
              onClick={() => setChoice({type:t.type,variant:t.variant,manual:false,templateId:t.id,templateName:t.name,gymId,gymName:gyms.find(g=>g.id===gymId)?.name})}
            >
              <span>{t.exerciseCount} exercise{t.exerciseCount===1?'':'s'}</span>
              <b>{t.name}</b>
            </button>
          ))}
        </div>
        {templates.length===0&&<div className="ui-empty"><p>No workout templates yet.</p><button className="soft-button" onClick={()=>setTemplatesOpen(true)}>Create Template</button></div>}
      </section>
    </DialogLayer>
  );
}
function Editor({
  type,
  variant,
  manual,
  templateId,
  templateName,
  gymId,
  gymName,
  historical=false,
  close,
  onSaved,
  ownerId,isTest,plannedOccurrence,
}: {
  type: string;
  variant: string;
  manual: boolean;
  templateId?:string;
  templateName?:string;
  gymId?:string;
  gymName?:string;
  historical?:boolean;
  close: () => void;
  onSaved: (t: string, v: string) => void;
  ownerId:string;isTest:boolean;plannedOccurrence?:PlannedOccurrence;
}) {
  const [items, setItems] = useState<Item[]>([]),
    [library, setLibrary] = useState<Exercise[]>([]),
    [families,setFamilies]=useState<MovementFamily[]>([]),
    [quickName,setQuickName]=useState(''),
    [quickFamily,setQuickFamily]=useState(''),
    [quickEquipment,setQuickEquipment]=useState('Machine'),
    [quickUnilateral,setQuickUnilateral]=useState(false),
    [savePreference,setSavePreference]=useState(false),
    [rules, setRules] = useState<ExerciseRule[]>([]),
    [logs, setLogs] = useState<LoggedExercise[]>([]),
    [strengthHistory,setStrengthHistory]=useState<StrengthSet[]>(),
    [calculatorOpen,setCalculatorOpen]=useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [add, setAdd] = useState(manual),
    [replace, setReplace] = useState<number | null>(null),
    [date, setDate] = useState(plannedOccurrence?.date??(historical?shiftDateKey(fovynDateKey('Asia/Makassar'),-1):new Date().toISOString().slice(0, 10))),
    [workoutTime,setWorkoutTime]=useState(''),[workoutZone,setWorkoutZone]=useState<string>(),[historicalType,setHistoricalType]=useState(type),[historicalVariant,setHistoricalVariant]=useState(variant),[duplicateReview,setDuplicateReview]=useState<{key:string;matches:Awaited<ReturnType<typeof reviewHistoricalWorkoutDuplicates>>}>(),
    [duration, setDuration] = useState(""),
    [bodyweight, setBodyweight] = useState(""),
    [energy, setEnergy] = useState(""),
    [sleep, setSleep] = useState(""),
    [calories, setCalories] = useState(""),
    [notes, setNotes] = useState(""),
    [sessionType,setSessionType]=useState<'normal'|'light'|'rehab'>(type==='Recovery'?'rehab':'normal'),
    [recovery,setRecovery]=useState<RecoveryProgrammeData>(),
    [recoveryStageId,setRecoveryStageId]=useState(''),
    [symptomResponse,setSymptomResponse]=useState<'better'|'no_change'|'slightly_worse'|'significantly_worse'>('no_change'),
    [painBefore,setPainBefore]=useState(''),[painAfter,setPainAfter]=useState(''),[stiffnessBefore,setStiffnessBefore]=useState(''),[stiffnessAfter,setStiffnessAfter]=useState(''),
    [delayedResponse,setDelayedResponse]=useState<'fine_later'|'mild_delayed'|'significant_delayed'>('fine_later'),[delayedPain,setDelayedPain]=useState(''),[delayedStiffness,setDelayedStiffness]=useState(''),
    [rest, setRest] = useState(0),
    [restSeconds, setRestSeconds] = useState("90"),
    [summary, setSummary] = useState<{
      sets: number;
      volume: number;
      pbs: string[];
      offline: boolean;
    }>(),[templateDraft,setTemplateDraft]=useState(''),[templateSaved,setTemplateSaved]=useState(false),[backNotice,setBackNotice]=useState(false);
  const savingLock=useRef(false),dateTouched=useRef(Boolean(plannedOccurrence)),[saving,setSaving]=useState(false),[completionActual,setCompletionActual]=useState<CompletedActivity>(),[completionRef,setCompletionRef]=useState<PlanReference>(),[completion,setCompletion]=useState<PlanCompletion>(),[planBusy,setPlanBusy]=useState(false),[separatePlan,setSeparatePlan]=useState(false);
  useEffect(()=>{if(plannedOccurrence)return;let active=true;loadWeeklyTimezone(ownerId).then(zone=>{if(active){setWorkoutZone(zone);if(!dateTouched.current)setDate(historical?shiftDateKey(fovynDateKey(zone),-1):fovynDateKey(zone))}}).catch(()=>{if(active&&historical)setError('Could not load your workout timezone. Reopen Training before saving.');});return()=>{active=false}},[ownerId,plannedOccurrence?.key,historical]);
  const linkWorkout=async(actual:CompletedActivity,reference?:PlanReference)=>{
    setCompletionActual(actual);setCompletionRef(reference);setPlanBusy(true);setCompletion(undefined);
    keepPendingWorkoutPlanLink(ownerId,isTest,{actual,reference});const result=await completePlanForActual(ownerId,isTest,actual,reference);setCompletion(result);setPlanBusy(false);if(result.kind==='none'||result.kind==='linked')clearPendingWorkoutPlanLink(ownerId,isTest,actual.id);
  };
  useEffect(()=>{
    const back=(event:Event)=>{
      if(event.defaultPrevented)return;event.preventDefault();
      if(calculatorOpen){setCalculatorOpen(false);return}
      if(add||replace!==null){setAdd(false);setReplace(null);return}
      if(summary){close();return}
      setBackNotice(true);
    };
    window.addEventListener(backRequestEvent,back);return()=>window.removeEventListener(backRequestEvent,back);
  },[add,replace,calculatorOpen,summary,close]);
  useEffect(()=>{
    // The full-screen logger should not leave a focusable navigation behind it.
    const navigation=Array.from(document.querySelectorAll<HTMLElement>('.v24-navigation,.v24-rail'));
    const previous=navigation.map(node=>node.inert);navigation.forEach(node=>node.inert=true);
    return()=>navigation.forEach((node,index)=>node.inert=previous[index]);
  },[]);
  useEffect(() => {
    try {
      const settings = JSON.parse(
        localStorage.getItem("training-settings") || "{}",
      );
      if (!historical&&settings.defaultEnergy != null)
        setEnergy(String(settings.defaultEnergy));
      if (!historical&&settings.defaultSleep != null)
        setSleep(String(settings.defaultSleep));
    } catch {
      // Invalid legacy preferences should not prevent a workout opening.
    }
    let active = true;
    // Supplementary analytics must not prevent the logger opening.
    loadStrengthSets().then(history=>{if(active)setStrengthHistory(history)}).catch(()=>{});
    loadGymContext().then(x=>setFamilies(x.families)).catch(()=>{});
    loadWorkoutWithCache({ type, variant, manual, templateId, gymId }, async () => {
      if (type === 'Recovery') {
        const value = await prepareRecoveryWorkout();
        if (active) {
          setRecovery(value);
          setRecoveryStageId(value.enrolment?.current_stage_id ?? value.stages[0].id);
        }
      }
      return loadWorkout(type, variant, manual, templateId, gymId);
    }, () => active)
      .then(({ data: d, offline }) => {
        if (!active) return;
        setLibrary(d.exercises);
        setRules(d.rules);
        setLogs(d.logs);
        setItems(d.items.map(x => ({
          ...x,
          sets: historical?blankHistoricalSets(x.target):x.target.map(s => ({ ...s })),
          sideSets: x.exercise.unilateral ? { left: historical?blankHistoricalSets(x.target):x.target.map(s => ({ ...s })), right: historical?blankHistoricalSets(x.target):x.target.map(s => ({ ...s })) } : undefined,
          rpe: '', notes: '',
        })));
        if (offline) setError('Offline copy loaded for this account. Automatic workout replay remains paused; drafts stay on this device.');
      })
      .catch(e => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!rest) return;
    const id = setInterval(() => setRest((x) => Math.max(0, x - 1)), 1000);
    return () => clearInterval(id);
  }, [rest]);
  const liveBests=useMemo(()=>!historical&&strengthHistory?liveWorkoutBests(items,strengthHistory,{date,gymId,gymName}):new Map<string,StrengthPBEvent>(),[items,strengthHistory,date,gymId,gymName,historical]);
  const update = (i: number, n: number, k: "kg" | "value", v: string) =>
    setItems(
      items.map((x, a) =>
        a !== i
          ? x
          : {
              ...x,
              sets: x.sets.map((s, b) =>
                b !== n
                  ? s
                  : {
                      ...s,
                      [k]: k === "value" ? (v === "" ? null : Number(v)) : v,
                      edited:true,
                    },
              ),
            },
      ),
    );
  const updateSide=(i:number,side:'left'|'right',n:number,k:'kg'|'value',v:string)=>setItems(items.map((item,index)=>index!==i||!item.sideSets?item:{...item,sideSets:{...item.sideSets,[side]:item.sideSets[side].map((set,setIndex)=>setIndex!==n?set:{...set,[k]:k==='value'?(v===''?null:Number(v)):v,edited:true})}}));
  const choose = (e: Exercise) => {
    const last = latestForExercise(logs, e.exerciseId);
    const rule = rules.find((r) => r.exerciseId === e.exerciseId) ?? null;
    const target = calculateTarget(e, last, rule);
    const x: Item = {
      order: (replace ?? items.length) + 1,
      slotName: replace === null ? e.group : items[replace].slotName,
      group: e.group,
      exercise: e,
      rule,
      last,
      target,
      sets: historical?blankHistoricalSets(target):target,
      sideSets:e.unilateral?{left:historical?blankHistoricalSets(target):target.map(s=>({...s})),right:historical?blankHistoricalSets(target):target.map(s=>({...s}))}:undefined,
      rpe: "",
      notes: "",
    };
    if(replace!==null&&savePreference&&gymId&&templateId&&e.profileId&&items[replace].exercise.templateSlotId){saveGymTemplatePreference({gymId,templateId,slotId:items[replace].exercise.templateSlotId!,exerciseProfileId:e.profileId}).catch(reason=>setError(reason instanceof Error?reason.message:'Unable to save gym preference'))}
    setItems(
      replace === null
        ? [...items, x]
        : items.map((q, i) => (i === replace ? x : q)),
    );
    setAdd(false);
    setReplace(null);
  };
  const addRecoveryStage=()=>{
    const selected=recovery?.exercises[recoveryStageId]??[],existing=new Set(items.map(item=>item.exercise.exerciseId));
    const additions=selected.flatMap(candidate=>{
      const storedExercise=library.find(item=>item.exerciseId===`recovery_${candidate.exercise_key}`);
      if(!storedExercise||existing.has(storedExercise.exerciseId))return[];
      const exercise={...storedExercise,defaultSets:recoveryPrescriptionSetCount(candidate.default_prescription)};
      const last=latestForExercise(logs,exercise.exerciseId),rule=rules.find(item=>item.exerciseId===exercise.exerciseId)??null;
      const target=Array.from({length:exercise.defaultSets},()=>({kg:'0',value:null}));
      return[{order:items.length+1,slotName:'Recovery',group:exercise.group,exercise,rule,last,target,sets:target,sideSets:exercise.unilateral?{left:target.map(set=>({...set})),right:target.map(set=>({...set}))}:undefined,rpe:'',notes:''} as Item];
    });
    setItems(current=>[...current,...additions].map((item,index)=>({...item,order:index+1})));
    setAdd(false);
  };
  const move = (i: number, d: number) => {
    const n = i + d;
    if (n < 0 || n >= items.length) return;
    const a = [...items];
    [a[i], a[n]] = [a[n], a[i]];
    setItems(a);
  };
  const payload = (): WorkoutSave => ({
    date,
    historicalTime:historical&&workoutZone?{time:workoutTime,timeZone:workoutZone}:undefined,
    historicalScope:historical?{ownerId,isTest}:undefined,
    type:historical?historicalType.trim()||type:type,
    variant:historical?historicalVariant.trim()||variant:variant,
    duration: Number(duration) || undefined,
    bodyweight: Number(bodyweight) || undefined,
    calories: Number(calories) || undefined,
    energy: Number(energy) || undefined,
    sleep: Number(sleep) || undefined,
    notes,
    sessionType,
    templateId,
    gymId,
    recoveryEnrolmentId:recovery?.enrolment?.id,
    recoveryStageId:recoveryStageId||undefined,
    recoveryResponse:type==='Recovery'?{symptomResponse,painBefore:painBefore===''?undefined:Number(painBefore),painAfter:painAfter===''?undefined:Number(painAfter),stiffnessBefore:stiffnessBefore===''?undefined:Number(stiffnessBefore),stiffnessAfter:stiffnessAfter===''?undefined:Number(stiffnessAfter),delayedResponse,delayedPain:delayedPain===''?undefined:Number(delayedPain),delayedStiffness:delayedStiffness===''?undefined:Number(delayedStiffness),notes}:undefined,
    items: items.map((x) => ({
      exerciseId: x.exercise.exerciseId,
      exerciseName: x.exercise.exerciseName,
      slotName: x.slotName,
      sets: x.sideSets?[]:x.sets.map(({kg,value})=>({kg,value})),
      rpe: Number(x.rpe) || undefined,
      notes: x.notes,
      originalExerciseId:x.exercise.originalExerciseId,
      substitutionSource:x.exercise.originalExerciseId&&x.exercise.originalExerciseId!==x.exercise.exerciseId?(savePreference?'gym_preference':'session'):undefined,
      sides:x.sideSets?(['left','right'] as const).flatMap(side=>x.sideSets![side].map((set,index)=>({side,setNumber:index+1,load:set.kg===''?undefined:Number(set.kg),reps:x.exercise.trackingType==='Reps'?(set.value??undefined):undefined,durationSeconds:x.exercise.trackingType==='Seconds'?(set.value??undefined):x.exercise.trackingType==='Minutes'&&set.value!=null?set.value*60:undefined,rpe:Number(x.rpe)||undefined}))):undefined,
    })),
  });
  async function finish(confirmDuplicate=false) {
    if(savingLock.current)return;
    if(plannedOccurrence&&!separatePlan&&(plannedOccurrence.date!==date||plannedOccurrence.activity.category_key!==(sessionType==='rehab'?'mobility':'gym'))){setError('This workout date/type differs from the selected plan. Choose Save separately first if that is intended.');return}
    savingLock.current=true;setSaving(true);setError('');
    const sets = items.reduce((a, x) => a + x.sets.length, 0),
      bw = Number(bodyweight) || 0,
      volume = items.reduce(
        (a, x) =>
          a +
          x.sets.reduce(
            (b, s) =>
              b +
              ((Number(s.kg) || 0) +
                (isBodyweight(x.exercise) ? bw : 0)) *
                (s.value || 0),
            0,
          ),
        0,
      );
    try {
      if(historical){
        if(!workoutZone)throw new Error('Workout timezone is unavailable. Reopen Training.');
        const draft=payload(),when=draft.historicalTime!;
        historicalWorkoutMetadata(date,when);validateHistoricalSets(draft.items);
        if(!navigator.onLine)throw new Error('Connect to the internet to check for duplicate historical workouts before saving.');
        const key=JSON.stringify(draft);
        if(!confirmDuplicate||duplicateReview?.key!==key){const matches=await reviewHistoricalWorkoutDuplicates(ownerId,isTest,date,when);if(matches.length){setDuplicateReview({key,matches});return;}}
        setDuplicateReview(undefined);
      }
      if (!navigator.onLine) throw new TypeError();
      const sessionId=await saveWorkout(payload());
      setSummary({ sets, volume, pbs:[], offline: false });
      if(!separatePlan){const categoryKey=sessionType==='rehab'?'mobility':'gym',option=quickCaptureDefaultOptions.find(o=>o.key===categoryKey);if(option)void linkWorkout({source:'training_sessions',id:sessionId,date,categoryKey,routeIdentity:quickCaptureRouteIdentity(option),amount:1,unit:option.unit},plannedOccurrence?{key:plannedOccurrence.key}:undefined)}
      // Only persisted sets are confirmed records. Analytics failure never retries a save.
      loadStrengthSets().then(history=>setSummary(current=>current?{...current,pbs:savedWorkoutBestNames(history,sessionId)}:current)).catch(()=>{});
    } catch (e) {
      if (!historical&&(!navigator.onLine || e instanceof TypeError)) {
        try {
          await queueWorkout(payload());
          setSummary({ sets, volume, pbs:[], offline: true });
        } catch (draftError) {
          setError(draftError instanceof Error ? draftError.message : 'Could not preserve this workout on the device.');
        }
      } else setError(e instanceof Error ? e.message : "Unable to save");
    }finally{savingLock.current=false;setSaving(false)}
  }
  if (loading) return <div className="workout-full">Loading workout…</div>;
  if (summary)
    return (
      <div className="workout-full">
        <section className="workout-summary">
          <p className="eyebrow">
            {summary.offline ? "DRAFT PRESERVED ON DEVICE" : "WORKOUT SAVED"}
          </p>
          {summary.offline && <p role="status">This account’s draft is stored locally. Automatic replay is paused; it has not been confirmed saved to the database.</p>}
          {!summary.offline&&<PlanCompletionFeedback busy={planBusy} completion={completion} choose={reference=>{if(completionActual&&!planBusy)void linkWorkout(completionActual,reference)}} retry={()=>{if(completionActual&&!planBusy)void linkWorkout(completionActual,completionRef)}}/>}
          <h1>
            {templateName??`${historical?historicalType.trim()||type:type} ${historical?historicalVariant.trim()||variant:variant}`} complete
          </h1>
          <div>
            <span>
              <b>{summary.sets}</b>sets
            </span>
            <span>
              <b>{Math.round(summary.volume)}</b>volume kg
            </span>
          </div>
          {summary.pbs.length > 0 && <p>New best: {summary.pbs.join(", ")}</p>}
          {manual&&!templateSaved&&<div className="save-manual-template"><input value={templateDraft} onChange={event=>setTemplateDraft(event.target.value)} placeholder="Template name"/><button className="soft-button" disabled={!templateDraft.trim()} onClick={async()=>{try{await saveTemplate({name:templateDraft,exerciseIds:items.map(item=>item.exercise.profileId).filter((id):id is string=>Boolean(id))});setTemplateSaved(true)}catch(reason){setError(reason instanceof Error?reason.message:'Unable to save Template.')}}}>Save as Template</button></div>}
          {templateSaved&&<p>Template saved.</p>}
          {error&&<p className="workout-error">{error}</p>}
          <button
            className="finish-workout"
            disabled={planBusy}
            onClick={() => {
              if(completionActual)clearPendingWorkoutPlanLink(ownerId,isTest,completionActual.id);
              onSaved(
                templateName??`${historical?historicalType.trim()||type:type} ${historical?historicalVariant.trim()||variant:variant}`,
                `${duration || "—"} min · ${items.length} exercises`,
              );
              close();
            }}
          >
            {completion?.kind==='choice'||completion?.kind==='unavailable'?'Keep unlinked & done':'Done'}
          </button>
        </section>
      </div>
    );
  return (
    <div className="workout-full">
      <header>
        <div>
          <p className="eyebrow">{historical?'PAST':manual ? "MANUAL" : "RECOMMENDED"} WORKOUT{gymName?` · ${gymName.toUpperCase()}`:''}</p>
          <h1>
            {templateName??`${type} ${variant}`}
          </h1>
        </div>
        <div className="workout-header-actions"><button type="button" aria-label="Estimated 1RM calculator" onClick={()=>setCalculatorOpen(true)}><Calculator/><span>1RM</span></button><button type="button" onClick={close} aria-label="Close workout"><X /></button></div>
      </header>
      <section className="workout-session">
        {plannedOccurrence&&!separatePlan&&<div className="v24-training-notice"><p>Completing planned {plannedOccurrence.activity.label} on {plannedOccurrence.date}.</p><button type="button" className="soft-button" onClick={()=>setSeparatePlan(true)}>Save separately</button></div>}
        <div className="workout-session-type" role="group" aria-label="Session type">{(['normal','light','rehab']as const).map(value=><button type="button" className={sessionType===value?'active':''} onClick={()=>setSessionType(value)} key={value}>{value[0].toUpperCase()+value.slice(1)}</button>)}</div>
        {[
          ["Date", date, setDate],
          ["Bodyweight", bodyweight, setBodyweight],
          ["Energy /10", energy, setEnergy],
          ["Sleep hours", sleep, setSleep],
        ].map(([l, v, s]) => (
          <label key={String(l)}>
            {String(l)}
            <input
              value={v as string}
              type={l === "Date" ? "date" : "number"}
              max={l==='Date'&&historical&&workoutZone?fovynDateKey(workoutZone):undefined}
              inputMode={l === "Date" ? undefined : "decimal"}
              step={l === "Date" ? undefined : "any"}
              onChange={(e) => {if(l==='Date')dateTouched.current=true;(s as Function)(e.target.value)}}
            />
          </label>
        ))}
        {historical&&<><label>Workout time (optional)<input type="time" value={workoutTime} onChange={event=>setWorkoutTime(event.target.value)}/></label><label>Workout type<input value={historicalType} onChange={event=>setHistoricalType(event.target.value)}/></label><label>Variant<input value={historicalVariant} onChange={event=>setHistoricalVariant(event.target.value)}/></label></>}
      </section>
      {backNotice&&<div className="v24-back-notice" role="status">Your workout is still open. Continue logging or use Close workout when you’re finished.<button type="button" onClick={()=>setBackNotice(false)}>Dismiss</button></div>}
      {type==='Recovery'&&recovery&&<section className="recovery-workout-controls"><label>Recovery programme<input value={recovery.programme.name} readOnly/></label><label>Stage<select value={recoveryStageId} onChange={event=>setRecoveryStageId(event.target.value)}>{recovery.stages.filter(stage=>stage.implemented).map(stage=><option value={stage.id} key={stage.id}>{stage.stage_number}. {stage.name}</option>)}</select></label><button type="button" className="soft-button" onClick={addRecoveryStage}>Add stage exercises</button></section>}
      {rest > 0 && (
        <button className="rest-floating" onClick={() => setRest(0)}>
          <Timer /> {Math.floor(rest / 60)}:{String(rest % 60).padStart(2, "0")}
        </button>
      )}
      {error && <p className="workout-error">{error}</p>}
      {type==='Recovery'&&<section className="recovery-response"><h2>Symptom response</h2><div className="workout-session-type">{(['better','no_change','slightly_worse','significantly_worse'] as const).map(value=><button type="button" className={symptomResponse===value?'active':''} onClick={()=>setSymptomResponse(value)} key={value}>{formatDisplayLabel(value)}</button>)}</div><div className="recovery-response-grid">{[['Pain before',painBefore,setPainBefore],['Pain after',painAfter,setPainAfter],['Stiffness before',stiffnessBefore,setStiffnessBefore],['Stiffness after',stiffnessAfter,setStiffnessAfter]].map(([label,value,setter])=><label key={label as string}>{label as string}<input type="number" min="0" max="10" step="1" value={value as string} onChange={event=>(setter as (value:string)=>void)(event.target.value)}/></label>)}</div><h3>Later response</h3><div className="workout-session-type">{(['fine_later','mild_delayed','significant_delayed'] as const).map(value=><button type="button" className={delayedResponse===value?'active':''} onClick={()=>setDelayedResponse(value)} key={value}>{formatDisplayLabel(value)}</button>)}</div>{delayedResponse!=='fine_later'&&<div className="recovery-response-grid"><label>Delayed pain<input type="number" min="0" max="10" step="1" value={delayedPain} onChange={event=>setDelayedPain(event.target.value)}/></label><label>Delayed stiffness<input type="number" min="0" max="10" step="1" value={delayedStiffness} onChange={event=>setDelayedStiffness(event.target.value)}/></label></div>}</section>}
      <section className="live-exercises">
        {items.map((x, i) => (
          <article key={x.exercise.exerciseId + i}>
            <header>
              <span>{i + 1}</span>
              <div>
                <p>{x.slotName}</p>
                <h2>{x.exercise.exerciseName}</h2>
                <small>
                  {formatDisplayLabel(x.exercise.group)} · {formatDisplayLabel(x.exercise.resistanceType??x.exercise.equipment??'other')}
                  {x.exercise.weightConvention
                    ? ` · ${formatDisplayLabel(x.exercise.weightConvention)}`
                    : ""}
                </small>
              </div>
              {!historical&&<b className="recommendation">{recommendationLabel(x)}</b>}
              <TrainingExerciseActions first={i===0} last={i===items.length-1} onMove={direction=>move(i,direction)} onReplace={()=>setReplace(i)} onRemove={()=>setItems(items.filter((_,n)=>n!==i))}/>
            </header>
            {!historical&&x.last&&<TrainingPreviousPerformance last={x.last}/>}
            <div className="set-labels" aria-hidden="true">
              <span>Set</span>
              <span>Load</span>
              <span>{x.exercise.trackingType}</span>
            </div>
            {x.sideSets?<div className="recovery-side-sets">{(['left','right'] as const).map(side=><section key={side}><h3>{formatDisplayLabel(side)}</h3>{x.sideSets![side].map((set,index)=><TrainingSetRow exercise={x.exercise} set={set} index={index} key={index} pb={liveBests.get(liveSetKey(i,index,side))} onChange={(key,value)=>updateSide(i,side,index,key,value)}/>)}</section>)}</div>:x.sets.map((set,index)=><TrainingSetRow exercise={x.exercise} set={set} index={index} key={index} pb={liveBests.get(liveSetKey(i,index))} onChange={(key,value)=>update(i,index,key,value)}/>)}
            <div className="set-actions">
              <button
                disabled={x.sets.length <= 1}
                onClick={() =>
                  setItems(
                    items.map((a, n) =>
                      n === i ? { ...a, sets: a.sets.slice(0, -1),sideSets:a.sideSets?{left:a.sideSets.left.slice(0,-1),right:a.sideSets.right.slice(0,-1)}:undefined } : a,
                    ),
                  )
                }
              >
                − Set
              </button>
              <button
                disabled={x.sets.length >= (historical?20:4)}
                onClick={() =>
                  setItems(
                    items.map((a, n) =>
                      n === i
                        ? {
                            ...a,
                            sets: [
                              ...a.sets,
                              { kg: historical?'':a.sets.at(-1)?.kg || "", value: null },
                            ],
                            sideSets:a.sideSets?{left:[...a.sideSets.left,{kg:a.sideSets.left.at(-1)?.kg||'',value:null}],right:[...a.sideSets.right,{kg:a.sideSets.right.at(-1)?.kg||'',value:null}]}:undefined,
                          }
                        : a,
                    ),
                  )
                }
              >
                + Set
              </button>
              {!historical&&<TrainingRestControl seconds={restSeconds} setSeconds={setRestSeconds} start={()=>setRest(Math.max(1,Number(restSeconds)||90))}/>}
            </div>
            <details>
              <summary>RPE & notes</summary>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                max="10"
                value={x.rpe}
                aria-label={`${x.exercise.exerciseName} RPE`}
                onChange={(e) =>
                  setItems(
                    items.map((a, n) =>
                      n === i ? { ...a, rpe: e.target.value } : a,
                    ),
                  )
                }
              />
              <input
                value={x.notes}
                aria-label={`${x.exercise.exerciseName} notes`}
                onChange={(e) =>
                  setItems(
                    items.map((a, n) =>
                      n === i ? { ...a, notes: e.target.value } : a,
                    ),
                  )
                }
              />
            </details>
          </article>
        ))}
      </section>
      <button className="add-from-library" onClick={() => setAdd(true)}>
        <Plus /> Add exercise
      </button>
      <section className="finish-meta">
        <input
          type="number"
          inputMode="numeric"
          step="1"
          min="0"
          value={duration}
          onChange={(e) => setDuration(e.target.value)}
          placeholder="Duration min"
        />
        <input
          type="number"
          inputMode="decimal"
          step="any"
          min="0"
          value={calories}
          onChange={(e) => setCalories(e.target.value)}
          placeholder="Watch calories"
        />
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Session notes"
        />
      </section>
      <button
        className="finish-workout"
        disabled={!items.length||saving}
        onClick={()=>void finish()}
      >
        <Check /> {saving?'Saving…':historical?'Save completed workout':'Finish & save'}
      </button>
      {duplicateReview&&<DialogLayer title="Review possible duplicates" close={()=>setDuplicateReview(undefined)} busy={saving}><section className="training-history-sheet"><h2>Possible existing workouts</h2><p>Review these saved sessions before adding another. Nothing will be merged or deleted.</p>{duplicateReview.matches.map(row=><p key={row.id}>{row.label}{row.time&&workoutZone?` · ${new Date(row.time).toLocaleTimeString('en-GB',{timeZone:workoutZone,hour:'2-digit',minute:'2-digit'})}`:''}{row.duration!=null?` · ${row.duration} min`:''}</p>)}<div className="training-history-actions"><button type="button" disabled={saving} onClick={()=>setDuplicateReview(undefined)}>Go back</button><button className="save-record" disabled={saving} onClick={()=>void finish(true)}>Save separately</button></div></section></DialogLayer>}
      {(add || replace !== null) && (
        <DialogLayer title="Exercise library" className="library-modal" close={()=>{setAdd(false);setReplace(null)}}>
          <section>
            <header>
              <h2>Exercise library</h2>
              <button
                aria-label="Close exercise picker"
                onClick={() => {
                  setAdd(false);
                  setReplace(null);
                }}
              >
                <X />
              </button>
            </header>
            {replace!==null&&<label className="save-gym-preference"><input type="checkbox" checked={savePreference} onChange={e=>setSavePreference(e.target.checked)}/> Always use this variation at {gymName??'this gym'}</label>}
            <UnifiedExercisePicker gymId={gymId} requiredFamilyId={replace===null?undefined:items[replace]?.exercise.movementFamilyId??undefined} onClose={()=>{setAdd(false);setReplace(null)}} renderPersonal={query=>{const terms=normalizeExerciseReference(query).split(' ').filter(Boolean);const results=library.filter(e=>terms.every(term=>normalizeExerciseReference([e.exerciseName,e.variationLabel,e.familyName,e.equipment,...(e.aliases??[])].join(' ')).includes(term))).filter(e=>replace===null||!items[replace]?.exercise.movementFamilyId||e.movementFamilyId===items[replace].exercise.movementFamilyId).sort((a,b)=>rankExercise(b,{gymId,familyId:replace===null?undefined:items[replace]?.exercise.movementFamilyId??undefined,query})-rankExercise(a,{gymId,familyId:replace===null?undefined:items[replace]?.exercise.movementFamilyId??undefined,query}));return <div className="existing-variations"><h4>Personal exercises</h4>{results.slice(0,query?30:12).map(e=><button type="button" key={e.exerciseId} onClick={()=>choose(e)}><span><b>{e.exerciseName}</b><small>{e.gymAvailable?'Available here · ':''}{e.familyName??formatDisplayLabel(e.group)} · {formatDisplayLabel(e.resistanceType??e.equipment??'other')}</small></span></button>)}{!results.length&&<p className="movement-helper">No matching personal exercises.</p>}{results.length>(query?30:12)&&<p className="movement-helper">Refine your search to see more personal exercises.</p>}</div>}} onDone={async row=>{try{const fresh=await loadWorkout(type,variant,true,undefined,gymId);setLibrary(fresh.exercises);const made=fresh.exercises.find(x=>x.profileId===row.id);if(!made)throw new Error('Exercise saved, but could not be loaded into this workout. Try reopening Add Exercise.');choose(made)}catch(reason){setError(reason instanceof Error?reason.message:'Unable to add exercise')}}}/>
          </section>
        </DialogLayer>
      )}
      {calculatorOpen&&<RouteBoundary routeKey="e1rm" close={()=>setCalculatorOpen(false)}><E1RMCalculator onClose={()=>setCalculatorOpen(false)}/></RouteBoundary>}
    </div>
  );
}
