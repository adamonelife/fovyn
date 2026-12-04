import {dateWeekday,shiftDateKey} from './fovynDate';

/** Schedule intent only. No amount from these types is a completed activity. */
export const PLANNING_MAX_DAYS=93;
export const PLANNING_MAX_ROWS=2000;
export const PLANNING_MAX_OCCURRENCES=5000;
export type PlannedRecurrence='none'|'daily'|'weekly'|'weekdays';
export type PlannedStatus='planned'|'in_progress'|'completed'|'skipped'|'cancelled';
export type PlannedActualSource='weekly_activity_entries'|'training_sessions'|'hobby_entries'|'tracking_records'|'cardio_entries';
export type PlannedActivityInput={
 id?:string;category_key:string;option_key:string;route_identity:string;label:string;
 amount:number;unit:string;starts_on:string;start_time:string|null;duration_minutes:number|null;
 recurrence:PlannedRecurrence;weekdays:number[];ends_on:string|null;
};
export type PlannedActivity=Omit<PlannedActivityInput,'id'>&{id:string;owner_id:string;is_test:boolean;created_at:string;updated_at:string};
export type PlannedOccurrenceRow={
 activity_id:string;occurrence_on:string;owner_id:string;is_test:boolean;scheduled_on:string;start_time:string|null;
 duration_minutes:number|null;status:PlannedStatus;actual_source:string|null;actual_id:string|null;created_at:string;updated_at:string;
};
export type PlannedOccurrence={
 activity:PlannedActivity;occurrenceOn:string;date:string;startTime:string|null;durationMinutes:number|null;
 status:PlannedStatus;actualSource:string|null;actualId:string|null;updatedAt:string|null;key:string;
 /** The linked source was removed or materially edited. Reconcile explicitly, not through a second counter. */
 linkNeedsReview?:boolean;
};
export type PlannedOccurrenceChanges={date?:string;startTime?:string|null;durationMinutes?:number|null;status?:PlannedStatus;actualSource?:string|null;actualId?:string|null};
const validUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isPlanUuid=(value:unknown):value is string=>typeof value==='string'&&validUuid.test(value);
export const isPlanDate=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
export function normalizePlanTime(value:string|null){
 if(value===null)return null;
 if(!/^([01]\d|2[0-3]):[0-5]\d(?::00(?:\.0+)?)?$/.test(value))throw new Error('Choose a valid local time.');
 return value.slice(0,5);
}
export function validatePlanningWindow(start:string,end:string){
 if(!isPlanDate(start)||!isPlanDate(end)||start>=end||end>shiftDateKey(start,PLANNING_MAX_DAYS))throw new Error('Choose a date range of at most 93 days.');
}
function textField(value:string,max:number,label:string){if(typeof value!=='string'||!value.trim()||value.length>max)throw new Error(`Enter a valid ${label}.`);}
export function validatePlanDuration(value:number|null){if(value!==null&&(!Number.isInteger(value)||value<1||value>1440))throw new Error('Scheduled duration must be between 1 and 1,440 minutes.');}
export function validatePlannedInput(value:PlannedActivityInput){
 if(value.id!=null&&!isPlanUuid(value.id))throw new Error('Invalid schedule identity.');
 textField(value.category_key,120,'activity category');textField(value.option_key,200,'activity');textField(value.label,120,'activity label');textField(value.unit,50,'unit');
 if(!Number.isFinite(value.amount)||value.amount<=0||value.amount>=100000)throw new Error('Enter a positive planned amount below 100,000.');
 if(!isPlanDate(value.starts_on)||value.ends_on!==null&&(!isPlanDate(value.ends_on)||value.ends_on<value.starts_on))throw new Error('Choose valid start and end dates.');
 normalizePlanTime(value.start_time);validatePlanDuration(value.duration_minutes);
 if(!['none','daily','weekly','weekdays'].includes(value.recurrence)||!Array.isArray(value.weekdays)||value.weekdays.some(day=>!Number.isInteger(day)||day<0||day>6)||new Set(value.weekdays).size!==value.weekdays.length)throw new Error('Choose a valid repeat pattern.');
 if(value.recurrence==='weekdays'&&!value.weekdays.length)throw new Error('Choose at least one weekday.');
 if(value.recurrence!=='weekdays'&&value.weekdays.length)throw new Error('Weekday choices only apply to specific-weekday recurrence.');
 if(value.recurrence==='none'&&value.ends_on!==null&&value.ends_on!==value.starts_on)throw new Error('A single activity takes place on one original date.');
 if(typeof value.route_identity!=='string'||value.route_identity.length>1000)throw new Error('Invalid activity identity.');
 try{
  const route=JSON.parse(value.route_identity);
  if(!Array.isArray(route)||route.length!==7||route[3]!==value.category_key||!['weekly','hobby','tracker','activity','rehab','training'].includes(route[0])||!(['duration','count','distance','quantity','specialized'].includes(route[4]))||typeof route[5]!=='string'||route[6]!==null&&typeof route[6]!=='string')throw Error();
  const source:Record<string,string|null>={weekly:'weekly_activity_entries',hobby:'hobby_entries',tracker:'tracking_records',activity:'cardio_entries',rehab:'training_sessions',training:null};
  if(route[1]!==source[route[0]]||route[2]!==null&&!isPlanUuid(route[2])||(['hobby','tracker'].includes(route[0])&&!isPlanUuid(route[2]))||(['weekly','rehab','training'].includes(route[0])&&route[2]!==null)||route[0]==='training'&&value.category_key!=='gym'||route[0]==='rehab'&&value.category_key!=='mobility')throw Error();
  if(['training','rehab'].includes(route[0])&&value.amount!==1||route[4]==='duration'&&value.amount>1440)throw Error();
 }catch{throw new Error('This activity cannot be scheduled through Quick Capture.');}
}
export function occurrenceOn(activity:PlannedActivityInput,date:string,ignoreEnd=false){
 if(!isPlanDate(date)||date<activity.starts_on||!ignoreEnd&&activity.ends_on!==null&&date>activity.ends_on)return false;
 if(activity.recurrence==='none')return date===activity.starts_on;
 if(activity.recurrence==='daily')return true;
 if(activity.recurrence==='weekly')return dateWeekday(date)===dateWeekday(activity.starts_on);
 return activity.weekdays.includes(dateWeekday(date));
}
export function plannedOccurrenceKey(activityId:string,date:string){return `${activityId}:${date}`;}
export function plannedOccurrence(activity:PlannedActivity,date:string,row?:PlannedOccurrenceRow):PlannedOccurrence{
 if(!occurrenceOn(activity,date,Boolean(row)))throw new Error('This occurrence is not part of the series.');
 if(row&&(row.activity_id!==activity.id||row.occurrence_on!==date||row.owner_id!==activity.owner_id||row.is_test!==activity.is_test))throw new Error('Schedule ownership could not be verified.');
 return{activity,occurrenceOn:date,date:row?.scheduled_on??date,startTime:normalizePlanTime(row?row.start_time:activity.start_time),durationMinutes:row?row.duration_minutes:activity.duration_minutes,status:row?.status??'planned',actualSource:row?.actual_source??null,actualId:row?.actual_id??null,updatedAt:row?.updated_at??null,key:plannedOccurrenceKey(activity.id,date)};
}
/** Expand only the requested bounded range and included overrides. A move
 * keeps its original occurrence identity, even when it crosses week bounds. */
