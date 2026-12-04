import {supabase} from './supabase';
import {notifyActivityChange} from './activityInvalidation';
import {categoryKeyForName,normaliseActivityName} from './activityCategory';
import type {ActivitySource} from './activityProjection';
import {fovynDateKey,fovynDateRange} from './fovynDate';
import type {Hobby} from './hobbiesRepository';
import type {Tracker} from './trackerRepository';
import {categoriesForWeek,chooseWeeklyDestination,categoryForWeek,weeklyDefaults,weeklyCaptureCategories,weeklyDestinationAmount,type GoalVersion,type WeeklyCategory,type WeeklyDestination} from './weeklyDomain';

export type QuickCaptureRoute='weekly'|'hobby'|'tracker'|'activity'|'rehab'|'training'|'nutrition'|'module';
export type QuickCaptureMeasurement='duration'|'count'|'distance'|'quantity'|'specialized';
export type QuickCaptureOption={
 key:string;label:string;categoryKey:string|null;route:QuickCaptureRoute;source?:ActivitySource;sourceDefinitionId?:string;
 measurement:QuickCaptureMeasurement;unit:string;defaultAmount:number;healthRelevant:boolean;
 weeklyCategory?:WeeklyCategory;module?:string;tracker?:Tracker;storageUnit?:string;
};
export type QuickCaptureInput={option:QuickCaptureOption;amount:number;occurredAt:string;clientId:string;bookId?:string|null;medium?:'reading'|'audiobook';distanceKm?:number|null;timeZone:string;overlapConfirmed?:boolean};
export type QuickCaptureResult={source:ActivitySource;id:string;canUndo:boolean;module:string;dateKey:string;categoryKey:string|null;reused?:boolean};
export type OverlapCandidate={id:string;label:string;occurredAt:string;source:'health_exercise_sessions'|'training_sessions';durationMinutes:number|null;timeKnown?:boolean};
export class QuickCaptureOverlapError extends Error {
 constructor(public readonly candidates:OverlapCandidate[]){super('A similar activity may already be recorded. Review it before saving another entry.');this.name='QuickCaptureOverlapError'}
}

const physicalKeys=new Set(['gym','mobility','exercise','walking','cycling','running']);
const durationFactors:Record<string,number>={min:1,minute:1,minutes:1,h:60,hr:60,hrs:60,hour:60,hours:60,s:1/60,sec:1/60,second:1/60,seconds:1/60};
const distanceFactors:Record<string,number>={km:1,kilometre:1,kilometres:1,kilometer:1,kilometers:1,m:.001,meter:.001,meters:.001,metre:.001,metres:.001,mi:1.609344,mile:1.609344,miles:1.609344};
const healthy=(key:string|null)=>key!=null&&physicalKeys.has(key);
function weeklyOption(c:WeeklyCategory):QuickCaptureOption{const duration=c.key==='reading'||c.key!=='mobility'&&c.kind==='time';return{key:c.key,label:c.name,categoryKey:c.key,route:c.key==='gym'?'training':c.key==='mobility'?'rehab':'weekly',source:c.key==='gym'?undefined:c.key==='mobility'?'training_sessions':'weekly_activity_entries',measurement:c.key==='gym'?'specialized':duration?'duration':'count',unit:duration?'min':c.key==='mobility'?'sessions':c.unit,defaultAmount:duration?c.key==='piano'?45:30:1,healthRelevant:healthy(c.key),weeklyCategory:c,module:c.key==='gym'?'training':c.key==='mobility'?'recovery':c.key==='reading'?'reading':'weekly'}}
function activityOption(key:string,label:string):QuickCaptureOption{return{key,label,categoryKey:key,route:'activity',source:'cardio_entries',measurement:'duration',unit:'min',defaultAmount:30,healthRelevant:true,module:'activity'}}
const gymOption={...weeklyOption(weeklyDefaults[0]),label:'Workout'};
const foodOption:QuickCaptureOption={key:'nutrition',label:'Food',categoryKey:null,route:'nutrition',measurement:'specialized',unit:'',defaultAmount:0,healthRelevant:false,module:'nutrition'};
/** Render before metadata loads, but do not write until live configuration is
 * resolved. No suggested completion is represented as actual history. */
