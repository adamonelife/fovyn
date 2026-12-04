import {supabase} from './supabase';
import {activityWindow,projectActivities,type ActivityFact,type ActivityProjectionRows,type ActivitySource,type ProjectionRow} from './activityProjection';
import {fovynDateKey,shiftDateKey} from './fovynDate';
import {normaliseActivityName} from './activityCategory';
import type {QuickCaptureOption} from './quickCaptureRouting';

/** Suggestions are read-side metadata, never a second activity log. The bounded
 * sample is intentionally not an all-time frequency report or persisted history. */
export const QUICK_CAPTURE_HISTORY_DAYS=60;
export const QUICK_CAPTURE_HISTORY_LIMIT=48;
const sources=['weekly_activity_entries','tracking_records','hobby_entries','cardio_entries','training_sessions'] as const;
type RecentSource=typeof sources[number];
const countUnits=['count','counts','session','sessions','occasion','occasions','times','each','unit','units'];
export type QuickCaptureRecent={key:string;categoryKey:string|null;source:ActivitySource;sourceDefinitionId?:string;label:string;amount:number;unit:string;occurredAt:string;uses:number;dateKey?:string;timeKnown?:boolean;distanceKm?:number;bookId?:string;medium?:'reading'|'audiobook'};

const fields:Record<RecentSource,string>={
 weekly_activity_entries:'id,owner_id,is_test,category_key,amount,occurred_at,book_id,medium',
 tracking_records:'id,owner_id,is_test,canonical_record_id,tracker_id,value,unit_key,custom_unit,occurred_at,occurrence_status',
 hobby_entries:'id,owner_id,is_test,hobby_id,amount,unit,occurred_at',
 cardio_entries:'id,owner_id,is_test,tracker_id,performed_on,occurred_at,activity,duration_min,distance_km,is_social',
 training_sessions:'id,owner_id,is_test,performed_on,workout_type,session_type,duration_min',
};

function verifyRows(rows:ProjectionRow[],ownerId:string,isTest:boolean){
 if(rows.some(row=>row.owner_id!==ownerId||row.is_test!==isTest))throw new Error('Activity suggestion ownership could not be verified.');
 return rows;
}
function rowsOf(result:{data:unknown[]|null;error:{message:string}|null},ownerId:string,isTest:boolean){
 if(result.error)throw new Error('Could not load recent activity suggestions.');
 return verifyRows((result.data??[]) as ProjectionRow[],ownerId,isTest);
}

/** Deliberately bounded per source; this is a recent sample, unlike Weekly and
 * Goals which need complete paginated totals. No network/auth state is cached. */
