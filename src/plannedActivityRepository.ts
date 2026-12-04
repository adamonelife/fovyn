import {supabase} from './supabase';
import {notifyActivityChange} from './activityInvalidation';
import {reconcilePlannedOccurrences} from './plannedActivityReconciliation';
import {expandPlannedActivities,isPlanDate,isPlanUuid,normalizePlanTime,occurrenceOn,plannedOccurrence,plannedOccurrenceKey,PLANNING_MAX_ROWS,resolveOccurrenceChanges,validatePlannedInput,validatePlanningWindow,type PlannedActivity,type PlannedActivityInput,type PlannedOccurrence,type PlannedOccurrenceChanges,type PlannedOccurrenceRow} from './plannedActivityDomain';

const seriesFields='id,owner_id,is_test,category_key,option_key,route_identity,label,amount,unit,starts_on,start_time,duration_minutes,recurrence,weekdays,ends_on,created_at,updated_at';
const occurrenceFields='activity_id,occurrence_on,owner_id,is_test,scheduled_on,start_time,duration_minutes,status,actual_source,actual_id,created_at,updated_at';
const PAGE=250;
const fail=(error:{message:string}|null,label:string)=>{if(error)throw new Error(`${label}: ${error.message}`);};
function assertContext(isTest:boolean){if(typeof sessionStorage!=='undefined'&&(sessionStorage.getItem('fovyn-data-context')==='test')!==isTest)throw new Error('Your data mode changed. Reload Planning.');}
async function assertScope(ownerId:string,isTest:boolean){
 assertContext(isTest);const {data,error}=await supabase.auth.getUser();
 if(error||!data.user||data.user.id!==ownerId)throw new Error('Your sign-in changed. Reload Planning.');assertContext(isTest);
}
function verifyScope<T extends {owner_id:string;is_test:boolean}>(rows:T[],ownerId:string,isTest:boolean){if(rows.some(row=>row.owner_id!==ownerId||row.is_test!==isTest))throw new Error('Schedule ownership could not be verified.');return rows;}
function seriesRows(rows:unknown,ownerId:string,isTest:boolean){return verifyScope((rows??[]) as PlannedActivity[],ownerId,isTest).map(row=>{const value={...row,amount:Number(row.amount),start_time:normalizePlanTime(row.start_time)};validatePlannedInput(value);return value;});}
function occurrenceRows(rows:unknown,ownerId:string,isTest:boolean){return verifyScope((rows??[]) as PlannedOccurrenceRow[],ownerId,isTest).map(row=>({...row,start_time:normalizePlanTime(row.start_time)}));}
function checkScope(activity:PlannedActivity,ownerId:string,isTest:boolean){if(activity.owner_id!==ownerId||activity.is_test!==isTest||!isPlanUuid(activity.id))throw new Error('This schedule belongs to another account or data mode.');}
type PageResult={data:unknown[]|null;error:{message:string}|null};
async function pages(load:(start:number,end:number)=>PromiseLike<PageResult>,label:string){
 const out:unknown[]=[];for(let offset=0;;offset+=PAGE){const {data,error}=await load(offset,offset+PAGE-1);fail(error,label);const rows=data??[];out.push(...rows);if(out.length>PLANNING_MAX_ROWS)throw new Error('This date range contains too many activities. Choose a shorter range.');if(rows.length<PAGE)return out;}
}

/** Read-only, bounded sparse expansion. Query both original and moved date
 * so the same occurrence cannot appear twice or disappear on reschedule. */
export async function loadPlannedActivities(ownerId:string,isTest:boolean,startDate:string,endDateExclusive:string):Promise<PlannedOccurrence[]>{
 validatePlanningWindow(startDate,endDateExclusive);await assertScope(ownerId,isTest);
 const [base,overrides]=await Promise.all([
  pages((from,to)=>supabase.from('planned_activities').select(seriesFields).eq('owner_id',ownerId).eq('is_test',isTest).lt('starts_on',endDateExclusive).or(`and(recurrence.eq.none,starts_on.gte.${startDate}),and(recurrence.neq.none,or(ends_on.is.null,ends_on.gte.${startDate}))`).order('id').range(from,to),'Load planned activities'),
  pages((from,to)=>supabase.from('planned_activity_occurrences').select(occurrenceFields).eq('owner_id',ownerId).eq('is_test',isTest).or(`and(occurrence_on.gte.${startDate},occurrence_on.lt.${endDateExclusive}),and(scheduled_on.gte.${startDate},scheduled_on.lt.${endDateExclusive})`).order('activity_id').order('occurrence_on').range(from,to),'Load scheduled changes')
 ]);
 const activities=seriesRows(base,ownerId,isTest),rows=occurrenceRows(overrides,ownerId,isTest),present=new Set(activities.map(item=>item.id));
 // A previously ended or one-off series may have been moved into this range.
 const missing=[...new Set(rows.map(row=>row.activity_id))].filter(id=>!present.has(id));
 for(let at=0;at<missing.length;at+=100){const response=await supabase.from('planned_activities').select(seriesFields).eq('owner_id',ownerId).eq('is_test',isTest).in('id',missing.slice(at,at+100));fail(response.error,'Load moved activities');activities.push(...seriesRows(response.data,ownerId,isTest));}
 assertContext(isTest);const occurrences=expandPlannedActivities(activities,rows,startDate,endDateExclusive);
 const result=await reconcilePlannedOccurrences(ownerId,isTest,occurrences);assertContext(isTest);return result;
}