export const quickCaptureDefaultOptions:QuickCaptureOption[]=[
 weeklyOption(weeklyDefaults[2]),weeklyOption(weeklyDefaults[3]),weeklyOption(weeklyDefaults[1]),
 activityOption('exercise','General exercise'),activityOption('walking','Walking'),activityOption('cycling','Cycling'),
 weeklyOption(weeklyCaptureCategories[0]),weeklyOption(weeklyCaptureCategories[1]),weeklyOption(weeklyDefaults[4]),weeklyOption(weeklyCaptureCategories[2]),
 gymOption,foodOption,
];

function measurement(type:string,storageUnit:string):Pick<QuickCaptureOption,'measurement'|'unit'|'defaultAmount'|'storageUnit'> {
 const u=storageUnit.trim().toLowerCase();
 if(type==='duration'&&durationFactors[u])return{measurement:'duration',unit:'min',defaultAmount:30,storageUnit};
 if(type==='distance'&&distanceFactors[u])return{measurement:'distance',unit:'km',defaultAmount:1,storageUnit};
 return{measurement:type==='count'?'count':'quantity',unit:storageUnit||'count',defaultAmount:1,storageUnit};
}
function hobbyOption(hobby:Hobby):QuickCaptureOption {
 const key=categoryKeyForName(hobby.name)??`hobby:${hobby.id}`;
 return{key:`hobby:${hobby.id}`,label:hobby.name,categoryKey:key,route:'hobby',source:'hobby_entries',sourceDefinitionId:hobby.id,module:'hobbies',healthRelevant:healthy(key),...measurement(hobby.measure_type,hobby.unit)};
}
function trackerOption(tracker:Tracker):QuickCaptureOption {
 const key=categoryKeyForName(tracker.name)??`tracker:${tracker.id}`,unit=tracker.unit_key??tracker.custom_unit??'count';
 const route=tracker.module==='activity'?'activity':(['metrics','social','medication','alcohol'].includes(tracker.module)&&tracker.metric_record_cardinality!=='one_per_day'&&tracker.measurement_type!=='money'&&tracker.measurement_type!=='time')?'tracker':'module';
 return{key:`tracker:${tracker.id}`,label:tracker.name,categoryKey:key,route,source:route==='activity'?'cardio_entries':route==='tracker'?'tracking_records':undefined,sourceDefinitionId:tracker.id,module:tracker.module,tracker,healthRelevant:route==='activity'||healthy(key),...(route==='activity'?{measurement:'duration' as const,unit:'min',defaultAmount:30}:route==='module'?{measurement:'specialized' as const,unit:'',defaultAmount:0}:measurement(tracker.measurement_type,unit))};
}
const destinationOf=(o:QuickCaptureOption):WeeklyDestination|null=>o.sourceDefinitionId&&o.source&&['hobby_entries','tracking_records','cardio_entries'].includes(o.source)?{source:o.source as WeeklyDestination['source'],id:o.sourceDefinitionId,name:o.label,unit:o.storageUnit??o.unit,module:o.module,measureType:o.measurement==='duration'?'duration':o.measurement==='count'?'count':o.measurement}:null;
function withWeeklyContext(option:QuickCaptureOption,c:WeeklyCategory):QuickCaptureOption{return{...option,key:c.key,label:c.name,categoryKey:c.key,weeklyCategory:c,healthRelevant:option.healthRelevant||healthy(c.key)}}

/** Stable source identity first. Ambiguous matching sources remain choices;
 * never quietly write a fallback duplicate or guess which tracker to use. */