export async function loadQuickCaptureRecents(ownerId:string,isTest:boolean,timeZone:string,now=new Date()):Promise<QuickCaptureRecent[]>{
 if(!ownerId)throw new Error('Sign in to load activity suggestions.');
 const date=fovynDateKey(timeZone,now),window=activityWindow(shiftDateKey(date,1-QUICK_CAPTURE_HISTORY_DAYS),shiftDateKey(date,1),timeZone);
 const pairs=await Promise.all(sources.map(async source=>{
  let query=supabase.from(source).select(fields[source]).eq('owner_id',ownerId).eq('is_test',isTest);
  if(source!=='training_sessions')query=query.is('deleted_at',null);
  if(source==='tracking_records')query=query.or('occurrence_status.eq.complete,occurrence_status.is.null');
  if(source==='cardio_entries')query=query.or(`and(occurred_at.gte.${window.startAt},occurred_at.lte.${now.toISOString()}),and(occurred_at.is.null,performed_on.gte.${window.startDate},performed_on.lte.${date})`);
  else if(source==='training_sessions')query=query.gte('performed_on',window.startDate).lte('performed_on',date);
  else query=query.gte('occurred_at',window.startAt).lte('occurred_at',now.toISOString());
  const dateColumn=source==='training_sessions'?'performed_on':'occurred_at';
  return [source,rowsOf(await query.order(dateColumn,{ascending:false,nullsFirst:false}).order('id',{ascending:false}).limit(QUICK_CAPTURE_HISTORY_LIMIT),ownerId,isTest)] as const;
 }));
 const rows:ActivityProjectionRows=Object.fromEntries(pairs);
 const ids=(table:'tracking_records'|'hobby_entries',field:string)=>Array.from(new Set((rows[table]??[]).flatMap(row=>typeof row[field]==='string'?[row[field]]:[]))) as string[];
 // Only referenced definitions from the bounded rows; no library or full history.
 const definitions=async(table:'trackers'|'hobbies',keys:string[])=>{
  if(!keys.length)return[];
  const select=table==='hobbies'?'id,owner_id,is_test,name,measure_type,unit':'id,owner_id,is_test,name,module,measurement_type,unit_key,custom_unit';
  return rowsOf(await supabase.from(table).select(select).eq('owner_id',ownerId).eq('is_test',isTest).in('id',keys).limit(QUICK_CAPTURE_HISTORY_LIMIT),ownerId,isTest);
 };
 const [trackers,hobbies,versionPrior,versions]=await Promise.all([
  definitions('trackers',ids('tracking_records','tracker_id')),
  definitions('hobbies',ids('hobby_entries','hobby_id')),
  rows.weekly_activity_entries?.length?supabase.from('weekly_goal_versions').select('owner_id,is_test,effective_week,categories').eq('owner_id',ownerId).eq('is_test',isTest).lte('effective_week',window.startDate).order('effective_week',{ascending:false}).limit(1):Promise.resolve({data:[],error:null}),
  rows.weekly_activity_entries?.length?supabase.from('weekly_goal_versions').select('owner_id,is_test,effective_week,categories').eq('owner_id',ownerId).eq('is_test',isTest).gt('effective_week',window.startDate).lte('effective_week',date).order('effective_week',{ascending:false}).limit(QUICK_CAPTURE_HISTORY_DAYS):Promise.resolve({data:[],error:null})
 ]);
 rows.trackers=trackers;rows.hobbies=hobbies;rows.weekly_goal_versions=[...rowsOf(versionPrior,ownerId,isTest),...rowsOf(versions,ownerId,isTest)];
 return deriveQuickCaptureRecents(projectActivities(rows,window),rows.weekly_activity_entries??[],now);
}

function recentKey(fact:ActivityFact){return JSON.stringify([fact.source,fact.sourceDefinitionId??'',fact.categoryKey??'',fact.sourceDefinitionId||fact.categoryKey?'':normaliseActivityName(fact.title)]);}
export function deriveQuickCaptureRecents(facts:readonly ActivityFact[],weeklyRows:ProjectionRow[]=[],now=new Date()):QuickCaptureRecent[]{
 const map=new Map<string,QuickCaptureRecent>();
 const weeklyById=new Map(weeklyRows.map(row=>[row.id,row]));
 const sorted=[...facts].sort((a,b)=>b.occurredAt.localeCompare(a.occurredAt)||a.identity.localeCompare(b.identity));
 const seen=new Set<string>();
 for(const f of sorted){
  const amount=f.quantity??(f.unit&&countUnits.includes(normaliseActivityName(f.unit))?f.measurements.activityCount:null);
  if(!sources.includes(f.source as RecentSource)||f.possibleDuplicate||seen.has(f.identity)||!f.unit||amount==null||!Number.isFinite(amount)||amount<=0||!f.occurredAt||!Number.isFinite(Date.parse(f.occurredAt))||f.timeKnown&&Date.parse(f.occurredAt)>now.getTime())continue;
  seen.add(f.identity);
  const key=recentKey(f),earlier=map.get(key);
  if(earlier){earlier.uses++;continue;}
  const weekly=f.source==='weekly_activity_entries'?weeklyById.get(f.sourceId):undefined;
  const medium=weekly?.medium==='reading'||weekly?.medium==='audiobook'?weekly.medium:undefined;
  map.set(key,{key,categoryKey:f.categoryKey,source:f.source,sourceDefinitionId:f.sourceDefinitionId,label:f.title,amount,unit:f.unit,occurredAt:f.occurredAt,dateKey:f.dateKey,timeKnown:f.timeKnown,uses:1,distanceKm:f.measurements.distanceKm,bookId:typeof weekly?.book_id==='string'&&weekly.book_id?weekly.book_id:undefined,medium});
 }
 return [...map.values()];
}

