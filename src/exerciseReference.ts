// Exercise reference adapter: no personal library records are created by searching.
export type ReferenceExercise = {
  source: 'kinetic'|'free-exercise-db'|'fovyn';
  id: string; name: string; equipment: string; muscle: string; category:string;
  familyHint: string|null; unilateral:boolean; variation:string; instructions:string[];
  sourceUrl:string; license:'MIT'|'Unlicense'|'Fovyn'; aliases?:string[];
  machineAttributes?:MachineAttributes;
};
export type MachineAttributes={loading:'plate_loaded'|'selectorised'|'unspecified';arms:'independent'|'linked'|'unspecified'};
export const normalizeExerciseReference = (value:string) => value.toLowerCase().replace(/[^a-z0-9]+/g,' ')
  .replace(/\b(?:1h|1 hand|one hand|one arm|single hand)\b/g,'single arm')
  .replace(/\b(?:2h|2 hand|two hand)\b/g,'two arm')
  .replace(/\b(?:db|dbs)\b/g,'dumbbell').replace(/\bbb\b/g,'barbell')
  .replace(/\binc\b/g,'incline').replace(/\bpr\b/g,'press')
  .replace(/\b(?:iso lateral|isolateral|isolated plate)\b/g,phrase=>phrase==='isolated plate'?'independent plate loaded':'independent')
  .replace(/\bselectorized\b/g,'selectorised').replace(/\b(?:weight stack|stack loaded)\b/g,'selectorised')
  .replace(/\bpull up\b/g,'pullup').replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