export function buildQuickCaptureOptions(versions:GoalVersion[],dateKey:string,hobbies:Hobby[],trackers:Tracker[]):QuickCaptureOption[] {
 const configured=categoriesForWeek(versions,dateKey),general=[...hobbies.map(hobbyOption),...trackers.filter(t=>t.status==='active'&&t.module!=='routines').map(trackerOption)];
 const known=new Map(quickCaptureDefaultOptions.map(o=>[o.key,o]));
 for(const c of configured){const base=known.get(c.key);known.set(c.key,c.kind==='time'&&base?.route==='activity'?withWeeklyContext(base,c):weeklyOption(c));}
 // Reading and rehab remain in their authoritative modules; legacy trackers
 // named Reading or Rehab are still reachable through their own modules.
 const resolved:QuickCaptureOption[]=[],claimed=new Set<string>();
 for(const base of known.values()){
  if(base.route==='training'||base.route==='nutrition'||base.route==='rehab'||base.key==='reading'){resolved.push(base);continue}
  const category=base.weeklyCategory;
  if(category){
   const candidates=general.filter(o=>o.route!=='module'&&destinationOf(o)!==null&&weeklyDestinationAmount(1,category,destinationOf(o)!)!==null);
   // A linked daily-entry tracker must use its own safe edit-or-create
   // workflow. It is deliberately not a weekly counter fallback.
   const special=general.filter(o=>o.route==='module'&&(category.sourceBinding?o.sourceDefinitionId===category.sourceBinding.id&&category.sourceBinding.source==='tracking_records':o.categoryKey===category.key||normaliseActivityName(o.label)===normaliseActivityName(category.name)));
   if(category.sourceBinding&&special.length===1){resolved.push(withWeeklyContext(special[0],category));claimed.add(special[0].key);continue}
   try{
    const match=chooseWeeklyDestination(category,candidates.map(o=>destinationOf(o)!));
    if(match){const option=candidates.find(o=>o.source===match.source&&o.sourceDefinitionId===match.id)!;if(!category.sourceBinding&&special.length)continue;resolved.push(withWeeklyContext(option,category));claimed.add(option.key);continue}
    // If a configured count-per-day or a specialized tracker exists, let its
    // existing module own the record instead of inventing a weekly counter.
    if(special.length===1){resolved.push(withWeeklyContext(special[0],category));claimed.add(special[0].key);continue}
    if(special.length>1)continue;
    resolved.push(base);
   }catch{
    // Explicit invalid bindings / ambiguous sources are not safe fallback.
    // Original configured inputs remain individually available below.
   }
   continue;
  }
  if(base.route==='activity'){
   const matches=general.filter(o=>o.categoryKey===base.categoryKey&&o.route==='activity');
   if(matches.length===1){resolved.push({...matches[0],key:base.key,label:base.label});claimed.add(matches[0].key)}else if(matches.length===0)resolved.push(base);
   continue;
  }
  resolved.push(base);
 }
 for(const o of general){
  if(claimed.has(o.key))continue;
  if(o.categoryKey==='reading'||o.categoryKey==='gym'||o.categoryKey==='mobility')continue;
  resolved.push(o);
 }
 return [...new Map(resolved.map(o=>[o.key,o])).values()];
}

const check=(error:{message:string}|null,label:string)=>{if(error)throw new Error(`${label}: ${error.message}`)};
function verifyScope(rows:readonly {owner_id?:unknown;is_test?:unknown}[]|null,ownerId:string,isTest:boolean){if(rows?.some(row=>row.owner_id!==ownerId||row.is_test!==isTest))throw new Error('Activity ownership or data mode could not be verified.')}
/** Explicit captured owner/context and server RLS; a dialog from a previous
 * session cannot continue after account or test mode changes. */
async function assertScope(ownerId:string,isTest:boolean){
 const {data,error}=await supabase.auth.getUser();
 if(error||!data.user||data.user.id!==ownerId)throw new Error('Your sign-in changed. Open Quick Capture again.');
 assertContext(isTest);
}
function assertContext(isTest:boolean){
 if(typeof sessionStorage!=='undefined'&&(sessionStorage.getItem('fovyn-data-context')==='test')!==isTest)throw new Error('Your data mode changed. Open Quick Capture again.');
}
function validateDateKey(dateKey:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)||!Number.isFinite(Date.parse(dateKey+'T00:00:00Z'))||new Date(dateKey+'T00:00:00Z').toISOString().slice(0,10)!==dateKey)throw new Error('Choose a valid activity date.')}
async function optionsForDate(ownerId:string,isTest:boolean,dateKey:string){
 validateDateKey(dateKey);
 const [versions,hobbies,trackers]=await Promise.all([
  supabase.from('weekly_goal_versions').select('owner_id,is_test,effective_week,categories').eq('owner_id',ownerId).eq('is_test',isTest).lte('effective_week',dateKey).order('effective_week',{ascending:false}).limit(1),
  supabase.from('hobbies').select('id,owner_id,is_test,name,category,project_name,measure_type,unit,notes').eq('owner_id',ownerId).eq('is_test',isTest).is('archived_at',null).order('name').order('id'),
  supabase.from('trackers').select('*').eq('owner_id',ownerId).eq('is_test',isTest).eq('status','active').order('name').order('id'),
 ]);
 check(versions.error,'Activity categories');check(hobbies.error,'Your hobbies');check(trackers.error,'Your activity types');
 verifyScope(versions.data,ownerId,isTest);verifyScope(hobbies.data,ownerId,isTest);verifyScope(trackers.data,ownerId,isTest);
 const choiceTrackers=(trackers.data??[]).map(t=>({...t,schedule:null,recordCount:0,recentCount:0,lastRecordedAt:null,recordDates:[],relatedGoals:[]})) as Tracker[];
 return buildQuickCaptureOptions((versions.data??[]) as GoalVersion[],dateKey,(hobbies.data??[]) as Hobby[],choiceTrackers);
}
export async function loadQuickCaptureOptions(ownerId:string,isTest:boolean,dateKey:string){await assertScope(ownerId,isTest);return optionsForDate(ownerId,isTest,dateKey)}

