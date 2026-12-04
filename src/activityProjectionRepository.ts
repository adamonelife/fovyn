import {supabase} from './supabase';
import {activitySources,projectActivities,type ActivityFact,type ActivityProjectionRows,type ActivitySource,type ActivityWindow,type ProjectionRow} from './activityProjection';

/** Every query is read-only, scoped to the authenticated owner (and existing
 * Real/Test-context RLS), and constrained to the requested time window. A
 * stable ID tiebreaker makes paging deterministic; no silently capped totals. */
const PAGE_SIZE=400;
type TableSpec={fields:string;dateColumn:string;dateOnly?:boolean;activeOnly?:boolean};
const specs:Record<ActivitySource,TableSpec>={
  weekly_activity_entries:{fields:'id,owner_id,category_key,amount,occurred_at,book_id,medium',dateColumn:'occurred_at',activeOnly:true},
  training_sessions:{fields:'id,owner_id,performed_on,workout_type,session_type,duration_min,source_payload',dateColumn:'performed_on',dateOnly:true},
  tracking_records:{fields:'id,owner_id,canonical_record_id,tracker_id,value,unit_key,custom_unit,occurred_at,occurrence_status,corrected_at',dateColumn:'occurred_at',activeOnly:true},
  hobby_entries:{fields:'id,owner_id,hobby_id,amount,unit,occurred_at,corrected_at',dateColumn:'occurred_at',activeOnly:true},
  cardio_entries:{fields:'id,owner_id,tracker_id,performed_on,occurred_at,activity,duration_min,distance_km,is_social,corrected_at',dateColumn:'occurred_at',activeOnly:true},
  nutrition_entries:{fields:'id,owner_id,name,meal_type,calories,protein_g,carbs_g,fat_g,fibre_g,occurred_at,corrected_at',dateColumn:'occurred_at',activeOnly:true},
  sleep_entries:{fields:'id,owner_id,bedtime,wake_time,corrected_at',dateColumn:'wake_time',activeOnly:true},
  health_exercise_sessions:{fields:'id,owner_id,source_record_id,data_origin,exercise_label,exercise_type,title,started_at,ended_at,local_date,duration_minutes,active_duration_minutes,active_duration_source,distance_km,distance_source,possible_training_overlap',dateColumn:'started_at',activeOnly:true},
  health_sleep_sessions:{fields:'id,owner_id,source_record_id,data_origin,started_at,ended_at,sleep_date,duration_minutes',dateColumn:'sleep_date',dateOnly:true,activeOnly:true},
  health_daily_summaries:{fields:'id,owner_id,local_date,actual_steps,cycling_equivalent_steps',dateColumn:'local_date',dateOnly:true},
  reading_books:{fields:'id,owner_id,title,status,completion_date,record_kind',dateColumn:'completion_date',dateOnly:true,activeOnly:true},
  money_transactions:{fields:'id,owner_id,title,transaction_type,amount,currency,destination_amount,destination_currency,occurred_at,corrected_at',dateColumn:'occurred_at',activeOnly:true},
};
type QueryResult={data:unknown[]|null;error:{message:string}|null};
/** Exported for deterministic tests with synthetic page fixtures. */
export async function collectActivityPages(load:(from:number,to:number)=>PromiseLike<QueryResult>):Promise<ProjectionRow[]>{
  const rows:ProjectionRow[]=[];
  for(let offset=0;;offset+=PAGE_SIZE){
    const {data,error}=await load(offset,offset+PAGE_SIZE-1);
    if(error)throw new Error(`Could not load linked activities: ${error.message}`);
    const page=(data??[]) as ProjectionRow[];
    rows.push(...page);
    if(page.length<PAGE_SIZE)return rows;
  }
}
async function readRows(source:ActivitySource,owner:string,window:ActivityWindow){
  const spec=specs[source];
  return collectActivityPages((from,to)=>{
    let query=supabase.from(source).select(spec.fields).eq('owner_id',owner);
    if(spec.activeOnly)query=query.is('deleted_at',null);
    if(source==='reading_books')query=query.eq('status','completed');
    if(source==='cardio_entries'){
      // Older cardio rows may have only performed_on; preserve those dates
      // without using a UTC-derived date for newer, timestamped rows.
      query=query.or(`and(occurred_at.gte.${window.startAt},occurred_at.lt.${window.endAt}),and(occurred_at.is.null,performed_on.gte.${window.startDate},performed_on.lt.${window.endDateExclusive})`);
    }else query=query.gte(spec.dateColumn,spec.dateOnly?window.startDate:window.startAt).lt(spec.dateColumn,spec.dateOnly?window.endDateExclusive:window.endAt);
    return query.order(spec.dateColumn).order('id').range(from,to) as unknown as PromiseLike<QueryResult>;
  });
}
async function readNames(table:'hobbies'|'trackers',owner:string,ids:string[]){
  if(!ids.length)return[];
  const fields=table==='hobbies'?'id,owner_id,name,measure_type,unit':'id,owner_id,name,module,measurement_type,unit_key,custom_unit';
  const rows:ProjectionRow[]=[];
  // Avoid loading a whole reference catalogue or exceeding query URL limits.
  for(let offset=0;offset<ids.length;offset+=100){
    const result=await supabase.from(table).select(fields).eq('owner_id',owner).in('id',ids.slice(offset,offset+100));
    if(result.error)throw new Error(`Could not load activity labels: ${result.error.message}`);
    rows.push(...((result.data??[]) as unknown as ProjectionRow[]));
  }
  return rows;
}
async function readVersions(owner:string,window:ActivityWindow){
  const earliest=await supabase.from('weekly_goal_versions').select('owner_id,effective_week,categories').eq('owner_id',owner).lte('effective_week',window.startDate).order('effective_week',{ascending:false}).limit(1);
  if(earliest.error)throw new Error(`Could not load Weekly category configuration: ${earliest.error.message}`);
  const subsequent=await collectActivityPages((from,to)=>supabase.from('weekly_goal_versions').select('owner_id,effective_week,categories').eq('owner_id',owner).gt('effective_week',window.startDate).lt('effective_week',window.endDateExclusive).order('effective_week').range(from,to) as unknown as PromiseLike<QueryResult>);
  return [...((earliest.data??[]) as unknown as ProjectionRow[]),...subsequent];
}

