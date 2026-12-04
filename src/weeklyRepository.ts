import {supabase} from './supabase';
import type {StatusPatch,StatusSnapshot} from './readingStatus';
import {shiftDate,categoriesForWeek,chooseWeeklyDestination,weeklyAmountForUnit,weeklyDestinationAmount,matchesWeeklyCategory,isTrainingCategory,weeklyDefaults,type WeeklyDestination,type GoalVersion,type WeeklyEntry,type TrainingWeekEntry,type WeeklyCategory,validateCategory} from './weeklyDomain';
import {activityWindow,projectActivities,flagPotentialDuplicateActivities,type ActivityFact} from './activityProjection';
import {collectActivityPages,loadActivityProjection} from './activityProjectionRepository';
import {notifyActivityChange} from './activityInvalidation';
import {saveHobbyEntry} from './hobbiesRepository';
import {addMetricRecord} from './metricsRepository';
import {saveActivity} from './activityRepository';
import type {Tracker} from './trackerRepository';
export type Book={id:string;title:string;author:string;edition:string;genre:'fiction'|'non-fiction'|'unspecified';format:'book'|'audiobook';status:'reading'|'want'|'completed'|'paused'|'unspecified';ownership?:'owned'|'not_owned'|'unknown';series_name?:string;series_order?:number|null;priority_label?:string;source_reference?:string;proposed?:boolean;reading_routine?:string;record_kind?:'book'|'collection'|'series_reference'} & StatusSnapshot;
export type BookInput=Omit<Book,'id'>;
const check=(error:{message:string}|null)=>{if(error)throw new Error(error.message)};
export function weeklySupplementEntries(facts:ActivityFact[],categories:WeeklyCategory[]):WeeklyEntry[]{
 return facts.flatMap(f=>{
  if(!['tracking_records','hobby_entries','cardio_entries'].includes(f.source))return [];
  const c=categories.find(c=>c.sourceBinding&&c.sourceBinding.source===f.source&&c.sourceBinding.id===f.sourceDefinitionId)||categories.find(c=>!c.sourceBinding&&c.key===f.categoryKey)||categories.find(c=>!c.sourceBinding&&matchesWeeklyCategory(c,f.title,f.categoryKey));
  if(!c||isTrainingCategory(c.key))return [];
  const amount=c.kind==='time'?f.measurements.durationMinutes??f.measurements.readingMinutes:(f.unit&&weeklyAmountForUnit(1,'count',f.unit)!=null||f.unit===c.unit&&f.measurements.activityCount!=null)?f.measurements.activityCount:undefined;
  return amount!=null&&amount>0?[{id:f.identity,category_key:c.key,amount,occurred_at:f.occurredAt,book_id:null,medium:null}]:[];
 });
}
export async function loadWeeklyTimezone(owner:string){const r=await supabase.from('profiles').select('timezone').eq('id',owner).maybeSingle();check(r.error);return r.data?.timezone||'Asia/Makassar'}
export async function loadWeek(owner:string,week:string,timeZone='Asia/Makassar'){const end=shiftDate(week,7),window=activityWindow(week,end,timeZone);const [goals,logs,training,supplements]=await Promise.all([
 supabase.from('weekly_goal_versions').select('effective_week,categories').eq('owner_id',owner).lte('effective_week',week).order('effective_week',{ascending:false}).limit(1),
 collectActivityPages((from,to)=>supabase.from('weekly_activity_entries').select('id,category_key,amount,occurred_at,book_id,medium').eq('owner_id',owner).is('deleted_at',null).gte('occurred_at',window.startAt).lt('occurred_at',window.endAt).order('occurred_at',{ascending:false}).order('id').range(from,to)),
 collectActivityPages((from,to)=>supabase.from('training_sessions').select('id,performed_on,session_type,duration_min,workout_type,source_payload').eq('owner_id',owner).gte('performed_on',week).lt('performed_on',end).order('performed_on').order('id').range(from,to)),
 loadActivityProjection(owner,window,['tracking_records','hobby_entries','cardio_entries','nutrition_entries'])
 ]);check(goals.error);const versions=(goals.data??[]) as GoalVersion[],existing=weeklySupplementEntries(supplements,categoriesForWeek(versions,week));
 const linkedFacts=flagPotentialDuplicateActivities([...projectActivities({weekly_activity_entries:logs,training_sessions:training,weekly_goal_versions:goals.data??[]},window),...supplements]);
 const nutrition=supplements.filter(f=>f.source==='nutrition_entries').reduce((sum,f)=>({calories:sum.calories+(f.measurements.consumedCalories??0),protein:sum.protein+(f.measurements.proteinGrams??0),carbs:sum.carbs+(f.measurements.carbohydrateGrams??0),fat:sum.fat+(f.measurements.fatGrams??0),entries:sum.entries+(f.measurements.consumedEntries??0)}),{calories:0,protein:0,carbs:0,fat:0,entries:0});
 return{versions,entries:logs as unknown as WeeklyEntry[],training:training as unknown as TrainingWeekEntry[],existing,supplements:linkedFacts,nutrition};}