export function captureStoredAmount(option:QuickCaptureOption,amount:number){
 const u=(option.storageUnit??option.unit).trim().toLowerCase();
 const factor=option.measurement==='duration'?durationFactors[u]:option.measurement==='distance'?distanceFactors[u]:1;
 return factor?amount/factor:amount;
}
function validateInput(input:QuickCaptureInput){
 if(!input.option.source||input.option.measurement==='specialized'||['training','nutrition','module'].includes(input.option.route))throw new Error('Open the original module to record this activity.');
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.clientId))throw new Error('The capture identity is invalid. Open Quick Capture again.');
 if(!Number.isFinite(input.amount)||input.amount<=0||input.amount>=100000)throw new Error('Enter a positive amount below 100,000.');
 if(input.option.measurement==='duration'&&input.amount>1440)throw new Error('Duration must be at most 24 hours.');
 if(input.option.route==='rehab'&&input.amount!==1)throw new Error('Log one completed mobility session at a time.');
 if(input.distanceKm!=null&&(!Number.isFinite(input.distanceKm)||input.distanceKm<0||input.distanceKm>1000))throw new Error('Enter a distance between 0 and 1,000 km.');
 const time=Date.parse(input.occurredAt);
 if(!Number.isFinite(time)||time>Date.now()+60000)throw new Error('Choose a valid activity time that is not in the future.');
 const occurredAt=new Date(time).toISOString(),dateKey=fovynDateKey(input.timeZone,new Date(occurredAt));
 return{occurredAt,dateKey};
}
export function quickCaptureRouteIdentity(o:QuickCaptureOption){return JSON.stringify([o.route,o.source??null,o.sourceDefinitionId??null,o.categoryKey,o.measurement,o.unit,o.storageUnit??null])}
const sameRoute=(a:QuickCaptureOption,b:QuickCaptureOption)=>quickCaptureRouteIdentity(a)===quickCaptureRouteIdentity(b);
const identityFields:Partial<Record<ActivitySource,string>>={weekly_activity_entries:'id,category_key,occurred_at,deleted_at',hobby_entries:'id,hobby_id,occurred_at,deleted_at',tracking_records:'id,tracker_id,occurred_at,deleted_at',cardio_entries:'id,tracker_id,activity,occurred_at,performed_on,deleted_at',training_sessions:'id,session_type,source_payload,performed_on'};
async function confirmExisting(ownerId:string,isTest:boolean,input:QuickCaptureInput){
 const {option,clientId}=input,fields=identityFields[option.source!];if(!fields)throw new Error('Unsupported Quick Capture source.');
 const prior=await supabase.from(option.source!).select(`owner_id,is_test,${fields}`).eq('owner_id',ownerId).eq('is_test',isTest).eq('id',clientId).maybeSingle();check(prior.error,'Confirm activity');
 const row=prior.data as unknown as Record<string,unknown>|null;
 if(!row)return null;
 verifyScope([row],ownerId,isTest);
 const matches=option.route==='weekly'?row.category_key===option.categoryKey:option.route==='hobby'?row.hobby_id===option.sourceDefinitionId:option.route==='tracker'?row.tracker_id===option.sourceDefinitionId:option.route==='activity'?row.tracker_id===(option.sourceDefinitionId??null)&&(!option.sourceDefinitionId?row.activity===option.label:true):row.session_type==='rehab'&&(row.source_payload as Record<string,unknown>|null)?.source==='quick_capture_v25';
 if(row.deleted_at||!matches)throw new Error('This capture identity belongs to another or removed entry. It was not overwritten.');
 const dateKey=typeof row.occurred_at==='string'&&Number.isFinite(Date.parse(row.occurred_at))?fovynDateKey(input.timeZone,new Date(row.occurred_at)):typeof row.performed_on==='string'?row.performed_on:fovynDateKey(input.timeZone,new Date(input.occurredAt));
 return {...resultFor(option,clientId,dateKey),canUndo:false,reused:true};
}
function resultFor(option:QuickCaptureOption,id:string,dateKey:string):QuickCaptureResult{return{source:option.source!,id,dateKey,categoryKey:option.categoryKey,module:option.module??'weekly',canUndo:option.route!=='rehab'}}
function exerciseMatches(option:QuickCaptureOption,row:{exercise_label?:string;title?:string|null;is_cycling?:boolean;possible_training_overlap?:boolean}){
 const text=`${row.exercise_label??''} ${row.title??''}`.toLowerCase(),key=option.categoryKey;
 if(key==='walking')return /walk|hiking/i.test(text);
 if(key==='cycling')return Boolean(row.is_cycling)||/cycl|bike/i.test(text);
 if(key==='running')return /run|jog/i.test(text);
 if(key==='mobility')return /mobility|rehab|stretch|yoga|pilates|flexibility|strength|weightlift/.test(text)||Boolean(row.possible_training_overlap);
 return true;
}
/** This is a review only, not identity matching, deletion or merging. Search
 * the actual selected local day (including events spanning midnight). */
