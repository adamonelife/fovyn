import {supabase} from './supabase';
import {requireOwner} from './trainingRepository';
import {type MovementFamily} from './gymRepository';
import {type ReferenceExercise,normalizeExerciseReference,sameReferenceVariation,referenceExerciseKey,referenceResistance,referenceWeightConvention} from './exerciseReference';

const fail=(label:string,error:{message:string}|null)=>{if(error)throw new Error(label+': '+error.message)};
export async function importReferenceExercise(input:{reference:ReferenceExercise;family?:MovementFamily;newFamilyName?:string;gymId?:string;preferred?:boolean}){
 const owner=await requireOwner(),reference=input.reference;
 let family=input.family;
 if(family){
  const owned=await supabase.from('training_movement_families').select('id,name,primary_muscle_group,aliases').eq('id',family.id).eq('owner_id',owner).is('archived_at',null).single();
  fail('Movement family',owned.error);
  if(!owned.data)throw new Error('Select a valid movement family.');
  family={id:owned.data.id,name:owned.data.name,primaryMuscleGroup:owned.data.primary_muscle_group??reference.muscle,aliases:owned.data.aliases??[]};
 }
 if(input.gymId){
  const gym=await supabase.from('training_gym_profiles').select('id').eq('id',input.gymId).eq('owner_id',owner).is('archived_at',null).single();
  fail('Gym',gym.error);
  if(!gym.data)throw new Error('Select a valid gym.');
 }
 if(!family){
  const name=input.newFamilyName?.trim();
  if(!name||name.length>80||/\b(barbell|dumbbell|machine|cable|smith|kettlebell|single.arm|two.arm)\b/i.test(name))throw new Error('Choose an equipment-neutral movement family name.');
  const found=await supabase.from('training_movement_families').select('id,name,primary_muscle_group,aliases,archived_at').eq('owner_id',owner);
  fail('Existing movement families',found.error);
  const match=(found.data??[]).find(row=>normalizeExerciseReference(row.name)===normalizeExerciseReference(name));
  if(match?.archived_at)throw new Error('This family is archived. Restore it before adding another variation.');
  if(match){family={id:match.id,name:match.name,primaryMuscleGroup:match.primary_muscle_group??reference.muscle,aliases:match.aliases??[]}}
  else{
   const made=await supabase.from('training_movement_families').insert({owner_id:owner,name,primary_muscle_group:reference.muscle,aliases:[]}).select('id,name,primary_muscle_group,aliases').single();
   fail('Create movement family',made.error);if(!made.data)throw new Error('Unable to create movement family.');family={id:made.data.id,name:made.data.name,primaryMuscleGroup:made.data.primary_muscle_group??reference.muscle,aliases:made.data.aliases??[]};
  }
 }
 const familyRows=await supabase.from('training_exercises').select('id,exercise_key,name,variation_label,equipment,resistance_type,unilateral,aliases,active,archived_at,source_payload,movement_family_id').eq('owner_id',owner);
 fail('Existing exercise variations',familyRows.error);
 const key='REF-'+owner+'-'+referenceExerciseKey(reference);
 const exact=(familyRows.data??[]).find(x=>x.exercise_key===key||(x.source_payload?.reference_source===reference.source&&x.source_payload?.reference_id===reference.id));
 const same=(familyRows.data??[]).find(x=>x.movement_family_id===family!.id&&sameReferenceVariation(reference,x));
 const match=exact??same;
 if(match&&(!match.active||match.archived_at))throw new Error('This variation is already archived in your library. Restore it rather than creating a duplicate.');
 if(exact&&exact.movement_family_id!==family.id)throw new Error('This reference already exists in another movement family. Select its existing personal record.');
 let row=match;
 if(!row){
  const name=reference.variation===reference.name?reference.name:family.name+' — '+reference.variation;
  const created=await supabase.from('training_exercises').insert({
   owner_id:owner,exercise_key:key,name,exercise_alias:reference.name,aliases:[...new Set([reference.name,name,reference.variation,...(reference.aliases??[])])],
   movement_family_id:family.id,variation_label:reference.variation,movement_family_status:'confirmed',equipment:reference.equipment==='Unspecified'?null:reference.equipment,
   muscle_group:reference.muscle,unilateral:reference.unilateral,resistance_type:referenceResistance(reference.equipment),
   weight_convention:referenceWeightConvention(reference.equipment,reference.unilateral,reference.machineAttributes),active:true,default_sets:3,measurement_type:reference.category==='cardio'?'Minutes':reference.category==='stretching'?'Seconds':'Reps',progression_type:'DOUBLE_PROGRESSION',increment_kg:2.5,
   source_payload:{source:reference.source==='fovyn'?'curated_variation_v22':'external_reference_v2',reference_source:reference.source,reference_id:reference.id,reference_url:reference.sourceUrl,license:reference.license,original_name:reference.name,instructions:reference.instructions,machine_attributes:reference.machineAttributes}
  }).select().single();
  if(created.error?.code==='23505'){
   const raced=await supabase.from('training_exercises').select('*').eq('owner_id',owner).eq('exercise_key',key).single();
   fail('Existing exercise',raced.error);row=raced.data;
  }else{ fail('Add exercise variation',created.error);row=created.data }
 }
 if(!row)throw new Error('Could not save the exercise variation.');
 if(input.gymId){
  const linked=await supabase.from('training_gym_exercises').select('is_preferred').eq('owner_id',owner).eq('gym_id',input.gymId).eq('exercise_id',row.id).maybeSingle();
  fail('Gym availability',linked.error);
  const saved=await supabase.from('training_gym_exercises').upsert({owner_id:owner,gym_id:input.gymId,exercise_id:row.id,is_available:true,is_preferred:Boolean(input.preferred||linked.data?.is_preferred),updated_at:new Date().toISOString()},{onConflict:'gym_id,exercise_id'});
  fail('Save gym availability',saved.error);
 }
 return {row,existing:Boolean(match)};
}
