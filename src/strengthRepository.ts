import {supabase} from './supabase';
import {requireOwner} from './trainingRepository';
import type {StrengthSet} from './strengthDomain';
import {historicalWorkoutInstant} from './historicalWorkout';

// Scope parent rows to the signed-in owner; the existing RLS and contextual
// fetch additionally enforce real/Test Mode isolation on all child reads.
const PAGE=500;
const BATCH=100;
type Result<T>={data:T[]|null;error:{message:string}|null};
async function allPages<T>(label:string,query:(from:number,to:number)=>PromiseLike<Result<T>>):Promise<T[]>{
 const rows:T[]=[];
 for(let from=0;;from+=PAGE){
  const result=await query(from,from+PAGE-1);
  if(result.error)throw new Error(`${label}: ${result.error.message}`);
  const page=result.data??[];rows.push(...page);
  if(page.length<PAGE)return rows;
 }
}
function batches<T>(rows:T[]):T[][]{return Array.from({length:Math.ceil(rows.length/BATCH)},(_,i)=>rows.slice(i*BATCH,(i+1)*BATCH));}
const numberOrNull=(value:unknown)=>value===null||value===undefined||value===''?null:Number.isFinite(Number(value))?Number(value):null;
type SessionRow={id:string;performed_on:string;gym_id:string|null;created_at:string|null;source_payload?:unknown};
type ExerciseRow={id:string;name:string;measurement_type:string|null;weight_convention:string|null;resistance_type:string|null;movement_family_id:string|null;variation_label:string|null};
type SessionExerciseRow={id:string;session_id:string;exercise_id:string;exercise_name_snapshot:string};
type SetRow={id:string;session_exercise_id:string;set_number:number;load_kg:number|null;target_value:number|null;completed:boolean};
type SideRow={id:string;session_exercise_id:string;set_number:number;load_kg:number|null;reps:number|null;side:'left'|'right'};
type NameRow={id:string;name:string};

export function mapStrengthSets(sessions:SessionRow[],exercises:ExerciseRow[],sessionExercises:SessionExerciseRow[],sets:SetRow[],families:NameRow[],gyms:NameRow[],sides:SideRow[]=[]):StrengthSet[]{
 const sessionById=new Map(sessions.map(x=>[x.id,x])),exerciseById=new Map(exercises.map(x=>[x.id,x])),entryById=new Map(sessionExercises.map(x=>[x.id,x]));
 const familyNames=new Map(families.map(x=>[x.id,x.name])),gymNames=new Map(gyms.map(x=>[x.id,x.name]));
 const rows:Array<SetRow&{side?:'left'|'right'}>=[...sets,...sides.map(row=>({...row,target_value:row.reps,completed:true}))];
 return rows.flatMap(row=>{
  const entry=entryById.get(row.session_exercise_id),session=entry&&sessionById.get(entry.session_id);
  if(!entry||!session)return [];
  const exercise=exerciseById.get(entry.exercise_id),familyId=exercise?.movement_family_id??null,gymId=session.gym_id??null;
  const weightConvention=exercise?.weight_convention??(exercise?.resistance_type==='assisted_bodyweight'?'bodyweight_assistance':exercise?.resistance_type==='bodyweight'?'bodyweight_only':null);
  return [{id:row.id,exerciseId:entry.exercise_id,exerciseName:exercise?.name??entry.exercise_name_snapshot,sessionId:session.id,date:session.performed_on,sessionCreatedAt:historicalWorkoutInstant(session.performed_on,session.source_payload)??session.created_at??null,weightKg:numberOrNull(row.load_kg),reps:numberOrNull(row.target_value),completed:row.completed===true,measurementType:exercise?.measurement_type??null,weightConvention,gymId,gymName:gymId?gymNames.get(gymId)??null:null,familyId,familyName:familyId?familyNames.get(familyId)??null:null,variationLabel:exercise?.variation_label??null,setNumber:row.set_number,setKind:null,side:row.side??null}];
 });
}

export async function loadStrengthSets():Promise<StrengthSet[]>{
 const owner=await requireOwner();
 const sessions=await allPages<SessionRow>('Strength history',(from,to)=>supabase.from('training_sessions').select('id,performed_on,gym_id,created_at,source_payload').eq('owner_id',owner).order('id').range(from,to));
 if(!sessions.length)return [];
 const [exercises,families,gyms]=await Promise.all([
  allPages<ExerciseRow>('Exercise variations',(from,to)=>supabase.from('training_exercises').select('id,name,measurement_type,weight_convention,resistance_type,movement_family_id,variation_label').eq('owner_id',owner).order('id').range(from,to)),
  allPages<NameRow>('Movement families',(from,to)=>supabase.from('training_movement_families').select('id,name').eq('owner_id',owner).order('id').range(from,to)),
  allPages<NameRow>('Gym profiles',(from,to)=>supabase.from('training_gym_profiles').select('id,name').eq('owner_id',owner).order('id').range(from,to)),
 ]);
 const entries:SessionExerciseRow[]=[];
 for(const chunk of batches(sessions.map(x=>x.id)))entries.push(...await allPages<SessionExerciseRow>('Session exercise history',(from,to)=>supabase.from('training_session_exercises').select('id,session_id,exercise_id,exercise_name_snapshot').in('session_id',chunk).order('id').range(from,to)));
 const sets:SetRow[]=[],sides:SideRow[]=[];
 for(const chunk of batches(entries.map(x=>x.id))){
  const [normal,unilateral]=await Promise.all([
   allPages<SetRow>('Strength sets',(from,to)=>supabase.from('training_sets').select('id,session_exercise_id,set_number,load_kg,target_value,completed').in('session_exercise_id',chunk).order('id').range(from,to)),
   allPages<SideRow>('Unilateral strength sets',(from,to)=>supabase.from('recovery_side_performance').select('id,session_exercise_id,set_number,load_kg,reps,side').eq('owner_id',owner).in('session_exercise_id',chunk).order('id').range(from,to)),
  ]);sets.push(...normal);sides.push(...unilateral);
 }
 return mapStrengthSets(sessions,exercises,entries,sets,families,gyms,sides);
}