export async function checkQuickCaptureOverlap(ownerId:string,isTest:boolean,input:QuickCaptureInput):Promise<OverlapCandidate[]> {
 if(!input.option.healthRelevant)return[];
 const {dateKey,occurredAt}=validateInput(input);await assertScope(ownerId,isTest);
 return findOverlap(ownerId,isTest,input,dateKey,occurredAt);
}
async function findOverlap(ownerId:string,isTest:boolean,input:QuickCaptureInput,dateKey:string,occurredAt:string):Promise<OverlapCandidate[]> {
 const range=fovynDateRange(dateKey,input.timeZone),option=input.option,activityTime=Date.parse(occurredAt),duration=option.measurement==='duration'?input.amount*60000:null;
 // Include a possible physical interval crossing the user's midnight.
 const start=new Date(Math.min(range.start.getTime(),activityTime-(duration??0))).toISOString(),end=new Date(Math.max(range.end.getTime(),activityTime+(duration??0))).toISOString();
 const [health,training]=await Promise.all([
  supabase.from('health_exercise_sessions').select('id,owner_id,is_test,exercise_label,title,started_at,ended_at,duration_minutes,active_duration_minutes,is_cycling,possible_training_overlap').eq('owner_id',ownerId).eq('is_test',isTest).is('deleted_at',null).lt('started_at',end).gt('ended_at',start).order('started_at',{ascending:false}).order('id'),
  supabase.from('training_sessions').select('id,owner_id,is_test,performed_on,workout_type,session_type,duration_min').eq('owner_id',ownerId).eq('is_test',isTest).eq('performed_on',dateKey).neq('id',input.clientId).order('id')
 ]);check(health.error,'Review imported exercise');check(training.error,'Review logged exercise');
 verifyScope(health.data,ownerId,isTest);verifyScope(training.data,ownerId,isTest);
 const candidates:OverlapCandidate[]=[];
 for(const row of health.data??[]){
  if(!exerciseMatches(option,row))continue;
  // Duration-only logs historically use the occurrence as start or finish
  // depending on workflow. Adjacent windows are only a possible overlap.
  if(duration!=null&&(Date.parse(row.started_at)>=activityTime+duration||Date.parse(row.ended_at)<=activityTime-duration))continue;
  candidates.push({id:row.id,label:row.title||row.exercise_label||'Imported activity',occurredAt:row.started_at,source:'health_exercise_sessions',durationMinutes:row.active_duration_minutes??row.duration_minutes??null,timeKnown:true});
 }
 for(const row of training.data??[]){
  if(option.categoryKey==='mobility'&&row.session_type!=='rehab')continue;
  if(['walking','cycling','running'].includes(option.categoryKey??'')&&categoryKeyForName(row.workout_type??'')!==option.categoryKey)continue;
  candidates.push({id:row.id,label:row.workout_type||'Saved workout',occurredAt:range.start.toISOString(),source:'training_sessions',durationMinutes:row.duration_min??null,timeKnown:false});
 }
 return candidates;
}

/** Compose exactly one canonical row with the same columns as the domain
 * repository's ordinary save. No goal contributions, copied counters, sets,
 * health records or source links are generated. Explicit goal relationships
 * derive from the resulting authoritative record through V2.3 projection. */