async function configuredWeeklyDestinations(owner:string){const [hobbies,trackers]=await Promise.all([
 supabase.from('hobbies').select('id,name,unit,measure_type').eq('owner_id',owner).is('archived_at',null),
 supabase.from('trackers').select('*').eq('owner_id',owner).eq('status','active').in('module',['metrics','social','medication','alcohol','activity'])
 ]);check(hobbies.error);check(trackers.error);
 const options:WeeklyDestination[]=[...(hobbies.data??[]).map(h=>({source:'hobby_entries' as const,id:h.id,name:h.name,unit:h.unit,measureType:h.measure_type})),...(trackers.data??[]).map(t=>({source:t.module==='activity'?'cardio_entries' as const:'tracking_records' as const,id:t.id,name:t.name,module:t.module,unit:t.module==='activity'?'min':t.unit_key??t.custom_unit??(t.measurement_type==='count'?'count':''),measureType:t.module==='activity'?'duration':t.measurement_type}))];
 return {options,trackers:trackers.data??[]};}
export async function saveGoals(owner:string,isTest:boolean,week:string,categories:WeeklyCategory[]){categories.forEach(validateCategory);const custom=categories.filter(c=>!c.sourceBinding&&!weeklyDefaults.some(d=>d.key===c.key));if(custom.length){const {options}=await configuredWeeklyDestinations(owner);categories=categories.map(c=>{if(!custom.includes(c))return c;try{const d=chooseWeeklyDestination(c,options);return d?{...c,sourceBinding:{source:d.source,id:d.id}}:c}catch{return c}})}const r=await supabase.from('weekly_goal_versions').upsert({owner_id:owner,is_test:isTest,effective_week:week,categories},{onConflict:'owner_id,is_test,effective_week'}).select('effective_week').single();check(r.error)}
export async function saveWeeklyEntry(owner:string,isTest:boolean,entry:Omit<WeeklyEntry,'id'>,id?:string,clientId:string=crypto.randomUUID()){if(!Number.isFinite(entry.amount)||entry.amount<=0)throw new Error('Enter a positive amount.');const payload={...entry,owner_id:owner,is_test:isTest};const query=id?supabase.from('weekly_activity_entries').update(payload).eq('owner_id',owner).eq('id',id).is('deleted_at',null):supabase.from('weekly_activity_entries').upsert({...payload,id:clientId},{onConflict:'id',ignoreDuplicates:true});const r=await query.select('id').maybeSingle();check(r.error);if(!r.data){if(id)throw new Error('This entry is no longer available.');const previous=await supabase.from('weekly_activity_entries').select('id').eq('owner_id',owner).eq('id',clientId).eq('is_test',isTest).eq('category_key',entry.category_key).is('deleted_at',null).maybeSingle();check(previous.error);if(!previous.data)throw new Error('This entry is no longer available.');}notifyActivityChange('weekly_activity_entries');return r.data?.id??clientId;}
/** New quick entries use a configured domain record if one exists, never a second counter. */
export async function saveCanonicalWeeklyEntry(owner:string,isTest:boolean,entry:Omit<WeeklyEntry,'id'>,category:WeeklyCategory,clientId:string=crypto.randomUUID()){
 if(!Number.isFinite(entry.amount)||entry.amount<=0)throw new Error('Enter a positive amount.');
 if(isTrainingCategory(category.key))throw new Error('Open Training to record a workout.');
 if(category.key==='reading')return saveWeeklyEntry(owner,isTest,entry,undefined,clientId);
 const {options,trackers}=await configuredWeeklyDestinations(owner);
 const destination=chooseWeeklyDestination(category,options);
 if(!destination)return saveWeeklyEntry(owner,isTest,entry,undefined,clientId);
 const value=weeklyDestinationAmount(entry.amount,category,destination)!;
 if(destination.source==='hobby_entries'){
  await saveHobbyEntry({hobby_id:destination.id,amount:value,unit:destination.unit,occurred_at:entry.occurred_at,note:'',goalIds:[]},undefined,clientId);return clientId;
 }
 const t=trackers.find(t=>t.id===destination.id)!;
 if(destination.source==='cardio_entries'){
  await saveActivity({trackerId:destination.id,activity:destination.name,occurredAt:entry.occurred_at,durationMin:value,watchCalories:null,distanceKm:null,averageHr:null,notes:'',isSocial:false,goalIds:[]},undefined,clientId);return clientId;
 }
 if(t.metric_record_cardinality==='one_per_day')throw new Error('This item has a daily entry rule. Open its individual module to log or edit it safely.');
 await addMetricRecord(t as Tracker,value,entry.occurred_at,'',undefined,'complete',undefined,clientId);return clientId;
}
export async function removeWeeklyEntry(owner:string,id:string){const r=await supabase.from('weekly_activity_entries').update({deleted_at:new Date().toISOString()}).eq('owner_id',owner).eq('id',id).is('deleted_at',null).select('id').single();check(r.error);notifyActivityChange('weekly_activity_entries')}
const bookFields='id,title,author,edition,genre,format,status,ownership,series_name,series_order,priority_label,source_reference,proposed,reading_routine,record_kind,completion_date,status_before_completion,status_revision';
export async function loadBooks(owner:string){return await collectActivityPages((from,to)=>supabase.from('reading_books').select(bookFields).eq('owner_id',owner).is('deleted_at',null).order('title').order('id').range(from,to)) as unknown as Book[]}
/** The overview needs currently-reading titles and historical session labels,
 * not the complete series/import/deduplication library. */
