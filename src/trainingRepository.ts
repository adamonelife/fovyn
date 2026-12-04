// Supabase's generated runtime checks are performed after every query via fail().
// @ts-nocheck
import { supabase } from "./supabase";
import {notifyActivityChange} from './activityInvalidation';
import {historicalWorkoutMetadata,historicalWorkoutInstant,validateHistoricalSets,type HistoricalWorkoutTime} from './historicalWorkout';
import {fovynDateRange} from './fovynDate';
import {
  buildWorkout,
  latestForExercise,
  type Exercise,
  type ExerciseRule,
  type LoggedExercise,
  type SetPerformance,
  type TemplateSlot,
} from "./trainingEngine";

const fail = (label: string, error: { message: string } | null) => {
  if (error) throw new Error(`${label}: ${error.message}`);
};
export async function requireOwner() {
  if (!supabase) throw new Error("Supabase is not configured");
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error("Sign in to load Training");
  return data.user.id;
}
export type WorkoutTemplate={id:string;name:string;description:string|null;type:string;variant:string;archived:boolean;exerciseCount:number};
export type WorkoutTemplateDetail=WorkoutTemplate&{exercises:Array<{id:string;exerciseId:string;name:string;muscleGroup:string;position:number;required:boolean}>};
export async function listTemplates(includeArchived=false):Promise<WorkoutTemplate[]> {
  const owner = await requireOwner();
  let query = supabase!
    .from("training_templates")
    .select("id,name,description,workout_type,variant,archived_at")
    .eq("owner_id", owner)
    .order("name");
  if(!includeArchived)query=query.is('archived_at',null).eq('active',true);
  const { data, error } = await query;
  fail("Templates", error);
  const ids=(data??[]).map(row=>row.id);
  const slots=ids.length?await supabase!.from('training_template_slots').select('template_id').in('template_id',ids):{data:[],error:null};
  fail('Template exercises',slots.error);
  return (data ?? []).map((x) => ({
    id:x.id as string,
    name:(x.name||`${x.workout_type} ${x.variant}`).trim() as string,
    description:x.description as string|null,
    type: x.workout_type as string,
    variant: x.variant as string,
    archived:Boolean(x.archived_at),
    exerciseCount:(slots.data??[]).filter(slot=>slot.template_id===x.id).length,
  }));
}
export async function loadTemplate(id:string):Promise<WorkoutTemplateDetail>{
  const owner=await requireOwner();
  const template=await supabase!.from('training_templates').select('id,name,description,workout_type,variant,archived_at').eq('id',id).eq('owner_id',owner).single();fail('Training template',template.error);
  const slots=await supabase!.from('training_template_slots').select('id,position,default_exercise_id,required,training_exercises!training_template_slots_default_exercise_id_fkey(name,muscle_group)').eq('template_id',id).order('position');fail('Template exercises',slots.error);
  const row=template.data;
  return{id:row.id,name:row.name||`${row.workout_type} ${row.variant}`.trim(),description:row.description,type:row.workout_type,variant:row.variant,archived:Boolean(row.archived_at),exerciseCount:(slots.data??[]).length,exercises:(slots.data??[]).map(slot=>{const exercise=Array.isArray(slot.training_exercises)?slot.training_exercises[0]:slot.training_exercises;return{id:slot.id,exerciseId:slot.default_exercise_id,name:exercise?.name??'Exercise',muscleGroup:exercise?.muscle_group??'other',position:slot.position,required:slot.required}})};
}
export async function saveTemplate(input:{id?:string;name:string;description?:string;exerciseIds:string[]}){
  if(!input.name.trim())throw new Error('Template name is required.');
  if(!input.exerciseIds.length)throw new Error('Add at least one exercise.');
  const result=await supabase!.rpc('save_training_template',{p_template_id:input.id??null,p_name:input.name.trim(),p_description:input.description?.trim()??'',p_slots:input.exerciseIds.map(exercise_id=>({exercise_id,required:true}))});if(result.error?.code==='23505')throw new Error('A Template with that name already exists.');fail(input.id?'Update Training template':'Create Training template',result.error);return result.data as string;
}
export async function setTemplateArchived(id:string,archived:boolean){const owner=await requireOwner(),result=await supabase!.from('training_templates').update({active:!archived,archived_at:archived?new Date().toISOString():null,updated_at:new Date().toISOString()}).eq('id',id).eq('owner_id',owner).select('id').single();fail(archived?'Archive Training template':'Awaken Training template',result.error)}
export async function duplicateTemplate(id:string){const source=await loadTemplate(id);let name=`${source.name} Copy`,suffix=2;const existing=await listTemplates(true);while(existing.some(item=>item.name.toLowerCase()===name.toLowerCase()))name=`${source.name} Copy ${suffix++}`;return saveTemplate({name,description:source.description??'',exerciseIds:source.exercises.map(item=>item.exerciseId)})}
/** Never silently truncate progression history at PostgREST's row limit. */
async function pagedTrainingRows(label,read){const rows=[];for(let offset=0;;offset+=400){const result=await read(offset,offset+399);fail(label,result.error);const page=result.data??[];rows.push(...page);if(page.length<400)return rows;}}
function trainingBatches(rows){return Array.from({length:Math.ceil(rows.length/100)},(_,i)=>rows.slice(i*100,i*100+100));}
/** The logger only uses latestForExercise for suggestions and substitutions.
 * Discover the same latest history row before reading its sets. PB and full
 * history remain independent and retain every workout and set. */