export function referenceMachineAttributes(value:string):MachineAttributes{
 const name=normalizeExerciseReference(value);
 return {loading:/\bplate loaded\b/.test(name)?'plate_loaded':/\bselectorised\b/.test(name)?'selectorised':'unspecified',arms:/\bindependent\b/.test(name)?'independent':/\blinked\b|\bfixed arms\b/.test(name)?'linked':'unspecified'};
}
export function machineAttributesMatch(a:MachineAttributes,b:MachineAttributes){return a.loading===b.loading&&a.arms===b.arms;}
export const hasMachineAttributes=(machine:MachineAttributes)=>machine.loading!=='unspecified'||machine.arms!=='unspecified';
const isMachineEquipment=(equipment:string)=>['Machine','Plate-Loaded Machine','Selectorised Machine'].includes(equipment);
export function matchesPersonalExerciseSearch(query:string, fields:(string|null|undefined)[]){
 const hay=normalizeExerciseReference(fields.filter(Boolean).join(' '));
 return normalizeExerciseReference(query).split(' ').filter(Boolean).every(term=>hay.includes(term));
}
const muscleMap:Record<string,string> = {abdominals:'core',abductors:'glutes',adductors:'quadriceps',lats:'back','middle back':'back','lower back':'back','middle-back':'back','lower-back':'back',traps:'back',neck:'other'};
const validMuscles=['chest','back','shoulders','biceps','triceps','forearms','quadriceps','hamstrings','glutes','calves','core','full_body','cardio','other'];
export function normalizeReferenceMuscle(value:string,category=''){const key=String(value||'').toLowerCase();return category==='cardio'?'cardio':muscleMap[key]??(validMuscles.includes(key)?key:'other')}
export function referenceFamilyHint(name:string):string|null {
 const n=normalizeExerciseReference(name);
 if(/\bincline\b/.test(n)&&/\bpress\b/.test(n)&&!/\b(?:shoulder|military|leg)\b/.test(n))return 'Incline Chest Press';
 if(/\bdecline\b/.test(n)&&/\bpress\b/.test(n))return 'Decline Chest Press';
 if(/\b(?:bench press|chest press)\b/.test(n))return 'Flat Chest Press';
 if(/\b(?:shoulder press|military press|overhead press|arnold press)\b/.test(n))return 'Shoulder Press';
 if(/\b(?:chest fly|pec deck|flyes|flies)\b/.test(n)&&!/\b(?:reverse|rear delt)\b/.test(n))return 'Chest Fly';
 if(/\b(?:lat pulldown|lat pull down)\b/.test(n))return 'Lat Pulldown';
 if(/\b(?:seated row|cable row|machine row)\b/.test(n))return 'Seated Row';
 if(/\b(?:lateral raise|side raise)\b/.test(n))return 'Lateral Raise';
 if(/\b(?:leg press|hack press)\b/.test(n))return 'Leg Press';
 if(/\bleg extension\b/.test(n))return 'Leg Extension';
 if(/\b(?:leg curl|hamstring curl)\b/.test(n))return 'Leg Curl';
 if(/\b(?:hip thrust)\b/.test(n))return 'Hip Thrust';
 if(/\b(?:deadlift)\b/.test(n))return 'Deadlift';
 if(/\b(?:squat)\b/.test(n))return 'Squat';
 if(/\b(?:pushdown|push down|triceps pressdown)\b/.test(n))return 'Triceps Pushdown';
 if(/\b(?:curl)\b/.test(n)&&!/(leg|hamstring|wrist|reverse|abdominal)/.test(n))return 'Biceps Curl';
 if(/\b(?:calf raise)\b/.test(n))return 'Calf Raise';
 if(/\bglute bridge\b/.test(n))return 'Glute Bridge';
 if(/\bside plank\b/.test(n))return 'Side Plank';
 if(/\bbird dog\b/.test(n))return 'Bird Dog';
 if(/\bplank\b/.test(n))return 'Plank';
 if(/\b(?:pullup|pull up)\b/.test(n))return 'Pull Up';
 if(/\bpush up\b/.test(n))return 'Push Up';
 return null;
}
export function referenceEquipment(name:string,equipment:string):string {
 const n=normalizeExerciseReference(name+' '+equipment);
 if(/\bsmith\b/.test(n))return 'Smith Machine';
 if(/\bcable\b/.test(n))return 'Cable';
 if(/\bdumbbell\b/.test(n))return 'Dumbbell';
 if(/\bbarbell\b/.test(n))return 'Barbell';
 const machine=referenceMachineAttributes(n);
 if(/\b(?:machine|lever)\b/.test(n)||hasMachineAttributes(machine))return machine.loading==='plate_loaded'?'Plate-Loaded Machine':machine.loading==='selectorised'?'Selectorised Machine':'Machine';
 if(/\b(?:body only|bodyweight|body weight)\b/.test(n))return 'Bodyweight';
 if(/\b(?:kettlebell|kettlebells)\b/.test(n))return 'Kettlebell';
 if(/\b(?:band|bands)\b/.test(n))return 'Bands';
 return equipment.trim()||'Unspecified';
}
const plainPress=(name:string)=>!normalizeExerciseReference(name).match(/\b(?:close grip|wide grip|medium grip|reverse grip|neutral grip|alternating|isometric|paused|floor|standing|palms|tempo|isolation|twist|guillotine|around|safety|hammer grip)\b/);
export function referenceVariation(name:string,equipment:string,family:string|null,unilateral:boolean){
 if(family&&/Chest Press$/.test(family)&&plainPress(name)){
  if(isMachineEquipment(equipment)){
   const {arms}=referenceMachineAttributes(name+' '+equipment);
   return [equipment,arms==='independent'?'Independent Arms':arms==='linked'?'Linked Arms':null,unilateral?'Single-Arm':'Two-Arm'].filter(Boolean).join(' — ');
  }
  if(['Barbell','Dumbbell','Smith Machine','Cable'].includes(equipment))return unilateral?equipment+' — Single-Arm':equipment;
 }
 return name;
}
const text=(x:unknown,max=180)=>typeof x==='string'?x.trim().slice(0,max):'';
function buildReference(source:ReferenceExercise['source'],raw:{id:string;name:string;equipment:string;muscle:string;category:string;instructions?:string[]}):ReferenceExercise|null{
 if(!raw.id||!raw.name)return null;
 const unilateral=/\b(?:single arm|single leg|one leg|unilateral)\b/.test(normalizeExerciseReference(raw.name));
 const equipment=referenceEquipment(raw.name,raw.equipment),familyHint=referenceFamilyHint(raw.name);
 return {...raw,source,equipment,muscle:normalizeReferenceMuscle(raw.muscle,raw.category),familyHint,unilateral,variation:referenceVariation(raw.name,equipment,familyHint,unilateral),machineAttributes:isMachineEquipment(equipment)?referenceMachineAttributes(raw.name+' '+raw.equipment):undefined,instructions:raw.instructions??[],sourceUrl:source==='kinetic'?'https://kinetic.place/exercises/'+encodeURIComponent(raw.id):source==='free-exercise-db'?'https://github.com/yuhonas/free-exercise-db':'',license:source==='kinetic'?'MIT':source==='free-exercise-db'?'Unlicense':'Fovyn'}
}
// Curated equipment choices, separate from the two external catalogues. No
// assumption that every machine of a given brand has these attributes.
export const curatedMachineReferences:ReferenceExercise[]=(['Incline','Flat','Decline'] as const).flatMap(angle=>
 (['Plate-Loaded','Selectorised'] as const).flatMap(loading=> (['Independent','Linked'] as const).flatMap(arms=>
 (arms==='Independent'?[false,true]:[false]).map(unilateral=>{
  const name=`${angle} Chest Press — ${loading} Machine — ${arms} Arms${unilateral?' — Single-Arm':''}`;
  const id=`machine-${angle.toLowerCase()}-${loading.toLowerCase()}-${arms.toLowerCase()}-${unilateral?'single':'two'}`;
  const aliases=arms==='Independent'&&loading==='Plate-Loaded'?[`${angle} iso-lateral plate loaded press`,`${angle} isolated plate press`,`${angle} Hammer Strength press`,...(unilateral?['one arm '+angle+' plate press']:[])]:[];
  return {...buildReference('fovyn',{id,name,equipment:`${loading} Machine`,muscle:'chest',category:'strength'})!,aliases};
 }))));