function cleanInput(input:PlannedActivityInput){return {id:input.id??crypto.randomUUID(),category_key:input.category_key,option_key:input.option_key,route_identity:input.route_identity,label:input.label.trim(),amount:input.amount,unit:input.unit.trim(),starts_on:input.starts_on,start_time:normalizePlanTime(input.start_time),duration_minutes:input.duration_minutes,recurrence:input.recurrence,weekdays:[...input.weekdays].sort((a,b)=>a-b),ends_on:input.recurrence==='none'?input.starts_on:input.ends_on};}
function sameSeries(row:PlannedActivity,body:ReturnType<typeof cleanInput>){return Object.entries(body).every(([key,value])=>key==='weekdays'?JSON.stringify([...row.weekdays].sort((a,b)=>a-b))===JSON.stringify(value):(row as unknown as Record<string,unknown>)[key]===value);}
async function readSeries(ownerId:string,isTest:boolean,id:string){const response=await supabase.from('planned_activities').select(seriesFields).eq('owner_id',ownerId).eq('is_test',isTest).eq('id',id).maybeSingle();fail(response.error,'Confirm planned activity');return seriesRows(response.data?[response.data]:[],ownerId,isTest)[0];}

/** A caller keeps input.id stable until persistence is confirmed. Replaying
 * that ID never overwrites another activity (even in the same account). */
export async function createPlannedActivity(ownerId:string,isTest:boolean,input:PlannedActivityInput):Promise<PlannedActivity>{
 validatePlannedInput(input);const body=cleanInput(input);await assertScope(ownerId,isTest);
 const response=await supabase.from('planned_activities').upsert({...body,owner_id:ownerId,is_test:isTest},{onConflict:'id',ignoreDuplicates:true}).select(seriesFields).maybeSingle();fail(response.error,'Save planned activity');
 const saved=response.data?seriesRows([response.data],ownerId,isTest)[0]:await readSeries(ownerId,isTest,body.id);
 assertContext(isTest);if(!saved||!sameSeries(saved,body))throw new Error('This schedule identity belongs to a different or updated activity. Reload Planning.');notifyActivityChange('planned_activities');return saved;
}

async function readOccurrence(ownerId:string,isTest:boolean,activityId:string,occurrenceOnDate:string){const response=await supabase.from('planned_activity_occurrences').select(occurrenceFields).eq('owner_id',ownerId).eq('is_test',isTest).eq('activity_id',activityId).eq('occurrence_on',occurrenceOnDate).maybeSingle();fail(response.error,'Confirm scheduled activity');return occurrenceRows(response.data?[response.data]:[],ownerId,isTest)[0];}
function sameOccurrence(row:PlannedOccurrenceRow,body:ReturnType<typeof resolveOccurrenceChanges>){return Object.entries(body).every(([key,value])=>(row as unknown as Record<string,unknown>)[key]===value);}

/** The composite occurrence key stays stable across reschedules. Optimistic
 * revision check + readback distinguish lost response from conflicting edits.
 * Completion is a link only; the database validates the authoritative actual. */
export async function savePlannedOccurrence(ownerId:string,isTest:boolean,current:PlannedOccurrence,changes:PlannedOccurrenceChanges):Promise<PlannedOccurrence>{
 checkScope(current.activity,ownerId,isTest);if(current.key!==plannedOccurrenceKey(current.activity.id,current.occurrenceOn)||!occurrenceOn(current.activity,current.occurrenceOn,Boolean(current.updatedAt)))throw new Error('This occurrence is no longer part of the schedule. Reload Planning.');
 const body=resolveOccurrenceChanges(current,changes);await assertScope(ownerId,isTest);
 const table=supabase.from('planned_activity_occurrences');
 const query=current.updatedAt===null?table.upsert(body,{onConflict:'activity_id,occurrence_on',ignoreDuplicates:true}):table.update(body).eq('owner_id',ownerId).eq('is_test',isTest).eq('activity_id',body.activity_id).eq('occurrence_on',body.occurrence_on).eq('updated_at',current.updatedAt);
 const response=await query.select(occurrenceFields).maybeSingle();fail(response.error,'Save scheduled activity');
 const saved=response.data?occurrenceRows([response.data],ownerId,isTest)[0]:await readOccurrence(ownerId,isTest,body.activity_id,body.occurrence_on);
 assertContext(isTest);if(!saved||!sameOccurrence(saved,body))throw new Error('This occurrence changed elsewhere. Reload Planning before retrying.');notifyActivityChange('planned_activities');return plannedOccurrence(current.activity,current.occurrenceOn,saved);
}

/** End only unmaterialized recurrence. Explicit exceptions and previous
 * completed links remain intact, and other series fields cannot be changed. */
export async function endPlannedActivitySeries(ownerId:string,isTest:boolean,activity:PlannedActivity,endsOn:string):Promise<PlannedActivity>{
 checkScope(activity,ownerId,isTest);if(activity.recurrence==='none'||!isPlanDate(endsOn)||endsOn<activity.starts_on||activity.ends_on!==null&&endsOn>activity.ends_on)throw new Error('Choose a valid end date for the recurring activity.');
 await assertScope(ownerId,isTest);const response=await supabase.from('planned_activities').update({ends_on:endsOn}).eq('owner_id',ownerId).eq('is_test',isTest).eq('id',activity.id).eq('updated_at',activity.updated_at).select(seriesFields).maybeSingle();fail(response.error,'End recurring activity');
 const saved=response.data?seriesRows([response.data],ownerId,isTest)[0]:await readSeries(ownerId,isTest,activity.id);
 assertContext(isTest);if(!saved||saved.ends_on!==endsOn)throw new Error('This series changed elsewhere. Reload Planning before retrying.');notifyActivityChange('planned_activities');return saved;
}