export function latestWorkoutRows(sessions,sessionExercises,idToKey):(LoggedExercise&{rowId:string})[]{
 const dates=new Map(sessions.map(x=>[x.id,x])),grouped=new Map();
 for(const row of sessionExercises){const session=dates.get(row.session_id),exerciseId=idToKey.get(row.exercise_id);if(!session||!exerciseId)continue;const log={rowId:row.id,sessionId:String(session.legacy_session_id??session.id??''),date:session.performed_on??'',historicalInstant:historicalWorkoutInstant(session.performed_on,session.source_payload),exerciseId,sets:[]};const list=grouped.get(exerciseId)??[];list.push(log);grouped.set(exerciseId,list);}
 return [...grouped].map(([key,rows])=>latestForExercise(rows,key)).filter(Boolean);
}
export async function loadWorkout(
  type: string,
  variant: string,
  manual = false,
  templateId?:string,
  gymId?:string,
) {
  const owner = await requireOwner();
  const [ex, ru, se, familyRows, availability] = await Promise.all([
    supabase!
      .from("training_exercises")
      .select("*")
      .eq("owner_id", owner)
      .eq("active", true),
    supabase!
      .from("training_rules")
      .select("*")
      .eq("owner_id", owner)
      .eq("active", true),
    pagedTrainingRows('Sessions',(from,to)=>supabase!
      .from("training_sessions")
      .select("id,legacy_session_id,performed_on,source_payload")
      .eq("owner_id", owner).order('id').range(from,to)),
    supabase!.from('training_movement_families').select('id,name').eq('owner_id',owner),
    gymId?supabase!.from('training_gym_exercises').select('exercise_id,is_available,is_preferred').eq('owner_id',owner).eq('gym_id',gymId):Promise.resolve({data:[],error:null}),
  ]);
  fail("Exercises", ex.error);
  fail("Rules", ru.error);
  fail('Movement families',familyRows.error);
  fail('Gym exercise availability',availability.error);
  const familyNames=new Map((familyRows.data??[]).map(row=>[row.id,row.name]));
  const gymByExercise=new Map((availability.data??[]).map(row=>[row.exercise_id,row]));
  const exercises: Exercise[] = (ex.data ?? []).map((r) => ({
    profileId:r.id,
    exerciseId: r.exercise_key,
    exerciseName: r.name,
    group: r.muscle_group,
    equipment: r.equipment ?? "",
    defaultSets: r.default_sets,
    minReps: r.min_target === null ? null : Number(r.min_target),
    maxReps: r.max_target === null ? null : Number(r.max_target),
    incrementKg: Number(r.increment_kg),
    progressionType: r.progression_type,
    active: r.active,
    trackingType: r.measurement_type,
    minimumWeight:r.minimum_weight==null?null:Number(r.minimum_weight),
    maximumWeight:r.maximum_weight==null?null:Number(r.maximum_weight),
    availableWeights:(r.available_weights??[]).map(Number),
    weightConvention:r.weight_convention,
    resistanceType:r.resistance_type,
    unilateral:Boolean(r.unilateral ?? r.source_payload?.unilateral),
    movementFamilyId:r.movement_family_id,
    familyName:familyNames.get(r.movement_family_id),
    gymAvailable:gymByExercise.get(r.id)?.is_available===true,
    gymPreferred:gymByExercise.get(r.id)?.is_preferred===true,
    variationLabel:r.variation_label??r.name,
    aliases:r.aliases??[],
  }));
  const idToKey = new Map((ex.data ?? []).map((r) => [r.id, r.exercise_key]));
  const rules: ExerciseRule[] = (ru.data ?? []).map((r) => ({
    ruleId: r.rule_key,
    exerciseId: idToKey.get(r.exercise_id) ?? "",
    ruleType: r.rule_type,
    condition: r.condition_text ?? "",
    action: r.action_text ?? "",
    active: r.active,
  }));
  const sessionIds = se.map((x) => x.id);
  let logs: LoggedExercise[] = [];
  if (sessionIds.length) {
    // Batches cap URL length independently of history volume. Keep every
    // session in the candidate scan, so old but still-relevant lifts work.
    const entries=[];
    for(const batch of trainingBatches(sessionIds))entries.push(...await pagedTrainingRows('History',(from,to)=>supabase!.from('training_session_exercises').select('id,session_id,exercise_id').in('session_id',batch).order('id').range(from,to)));
    const latest=latestWorkoutRows(se,entries,idToKey),sets=[];
    for(const batch of trainingBatches(latest.map(row=>row.rowId)))sets.push(...await pagedTrainingRows('Sets',(from,to)=>supabase!.from('training_sets').select('id,session_exercise_id,set_number,load_kg,load_label,target_value').in('session_exercise_id',batch).order('set_number').order('id').range(from,to)));
    const setMap=new Map();
    for(const set of sets){const list=setMap.get(set.session_exercise_id)??[];list.push({kg:set.load_label==='BW'?'0':set.load_kg===null?'':String(set.load_kg),value:set.target_value===null?null:Number(set.target_value)});setMap.set(set.session_exercise_id,list);}
    logs=latest.map(({rowId,...log})=>({...log,sets:setMap.get(rowId)??[]}));
  }
  if (manual) return { exercises, items: [], rules, logs };
  let templateQuery = supabase!
    .from("training_templates")
    .select("id")
    .eq("owner_id", owner)
    .is('archived_at',null);
  templateQuery=templateId?templateQuery.eq('id',templateId):templateQuery.eq("workout_type", type).eq("variant", variant);
  const template=await templateQuery.single();
  fail("Template", template.error);
  const slots = await supabase!
    .from("training_template_slots")
    .select("*")
    .eq("template_id", template.data.id)
    .order("position");
  fail("Template exercises", slots.error);
  const preferences=gymId?await supabase!.from('training_gym_template_preferences').select('template_slot_id,exercise_id').eq('owner_id',owner).eq('gym_id',gymId).eq('template_id',template.data.id):{data:[],error:null};
  fail('Gym workout preferences',preferences.error);
  const preferredBySlot=new Map((preferences.data??[]).map((x:any)=>[x.template_slot_id,x.exercise_id]));
  const mapped: TemplateSlot[] = (slots.data ?? []).map((r:any) => {
    const selected=preferredBySlot.get(r.id)??r.default_exercise_id;
    const exercise=exercises.find((x:any)=>x.profileId===selected);
    if(exercise){exercise.templateSlotId=r.id;exercise.originalExerciseId=idToKey.get(r.default_exercise_id)??''}
    return {workoutType:type,variant,order:r.position,slotName:r.slot_name,group:r.muscle_group,defaultExerciseId:idToKey.get(selected)??idToKey.get(r.default_exercise_id)??'',required:r.required};
  });
  return {exercises,rules,logs,items:buildWorkout(type,variant,mapped,exercises,logs,rules)};
}