export function decodeKinetic(body:unknown):ReferenceExercise[]{
 if(!body||typeof body!=='object'||!Array.isArray((body as any).data))throw new Error('Unexpected online catalogue format.');
 return (body as any).data.slice(0,60).flatMap((r:any)=>{
  if(!r||typeof r!=='object')return [];
  const muscle=Array.isArray(r.muscleGroups)?r.muscleGroups.find((m:any)=>m?.type==='primary')?.slug:'';
  const equipment=Array.isArray(r.equipment)?r.equipment.map((e:any)=>text(e?.name)).filter(Boolean).join(', '):'';
  const result=buildReference('kinetic',{id:text(r.id),name:text(r.name),equipment,muscle:text(muscle),category:text(r.category),instructions:Array.isArray(r.instructions)?r.instructions.map((s:unknown)=>text(s,500)).filter(Boolean).slice(0,5):[]});
  return result?[result]:[];
 });
}
export function decodeLocal(body:unknown):ReferenceExercise[]{
 if(!Array.isArray(body))throw new Error('Unexpected local catalogue format.');
 return body.flatMap((r:any)=>{if(!r||typeof r!=='object')return [];const result=buildReference('free-exercise-db',{id:text(r.id),name:text(r.name),equipment:text(r.equipment),muscle:text(r.muscles?.[0]),category:text(r.category)});return result?[result]:[]});
}
export function rankReference(items:ReferenceExercise[],query:string){
 const q=normalizeExerciseReference(query),tokens=q.split(' ').filter(Boolean);
 return items.map(item=>{
  const hay=normalizeExerciseReference([item.name,item.familyHint,item.variation,item.equipment,...(item.aliases??[])].join(' '));
  const hits=tokens.filter(t=>hay.split(' ').some(w=>w===t||w.startsWith(t))).length;
  const essential=tokens.filter(t=>!['single','arm','two','hand','machine','dumbbell','barbell','smith','cable'].includes(t));
  return {item,score:hits+(hay.includes(q)?4:0)+(normalizeExerciseReference(item.name)===q?5:0),match:essential.length?essential.every(t=>hay.split(' ').some(w=>w===t||w.startsWith(t))):hits===tokens.length};
 }).filter(r=>r.match&&r.score>0).sort((a,b)=>b.score-a.score||a.item.name.localeCompare(b.item.name)).map(r=>r.item).slice(0,30)
}
const cache=new Map<string,{at:number;items:ReferenceExercise[]}>();
let localPromise:Promise<ReferenceExercise[]>|undefined;
export async function searchExerciseReferenceLocal(query:string):Promise<ReferenceExercise[]>{
 const q=normalizeExerciseReference(query).slice(0,100);
 if(q.length<2)return [];
 localPromise??=fetch('/reference/exercises-v2.json',{credentials:'same-origin'}).then(r=>{if(!r.ok)throw new Error('Reference catalogue unavailable.');return r.json()}).then(decodeLocal).catch(e=>{localPromise=undefined;throw e});
 try{return rankReference([...(await localPromise),...curatedMachineReferences],q);}
 catch(error){const curated=rankReference(curatedMachineReferences,q);if(curated.length)return curated;throw error;}
}
export async function searchExerciseReference(query:string,signal?:AbortSignal):Promise<{items:ReferenceExercise[];offline:boolean}>{
 const q=normalizeExerciseReference(query).slice(0,100);
 if(q.length<2)return {items:[],offline:false};
 const hit=cache.get(q);if(hit&&Date.now()-hit.at<15*60*1000)return {items:hit.items,offline:false};
 // Query by underlying movement terms to accommodate alias order and equipment terminology.
 const terms=q.split(' ').filter(t=>!['single','arm','two','hand','machine','dumbbell','barbell','smith','cable'].includes(t));
 const providerQuery=terms.length?terms.join(' '):q;
 try{
  const timeout=new AbortController(); const timer=setTimeout(()=>timeout.abort(),4500);
  const cancel=()=>timeout.abort();signal?.addEventListener('abort',cancel,{once:true});
  try {
   const response=await fetch('https://api.kinetic.place/v1/exercises?'+new URLSearchParams({q:providerQuery,limit:'60'}),{signal:timeout.signal,credentials:'omit'});
   if(!response.ok)throw new Error('Catalogue unavailable');
   const items=rankReference([...decodeKinetic(await response.json()),...curatedMachineReferences],q);
   if(items.length){if(cache.size>=60)cache.delete(cache.keys().next().value!);cache.set(q,{at:Date.now(),items});return {items,offline:false}}
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
 }catch(error){if(signal?.aborted)throw error;}
 const items=await searchExerciseReferenceLocal(q);return {items,offline:true};
}
export function sameReferenceVariation(reference:ReferenceExercise,profile:{name:string;variation_label?:string|null;equipment?:string|null;resistance_type?:string|null;unilateral?:boolean;aliases?:string[];exercise_key?:string}){
 if(profile.exercise_key===referenceExerciseKey(reference))return true;
 const profileDescription=[profile.name,profile.variation_label??'',profile.equipment??'',profile.resistance_type==='plate_loaded'?'plate loaded':''].join(' ');
 const referenceDescription=[reference.name,reference.variation,reference.equipment].join(' ');
 if(Boolean(profile.unilateral)!==reference.unilateral||referenceEquipment(profileDescription,'')!==reference.equipment||isMachineEquipment(reference.equipment)&&!machineAttributesMatch(referenceMachineAttributes(profileDescription),reference.machineAttributes??referenceMachineAttributes(referenceDescription)))return false;
 return [profile.name,profile.variation_label??'',...(profile.aliases??[])].some(s=>normalizeExerciseReference(s)===normalizeExerciseReference(reference.name)||normalizeExerciseReference(s)===normalizeExerciseReference(reference.variation));
}
export const referenceExerciseKey=(reference:ReferenceExercise)=>'REF-'+reference.source+'-'+reference.id;
export function referenceResistance(equipment:string){
 return ({'Machine':'machine','Plate-Loaded Machine':'plate_loaded','Selectorised Machine':'machine','Cable':'cable','Dumbbell':'dumbbell','Barbell':'barbell','Smith Machine':'smith_machine','Bodyweight':'bodyweight'} as Record<string,string>)[equipment]??'other';
}
export function referenceWeightConvention(equipment:string,unilateral:boolean,machine?:MachineAttributes){
 if(equipment==='Bodyweight')return 'bodyweight_only';
 if(equipment==='Dumbbell')return 'per_hand';
 if(equipment==='Plate-Loaded Machine'&&machine?.arms==='independent')return 'per_side';
 return unilateral?'per_side':'total_weight';
}