export function expandPlannedActivities(activities:PlannedActivity[],rows:PlannedOccurrenceRow[],start:string,end:string){
 validatePlanningWindow(start,end);const result=new Map<string,PlannedOccurrence>(),series=new Map(activities.map(a=>[a.id,a])),overrides=new Map(rows.map(r=>[plannedOccurrenceKey(r.activity_id,r.occurrence_on),r]));
 function include(item:PlannedOccurrence){if(item.date>=start&&item.date<end){result.set(item.key,item);if(result.size>PLANNING_MAX_OCCURRENCES)throw new Error('This date range has too many scheduled occurrences. Choose a shorter range.');}}
 for(const activity of activities){
  for(let date=start;date<end;date=shiftDateKey(date,1)){
   if(occurrenceOn(activity,date))include(plannedOccurrence(activity,date,overrides.get(plannedOccurrenceKey(activity.id,date))));
  }
 }
 for(const row of rows){const activity=series.get(row.activity_id);if(!activity)throw new Error('A schedule occurrence has no accessible series.');include(plannedOccurrence(activity,row.occurrence_on,row));}
 return [...result.values()].sort((a,b)=>a.date.localeCompare(b.date)||(a.startTime??'24:00').localeCompare(b.startTime??'24:00')||a.activity.label.localeCompare(b.activity.label)||a.key.localeCompare(b.key));
}
export function resolveOccurrenceChanges(current:PlannedOccurrence,changes:PlannedOccurrenceChanges){
 const date=changes.date??current.date,startTime=normalizePlanTime(changes.startTime===undefined?current.startTime:changes.startTime),durationMinutes=changes.durationMinutes===undefined?current.durationMinutes:changes.durationMinutes;
 const status=changes.status??current.status,actualSource=changes.actualSource===undefined?current.actualSource:changes.actualSource,actualId=changes.actualId===undefined?current.actualId:changes.actualId;
 if(!isPlanDate(date))throw new Error('Choose a valid scheduled date.');validatePlanDuration(durationMinutes);
 if(!['planned','in_progress','completed','skipped','cancelled'].includes(status))throw new Error('Invalid activity status.');
 if(status==='completed'){
  if(!actualSource||!['weekly_activity_entries','training_sessions','hobby_entries','tracking_records','cardio_entries'].includes(actualSource)||!isPlanUuid(actualId))throw new Error('A completed plan must link an actual recorded activity.');
 }else if(actualId!==null||actualSource!==null)throw new Error('Only completed plans may link recorded activities.');
 return{activity_id:current.activity.id,occurrence_on:current.occurrenceOn,owner_id:current.activity.owner_id,is_test:current.activity.is_test,scheduled_on:date,start_time:startTime,duration_minutes:durationMinutes,status,actual_source:actualSource,actual_id:actualId};
}