export type WorkoutSave = {
  date: string;
  historicalTime?:HistoricalWorkoutTime;
  historicalScope?:{ownerId:string;isTest:boolean};
  type: string;
  variant: string;
  duration?: number;
  bodyweight?: number;
  calories?: number;
  energy?: number;
  sleep?: number;
  notes?: string;
  sessionType?:'normal'|'light'|'rehab';
  recoveryEnrolmentId?:string;
  recoveryStageId?:string;
  recoveryResponse?:{symptomResponse?:'better'|'no_change'|'slightly_worse'|'significantly_worse';painBefore?:number;painAfter?:number;stiffnessBefore?:number;stiffnessAfter?:number;delayedResponse?:'fine_later'|'mild_delayed'|'significant_delayed';delayedPain?:number;delayedStiffness?:number;notes?:string};
  templateId?:string;
  gymId?:string;
  items: Array<{
    exerciseId: string;
    exerciseName: string;
    slotName: string;
    sets: SetPerformance[];
    rpe?: number;
    notes?: string;
    originalExerciseId?:string;
    substitutionSource?:'session'|'gym_preference';
    sides?:Array<{side:'left'|'right';setNumber:number;load?:number;reps?:number;durationSeconds?:number;rpe?:number}>;
  }>;
};
export function missingWorkoutExerciseKeys(payload:WorkoutSave,available:string[]){const known=new Set(available);return[...new Set(payload.items.map(item=>item.exerciseId).filter(key=>!known.has(key)))]}
export async function reviewHistoricalWorkoutDuplicates(ownerId:string,isTest:boolean,date:string,when:HistoricalWorkoutTime){
  historicalWorkoutMetadata(date,when);
  if(await requireOwner()!==ownerId||((typeof sessionStorage!=='undefined'&&sessionStorage.getItem('fovyn-data-context')==='test')!==isTest))throw new Error('Your account or data mode changed. Reopen Training.');
  const range=fovynDateRange(date,when.timeZone);
  const [training,health]=await Promise.all([
    supabase!.from('training_sessions').select('id,workout_type,variant,duration_min,source_payload').eq('owner_id',ownerId).eq('is_test',isTest).eq('performed_on',date).order('id'),
    supabase!.from('health_exercise_sessions').select('id,exercise_type,exercise_label,title,started_at,duration_minutes,possible_training_overlap').eq('owner_id',ownerId).eq('is_test',isTest).is('deleted_at',null).lt('started_at',range.end.toISOString()).gt('ended_at',range.start.toISOString()).order('started_at')
  ]);
  fail('Review saved Training workouts',training.error);fail('Review Health Connect workouts',health.error);
  return [...(training.data??[]).map(row=>({id:row.id,label:`${[row.workout_type,row.variant].filter(Boolean).join(' ')||'Workout'} · Training`,time:historicalWorkoutInstant(date,row.source_payload),duration:row.duration_min})),...(health.data??[]).filter(row=>row.possible_training_overlap||row.exercise_type===70||/strength|weightlift|gym|resistance/i.test(`${row.exercise_label} ${row.title??''}`)).map(row=>({id:row.id,label:`${row.title||row.exercise_label||'Exercise'} · Health Connect`,time:row.started_at,duration:row.duration_minutes}))];
}
export async function saveWorkout(payload: WorkoutSave) {
  const historical=payload.historicalTime?historicalWorkoutMetadata(payload.date,payload.historicalTime):undefined;
  if(historical)validateHistoricalSets(payload.items);
  const owner = await requireOwner();
  if(historical&&(!payload.historicalScope||payload.historicalScope.ownerId!==owner||payload.historicalScope.isTest!==(typeof sessionStorage!=='undefined'&&sessionStorage.getItem('fovyn-data-context')==='test')))throw new Error('Your account or data mode changed. Reopen Training.');
  const ids = await supabase!
    .from("training_exercises")
    .select("id,exercise_key")
    .eq("owner_id", owner)
    .in(
      "exercise_key",
      payload.items.map((x) => x.exerciseId),
    );
  fail("Exercise lookup", ids.error);
  const missing=missingWorkoutExerciseKeys(payload,(ids.data??[]).map(x=>x.exercise_key));
  if(missing.length)throw new Error(`Workout not saved: ${missing.length} exercise${missing.length===1?' is':'s are'} no longer available.`);
  if(historical&&(await requireOwner()!==owner||payload.historicalScope.isTest!==(typeof sessionStorage!=='undefined'&&sessionStorage.getItem('fovyn-data-context')==='test')))throw new Error('Your account or data mode changed. Reopen Training.');
  const byKey = new Map((ids.data ?? []).map((x) => [x.exercise_key, x.id]));
  const session = await supabase!
    .from("training_sessions")
    .insert({
      owner_id: owner,
      ...(historical?{is_test:payload.historicalScope.isTest}:{}),
      performed_on: payload.date,
      workout_type: payload.type,
      variant: payload.variant,
      bodyweight_kg: payload.bodyweight ?? null,
      duration_min: payload.duration ?? null,
      watch_calories: payload.calories ?? null,
      energy: payload.energy ?? null,
      sleep_hours: payload.sleep ?? null,
      notes: payload.notes ?? "",
      session_type:payload.sessionType??'normal',
      template_id:payload.templateId??null,
      gym_id:payload.gymId??null,
      recovery_enrolment_id:payload.recoveryEnrolmentId??null,
      recovery_stage_id:payload.recoveryStageId??null,
      source_payload: { source: "unified_forbair_v1", ...(historical??{}) },
    })
    .select("id")
    .single();
  fail("Save session", session.error);
  try{
    if(payload.recoveryResponse){
      const response=await supabase!.from('recovery_session_responses').insert({session_id:session.data.id,owner_id:owner,symptom_response:payload.recoveryResponse.symptomResponse??null,pain_before:payload.recoveryResponse.painBefore??null,pain_after:payload.recoveryResponse.painAfter??null,stiffness_before:payload.recoveryResponse.stiffnessBefore??null,stiffness_after:payload.recoveryResponse.stiffnessAfter??null,delayed_response:payload.recoveryResponse.delayedResponse??null,delayed_pain:payload.recoveryResponse.delayedPain??null,delayed_stiffness:payload.recoveryResponse.delayedStiffness??null,notes:payload.recoveryResponse.notes??''});
      fail('Save Recovery response',response.error);
    }
    for (let i = 0; i < payload.items.length; i++) {
      const item = payload.items[i];
      const row = await supabase!
        .from("training_session_exercises")
        .insert({
          session_id: session.data.id,
          exercise_id: byKey.get(item.exerciseId),
          position: i + 1,
          slot_name: item.slotName,
          exercise_name_snapshot: item.exerciseName,
          original_exercise_id:item.originalExerciseId?byKey.get(item.originalExerciseId)??null:null,
          substitution_source:item.substitutionSource??null,
          rpe: item.rpe ?? null,
          notes: item.notes ?? "",
          source_payload: { source: "unified_forbair_v1" },
        })
        .select("id")
        .single();
      fail(`Save ${item.exerciseName}`, row.error);
      const recordedSides=item.sides?.filter(isRecordedRecoverySide)??[];
      if(recordedSides.length){const sides=await supabase!.from('recovery_side_performance').insert(recordedSides.map(side=>({owner_id:owner,session_exercise_id:row.data.id,side:side.side,set_number:side.setNumber,load_kg:side.load??null,reps:side.reps??null,duration_seconds:side.durationSeconds??null,rpe:side.rpe??null})));fail(`Save ${item.exerciseName} sides`,sides.error)}
      const sets = item.sets.map((s, n) => ({
        session_exercise_id: row.data.id,
        set_number: n + 1,
        ...(historical?{completed:true}:{}),
        load_kg: historical&&s.kg.trim()===''?null:Number.isFinite(Number(s.kg)) ? Number(s.kg) : null,
        load_label: s.kg.toUpperCase() === "BW" ? "BW" : null,
        target_value: s.value,
      }));
      if (sets.length)
        fail(
          "Save sets",
          (await supabase!.from("training_sets").insert(sets)).error,
        );
    }
  }catch(reason){
    const cleanup=await supabase!.from("training_sessions").delete().eq("id",session.data.id).eq("owner_id",owner);
    if(cleanup.error)throw new Error('Workout save was interrupted and needs attention before retrying.');
    throw reason;
  }
  notifyActivityChange('training_sessions');
  return session.data.id;
}