export function frequentQuickCaptureRecents(recents:readonly QuickCaptureRecent[]){return [...recents].filter(x=>x.uses>1).sort((a,b)=>b.uses-a.uses||b.occurredAt.localeCompare(a.occurredAt)||a.key.localeCompare(b.key))}

/** Definitions are more specific than a category and must not fall through to
 * some new tracker if removed. Old weekly category entries may resolve to the
 * current unique authoritative option after configuration has evolved. */
export function matchQuickCaptureRecent(recent:QuickCaptureRecent,options:readonly QuickCaptureOption[]):QuickCaptureOption|undefined{
 if(recent.sourceDefinitionId){const exact=options.filter(x=>x.source===recent.source&&x.sourceDefinitionId===recent.sourceDefinitionId);return exact.length===1?exact[0]:undefined;}
 if(!recent.categoryKey)return undefined;
 const category=options.filter(x=>x.categoryKey===recent.categoryKey);
 const sameSource=category.filter(x=>x.source===recent.source);
 if(sameSource.length===1)return sameSource[0];
 // Workout opens the specialized logger rather than manufacturing another
 // training record, so the launch option intentionally has no write source.
 if(recent.source==='training_sessions'&&recent.categoryKey==='gym'&&category.length===1&&category[0].route==='training')return category[0];
 return recent.source==='weekly_activity_entries'&&category.length===1?category[0]:undefined;
}

export function recentAmountForOption(recent:QuickCaptureRecent,option:QuickCaptureOption):number|undefined{
 if(!Number.isFinite(recent.amount)||recent.amount<=0||option.measurement==='specialized')return undefined;
 const unit=normaliseActivityName(recent.unit),wanted=normaliseActivityName(option.unit);
 if(option.measurement==='duration'){
  if(['min','minute','minutes'].includes(unit))return recent.amount;
  if(['h','hr','hrs','hour','hours'].includes(unit))return recent.amount*60;
  if(['s','sec','second','seconds'].includes(unit))return recent.amount/60;
  return undefined;
 }
 if(option.measurement==='count'){
  return unit===wanted||countUnits.includes(unit)&&countUnits.includes(wanted)?recent.amount:undefined;
 }
 if(unit===wanted)return recent.amount;
 if(option.measurement==='distance'&&typeof recent.distanceKm==='number'&&Number.isFinite(recent.distanceKm)&&recent.distanceKm>0){
  if(['km','kilometer','kilometers','kilometre','kilometres'].includes(wanted))return recent.distanceKm;
  if(['m','meter','meters','metre','metres'].includes(wanted))return recent.distanceKm!*1000;
  if(['mi','mile','miles'].includes(wanted))return recent.distanceKm!/1.609344;
 }
 return undefined;
}

const preferenceVersion=1,maxFavourites=20;
const scopedKey=(ownerId:string,isTest:boolean)=>`fovyn.v25.capture.favourites:${isTest?'test':'real'}:${encodeURIComponent(ownerId)}`;
type PreferenceStorage=Pick<Storage,'getItem'|'setItem'>;
function getStorage(storage?:PreferenceStorage){if(storage)return storage;try{return typeof window!=='undefined'?window.localStorage:undefined}catch{return undefined}}
const validKey=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=240;
/** Store only explicit favourites (keys), never a copied activity or history. */
export function readQuickCaptureFavourites(ownerId:string,isTest:boolean,storage?:PreferenceStorage):string[]{
 if(!ownerId)return[];
 try{const saved=JSON.parse(getStorage(storage)?.getItem(scopedKey(ownerId,isTest))??'null');return saved?.version===preferenceVersion&&Array.isArray(saved.keys)?[...new Set<string>(saved.keys.filter(validKey))].slice(0,maxFavourites):[]}catch{return[];}
}
export function toggleQuickCaptureFavourite(ownerId:string,isTest:boolean,key:string,storage?:PreferenceStorage):string[]{
 const prior=readQuickCaptureFavourites(ownerId,isTest,storage);
 if(!ownerId||!validKey(key))return prior;
 const next=prior.includes(key)?prior.filter(x=>x!==key):[key,...prior].slice(0,maxFavourites),target=getStorage(storage);
 if(!target)return prior;
 try{target.setItem(scopedKey(ownerId,isTest),JSON.stringify({version:preferenceVersion,keys:next}));return next}catch{return prior;}
}
