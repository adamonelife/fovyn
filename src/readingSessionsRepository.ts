import {supabase} from './supabase';
import {fovynDateInstant,fovynDateKey,shiftDateKey,dateWeekday} from './fovynDate';
import type {WeeklyEntry} from './weeklyDomain';
import {activityWindow} from './activityProjection';
import {loadActivityProjection} from './activityProjectionRepository';

export const readingHistoryPageSize=50;
const fields='id,category_key,amount,occurred_at,book_id,medium';
const fail=(e:{message:string}|null)=>{if(e)throw new Error(e.message)};

export async function loadReadingTimezone(ownerId:string){
 const result=await supabase.from('profiles').select('timezone').eq('id',ownerId).single();
 fail(result.error);return result.data?.timezone||'Asia/Makassar';
}

export function readingLocalTime(timezone:string,instant=new Date()){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(instant);
 const get=(key:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===key)?.value;
 return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

/** Interpret the input in the configured timezone, independent of device zone. */
export function readingTimestamp(local:string,timezone:string){
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local))throw new Error('Choose a valid reading date and time.');
 const [date,time]=local.split('T'),[hour,minute]=time.split(':').map(Number);
 if(hour>23||minute>59)throw new Error('Choose a valid reading date and time.');
 const instant=new Date(fovynDateInstant(date,timezone,hour).getTime()+minute*60_000);
 if(readingLocalTime(timezone,instant)!==local)throw new Error('Choose a valid local date and time.');
 return instant.toISOString();
}

export function readingWeekRange(timezone:string,instant=new Date()){
 const today=fovynDateKey(timezone,instant),week=shiftDateKey(today,-((dateWeekday(today)+6)%7));
 return {start:fovynDateInstant(week,timezone).toISOString(),end:fovynDateInstant(shiftDateKey(week,7),timezone).toISOString()};
}

const readingQuery=(ownerId:string,isTest:boolean)=>supabase.from('weekly_activity_entries').select(fields).eq('owner_id',ownerId).eq('is_test',isTest).eq('category_key','reading').is('deleted_at',null);

export async function loadReadingHistory(ownerId:string,isTest:boolean,offset=0):Promise<{entries:WeeklyEntry[];hasMore:boolean}>{
 const result=await readingQuery(ownerId,isTest).order('occurred_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+readingHistoryPageSize);
 fail(result.error);const rows=(result.data??[]) as WeeklyEntry[];
 return {entries:rows.slice(0,readingHistoryPageSize),hasMore:rows.length>readingHistoryPageSize};
}

export async function loadReadingEntry(ownerId:string,isTest:boolean,id:string):Promise<WeeklyEntry|null>{
 const result=await readingQuery(ownerId,isTest).eq('id',id).maybeSingle();fail(result.error);return result.data as WeeklyEntry|null;
}

export async function loadReadingWeekMinutes(ownerId:string,isTest:boolean,timezone:string){
 const{start,end}=readingWeekRange(timezone);let total=0;
 const window=activityWindow(fovynDateKey(timezone,new Date(start)),fovynDateKey(timezone,new Date(end)),timezone);
 // A legacy reading tracker or hobby remains independently editable in its
 // source module. Include its measured time in the same weekly total.
 const legacy=await loadActivityProjection(ownerId,window,['tracking_records','hobby_entries']);
 total=legacy.reduce((sum,row)=>sum+(row.measurements.readingMinutes??0),0);
 // Date-bounded aggregation; page to avoid silently undercounting unusual weeks.
 for(let offset=0;;offset+=250){
  const result=await supabase.from('weekly_activity_entries').select('amount').eq('owner_id',ownerId).eq('is_test',isTest).eq('category_key','reading').is('deleted_at',null).gte('occurred_at',start).lt('occurred_at',end).order('id').range(offset,offset+249);
  fail(result.error);const rows=result.data??[];total+=rows.reduce((sum,row)=>sum+Number(row.amount),0);if(rows.length<250)return total;
 }
}