export function isRecordedRecoverySide(side:{load?:number;reps?:number;durationSeconds?:number;rpe?:number}){
  return side.reps!=null||side.durationSeconds!=null||side.rpe!=null||(side.load!=null&&side.load!==0);
}

export type TrainingSessionType='normal'|'light'|'rehab';
export type TrainingSessionExercise={id:string;exerciseId:string;name:string;slot:string;position:number;rpe:number|null;notes:string|null;sets:Array<{set_number:number;load_kg:number|null;load_label:string|null;target_value:number|null}>};
export type TrainingSessionDetail={id:string;performed_on:string;historicalTime?:string;historicalTimezone?:string;workout_type:string;variant:string;session_type:TrainingSessionType;bodyweight_kg:number|null;duration_min:number|null;watch_calories:number|null;energy:number|null;sleep_hours:number|null;notes:string|null;corrected:boolean;quickCaptureCompletion?:boolean;exercises:TrainingSessionExercise[]};
export type TrainingSessionCorrection=Pick<TrainingSessionDetail,'performed_on'|'workout_type'|'variant'|'session_type'|'bodyweight_kg'|'duration_min'|'watch_calories'|'energy'|'sleep_hours'|'notes'>;
export function validateTrainingSessionCorrection(input:TrainingSessionCorrection){
  if(!input.performed_on)throw new Error('Choose the workout date.');
  if(!input.workout_type.trim())throw new Error('Workout type is required.');
  if(!input.variant.trim())throw new Error('Variant is required.');
  if(!['normal','light','rehab'].includes(input.session_type))throw new Error('Choose a valid session type.');
  for(const[label,value]of[['Bodyweight',input.bodyweight_kg],['Duration',input.duration_min],['Calories',input.watch_calories],['Energy',input.energy],['Sleep',input.sleep_hours]]as const)if(value!==null&&(!Number.isFinite(value)||value<0))throw new Error(`${label} cannot be negative.`);
}
export function validateTrainingSessionExercises(exercises:TrainingSessionExercise[]){
  if(!exercises.length)throw new Error('A Training session needs at least one exercise.');
  for(const exercise of exercises)for(const set of exercise.sets){if(set.load_kg!==null&&(!Number.isFinite(set.load_kg)||set.load_kg<0))throw new Error(`${exercise.name} has an invalid load.`);if(set.target_value!==null&&(!Number.isFinite(set.target_value)||set.target_value<0))throw new Error(`${exercise.name} has an invalid set value.`)}
}
export async function loadTrainingSession(id:string):Promise<TrainingSessionDetail>{
  const owner=await requireOwner();
  const session=await supabase!.from('training_sessions').select('id,performed_on,workout_type,variant,session_type,bodyweight_kg,duration_min,watch_calories,energy,sleep_hours,notes,source_payload').eq('id',id).eq('owner_id',owner).single();fail('Training session',session.error);
  const exercises=await supabase!.from('training_session_exercises').select('id,exercise_id,position,slot_name,exercise_name_snapshot,rpe,notes').eq('session_id',id).order('position');fail('Session exercises',exercises.error);
  const sets=exercises.data?.length?await supabase!.from('training_sets').select('session_exercise_id,set_number,load_kg,load_label,target_value').in('session_exercise_id',exercises.data.map(row=>row.id)).order('set_number'):{data:[],error:null};fail('Session sets',sets.error);
  const row=session.data,source=row.source_payload as Record<string,unknown>|null;
  return{id:row.id,performed_on:row.performed_on,historicalTime:historicalWorkoutInstant(row.performed_on,source)?source?.historical_time:undefined,historicalTimezone:typeof source?.historical_timezone==='string'?source.historical_timezone:undefined,workout_type:row.workout_type,variant:row.variant,session_type:row.session_type as TrainingSessionType,bodyweight_kg:row.bodyweight_kg==null?null:Number(row.bodyweight_kg),duration_min:row.duration_min==null?null:Number(row.duration_min),watch_calories:row.watch_calories==null?null:Number(row.watch_calories),energy:row.energy==null?null:Number(row.energy),sleep_hours:row.sleep_hours==null?null:Number(row.sleep_hours),notes:row.notes,corrected:Boolean(source?.corrected_at),quickCaptureCompletion:source?.source==='quick_capture_v25'&&row.session_type==='rehab'&&!exercises.data?.length,exercises:(exercises.data??[]).map(item=>({id:item.id,exerciseId:item.exercise_id,name:item.exercise_name_snapshot,slot:item.slot_name,position:item.position,rpe:item.rpe==null?null:Number(item.rpe),notes:item.notes,sets:(sets.data??[]).filter(set=>set.session_exercise_id===item.id).map(set=>({set_number:set.set_number,load_kg:set.load_kg==null?null:Number(set.load_kg),load_label:set.load_label,target_value:set.target_value==null?null:Number(set.target_value)}))}))};
}
export async function correctHistoricalWorkoutTime(id:string,date:string,time:string,newDate=date){
  const owner=await requireOwner(),isTest=typeof sessionStorage!=='undefined'&&sessionStorage.getItem('fovyn-data-context')==='test';
  const [row,profile]=await Promise.all([supabase!.from('training_sessions').select('source_payload,performed_on').eq('owner_id',owner).eq('is_test',isTest).eq('id',id).single(),supabase!.from('profiles').select('timezone').eq('id',owner).maybeSingle()]);fail('Confirm workout',row.error);fail('Load workout timezone',profile.error);
  if(row.data.performed_on!==date||typeof sessionStorage!=='undefined'&&(sessionStorage.getItem('fovyn-data-context')==='test')!==isTest)throw new Error('Workout or data mode changed. Reopen the record.');
  const meta=historicalWorkoutMetadata(newDate,{time,timeZone:row.data.source_payload?.historical_timezone??profile.data?.timezone??'Asia/Makassar'});
  let update=supabase!.from('training_sessions').update({performed_on:newDate,source_payload:{...row.data.source_payload,...meta,corrected_at:new Date().toISOString()}}).eq('id',id).eq('owner_id',owner).eq('is_test',isTest).eq('performed_on',date);
  update=row.data.source_payload==null?update.is('source_payload',null):update.eq('source_payload',JSON.stringify(row.data.source_payload));
  const result=await update.select('id').maybeSingle();fail('Correct workout time',result.error);if(!result.data)throw new Error('Workout changed; reopen the record.');notifyActivityChange('training_sessions');
}
export async function correctTrainingSession(id:string,input:TrainingSessionCorrection,exercises:TrainingSessionExercise[]){
  validateTrainingSessionCorrection(input);
  // A Quick Capture rehab completion intentionally has no invented sets. Its
  // correction can update the substantive summary only, without weakening
  // the existing detailed workout RPC's minimum-exercise requirement.
  if(!exercises.length){
    const owner=await requireOwner();
    const isTest=typeof sessionStorage!=='undefined'&&sessionStorage.getItem('fovyn-data-context')==='test';
    const [row,children]=await Promise.all([supabase!.from('training_sessions').select('id,session_type,source_payload').eq('id',id).eq('owner_id',owner).eq('is_test',isTest).maybeSingle(),supabase!.from('training_session_exercises').select('id').eq('session_id',id).limit(1)]);
    fail('Confirm mobility session',row.error);fail('Confirm mobility session exercises',children.error);
    if(!row.data||row.data.source_payload?.source!=='quick_capture_v25'||row.data.session_type!=='rehab'||input.session_type!=='rehab'||children.data?.length)throw new Error('A Training session needs at least one exercise.');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(input.performed_on)||!Number.isFinite(Date.parse(input.performed_on+'T12:00:00Z'))||new Date(input.performed_on+'T12:00:00Z').toISOString().slice(0,10)!==input.performed_on)throw new Error('Choose a valid workout date.');
    if(typeof sessionStorage!=='undefined'&&(sessionStorage.getItem('fovyn-data-context')==='test')!==isTest)throw new Error('Your data mode changed. Reopen the session.');
    const corrected=await supabase!.from('training_sessions').update({performed_on:input.performed_on,duration_min:input.duration_min,notes:input.notes??'',source_payload:{...row.data.source_payload,corrected_at:new Date().toISOString()}}).eq('id',id).eq('owner_id',owner).eq('is_test',isTest).eq('session_type','rehab').eq('source_payload->>source','quick_capture_v25').select('id').maybeSingle();
    fail('Correct mobility session',corrected.error);if(!corrected.data)throw new Error('The mobility session is no longer available.');notifyActivityChange('training_sessions');return;
  }
  validateTrainingSessionExercises(exercises);
  const result=await supabase!.rpc('correct_training_session',{p_session_id:id,p_session:input,p_exercises:exercises.map(exercise=>({exercise_id:exercise.exerciseId,name:exercise.name,slot:exercise.slot,position:exercise.position,rpe:exercise.rpe,notes:exercise.notes,sets:exercise.sets}))});fail('Correct Training session',result.error);notifyActivityChange('training_sessions');
}