export async function loadActivityProjection(owner:string,window:ActivityWindow,sources:readonly ActivitySource[]=activitySources):Promise<ActivityFact[]>{
  if(!owner)throw new Error('Sign in to load your activities.');
  const requested=new Set(sources),needed=new Set(sources);
  // Reconcile against current authoritative sources even where only one
  // source is requested. A moved or deleted workout stops suppressing data.
  if(requested.has('health_exercise_sessions')){needed.add('training_sessions');needed.add('cardio_entries');}
  if(requested.has('health_sleep_sessions'))needed.add('sleep_entries');
  if(requested.has('weekly_activity_entries'))needed.add('training_sessions');
  const pairs=await Promise.all([...needed].map(async source=>[source,await readRows(source,owner,window)] as const));
  const rows:ActivityProjectionRows=Object.fromEntries(pairs);
  const ids=(table:'hobby_entries'|'tracking_records',column:string)=>[...new Set((rows[table]??[]).flatMap(row=>typeof row[column]==='string'?[row[column] as string]:[]))];
  const [hobbies,trackers,versions]=await Promise.all([
    readNames('hobbies',owner,ids('hobby_entries','hobby_id')),
    readNames('trackers',owner,ids('tracking_records','tracker_id')),
    requested.has('weekly_activity_entries')?readVersions(owner,window):Promise.resolve([]),
  ]);
  rows.hobbies=hobbies;rows.trackers=trackers;rows.weekly_goal_versions=versions;
  // Server RLS and explicit owner filters are primary. This second defensive
  // invariant prevents accidental projection of a wrongly scoped response.
  for(const values of Object.values(rows))if(values.some(row=>row.owner_id!==owner))throw new Error('Activity ownership could not be verified.');
  return projectActivities(rows,window).filter(row=>requested.has(row.source));
}