export function capturePayload(input:QuickCaptureInput,ownerId:string,isTest:boolean,occurredAt:string,dateKey:string):Record<string,unknown>{
 const {option,clientId,amount}=input,base={id:clientId,owner_id:ownerId,is_test:isTest};
 switch(option.route){
  case'weekly':return{...base,category_key:option.categoryKey,amount,occurred_at:occurredAt,book_id:option.categoryKey==='reading'?input.bookId||null:null,medium:option.categoryKey==='reading'?input.medium??'reading':null};
  case'hobby':return{...base,hobby_id:option.sourceDefinitionId,amount:captureStoredAmount(option,amount),unit:option.storageUnit??option.unit,occurred_at:occurredAt,note:null};
  case'tracker':return{...base,tracker_id:option.sourceDefinitionId,value:captureStoredAmount(option,amount),unit_key:option.tracker?.unit_key??null,custom_unit:option.tracker?.custom_unit??null,currency:null,occurred_at:occurredAt,note:null,occurrence_status:'complete'};
  case'activity':return{...base,tracker_id:option.sourceDefinitionId??null,activity:option.tracker?.name??option.label,performed_on:dateKey,occurred_at:occurredAt,duration_min:amount,distance_km:input.distanceKm??null,watch_calories:null,average_hr:null,notes:null,is_social:option.categoryKey==='social'||categoryKeyForName(option.tracker?.name??option.label)==='social'};
  case'rehab':return{...base,performed_on:dateKey,workout_type:'Mobility / Rehab',variant:'Custom',session_type:'rehab',duration_min:null,notes:'',source_payload:{source:'quick_capture_v25'}};
  default:throw new Error('Use the original module to save this activity.');
 }
}

export async function saveQuickCapture(ownerId:string,isTest:boolean,input:QuickCaptureInput):Promise<QuickCaptureResult>{
 const {occurredAt,dateKey}=validateInput(input);await assertScope(ownerId,isTest);
 // Check the pre-existing identity first. A transport retry cannot overwrite
 // a record modified elsewhere or redirect to a newly configured source.
 const prior=await confirmExisting(ownerId,isTest,input);if(prior){notifyActivityChange(prior.source);return prior}
 // Reading is always the dedicated canonical Reading session regardless
 // of a week's display target. A second metadata round trip adds no safety.
 const fixedReading=quickCaptureDefaultOptions.find(o=>o.key==='reading'&&input.option.key==='reading'&&sameRoute(o,input.option));
 const current=fixedReading??(await optionsForDate(ownerId,isTest,dateKey)).find(o=>o.key===input.option.key&&sameRoute(o,input.option));
 if(!current)throw new Error('This activity configuration has changed. Open Quick Capture again.');
 const validated={...input,option:current};
 if(current.healthRelevant&&!input.overlapConfirmed){const candidates=await findOverlap(ownerId,isTest,validated,dateKey,occurredAt);if(candidates.length)throw new QuickCaptureOverlapError(candidates)}
 if(current.categoryKey==='reading'&&input.bookId){
  const book=await supabase.from('reading_books').select('id').eq('owner_id',ownerId).eq('is_test',isTest).eq('id',input.bookId).is('deleted_at',null).maybeSingle();check(book.error,'Confirm your reading book');if(!book.data)throw new Error('This book is no longer available.');
 }
 assertContext(isTest);
 const body=capturePayload(validated,ownerId,isTest,occurredAt,dateKey),row=await supabase.from(current.source!).upsert(body,{onConflict:'id',ignoreDuplicates:true}).select('id,owner_id,is_test').maybeSingle();check(row.error,'Save activity');
 if(row.data){verifyScope([row.data],ownerId,isTest);if(row.data.id!==input.clientId)throw new Error('Could not verify the saved activity identity.');}
 if(!row.data){const confirmed=await confirmExisting(ownerId,isTest,validated);if(!confirmed)throw new Error('The save could not be confirmed. Retry the same entry.');notifyActivityChange(confirmed.source);return confirmed}
 notifyActivityChange(current.source!);return resultFor(current,input.clientId,dateKey);
}

export async function undoQuickCapture(ownerId:string,isTest:boolean,result:QuickCaptureResult){
 if(!result.canUndo||!['weekly_activity_entries','tracking_records','hobby_entries','cardio_entries'].includes(result.source))throw new Error('Open the original record to correct this activity.');
 await assertScope(ownerId,isTest);const now=new Date().toISOString();
 const row=await supabase.from(result.source).update({deleted_at:now,...(result.source==='weekly_activity_entries'?{}:{updated_at:now})}).eq('owner_id',ownerId).eq('is_test',isTest).eq('id',result.id).is('deleted_at',null).select('id').maybeSingle();check(row.error,'Undo activity');if(!row.data)throw new Error('The activity could not be undone; it may already have been removed.');notifyActivityChange(result.source);
}