export async function loadReadingOverviewBooks(owner:string,entryBookIds:readonly string[]=[]){
 const base=()=>supabase.from('reading_books').select(bookFields).eq('owner_id',owner).is('deleted_at',null);
 const unique=[...new Set(entryBookIds.filter(Boolean))],batches=Array.from({length:Math.ceil(unique.length/100)},(_,i)=>unique.slice(i*100,(i+1)*100));
 const rows=await Promise.all([
  collectActivityPages((from,to)=>base().eq('status','reading').order('title').order('id').range(from,to)),
  ...batches.map(ids=>collectActivityPages((from,to)=>base().in('id',ids).order('title').order('id').range(from,to)))
 ]);
 return [...new Map(rows.flat().map(book=>[book.id,book as unknown as Book])).values()].sort((a,b)=>a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
}
export async function saveBook(owner:string,isTest:boolean,book:BookInput,id?:string,expectedRevision?:number){if(!book.title.trim())throw new Error('Book title is required.');const payload={...book,title:book.title.trim(),author:book.author.trim(),edition:book.edition.trim(),owner_id:owner,is_test:isTest};let q=id?supabase.from('reading_books').update(payload).eq('owner_id',owner).eq('id',id).is('deleted_at',null):supabase.from('reading_books').insert(payload);if(id&&expectedRevision!==undefined)q=q.eq('status_revision',expectedRevision);const r=await q.select('id').single();check(r.error);notifyActivityChange('reading_books')}

const statusColumns='status,completion_date,status_before_completion,status_revision';
export async function loadBookStatus(owner:string,id:string):Promise<StatusSnapshot>{const r=await supabase.from('reading_books').select(statusColumns).eq('owner_id',owner).eq('id',id).is('deleted_at',null).single();check(r.error);return r.data as StatusSnapshot;}
export async function updateBookStatus(owner:string,id:string,expectedRevision:number,patch:StatusPatch):Promise<StatusSnapshot>{const r=await supabase.from('reading_books').update(patch).eq('owner_id',owner).eq('id',id).eq('status_revision',expectedRevision).is('deleted_at',null).select(statusColumns).maybeSingle();check(r.error);if(!r.data)throw new Error('The book changed on another device. Refresh and try again.');notifyActivityChange('reading_books');return r.data as StatusSnapshot;}
