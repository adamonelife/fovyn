import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {activityWindow,projectActivities,type ActivityFact} from './activityProjection';
import {goalSourceProgressRecords} from './goalSourceProgress';
import {weeklyDefaults,weeklyTotal} from './weeklyDomain';
import type {GoalRule} from './goalsDomain';
import {expandPlannedActivities,resolveOccurrenceChanges,type PlannedActivity,type PlannedOccurrenceRow} from './plannedActivityDomain';
import {conflictsFor,intersectsDate,plannedBlock,potentialOpenings,scheduleTargets,type TimeBlock} from './planningScheduleDomain';
import {compatiblePlannedActual} from './plannedActivityReconciliation';
import {matchPlanForActual,type CompletedActivity} from './planningCompletion';
// Reconciliation's pure predicates are tested here. SQL fixture below uses
// explicit local PGlite only, never the browser's configured Supabase client.
vi.mock('./supabase',()=>({supabase:{}}));

/** Actual V2.6 SQL is replayed into a standalone synthetic PGlite database.
 * Existing Planning and Weekly/Reading SQL is real; other domain foundations
 * are narrow representative scaffolds, not a hosted backend certification. */
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333';
const existingGoal='44444444-4444-4444-8444-444444444444',existingTask='55555555-5555-4555-8555-555555555555';
const day='2026-12-05',zone='Asia/Makassar';
const fixtureId=(suffix:number)=>`66666666-6666-4666-8666-${String(suffix).padStart(12,'0')}`;
const readingRoute=JSON.stringify(['weekly','weekly_activity_entries',null,'reading','duration','min',null]);
const gymRoute=JSON.stringify(['training',null,null,'gym','specialized','sessions',null]);
const migration='supabase/migrations/20261204150000_v26_planned_activity_schedules.sql';
let db:any;

async function scoped(owner:string,context:'real'|'test',sql:string,parameters:unknown[]=[],role:'authenticated'|'anon'='authenticated'){
 await db.exec(`begin; set local role ${role}`);
 try{
  await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.headers',$2,true)",[owner,JSON.stringify({'x-fovyn-data-context':context})]);
  const result=await db.query(sql,parameters);await db.exec('commit');return result.rows as any[];
 }catch(error){await db.exec('rollback');throw error;}
}
const read=(sql:string,params:unknown[]=[])=>scoped(A,'real',sql,params);
async function fingerprint(){
 const result=await db.query('select to_jsonb(g) as goal,to_jsonb(t) as task from public.goals g join public.tasks t on g.id=t.goal_id where g.id=$1 and t.id=$2',[existingGoal,existingTask]);
 return createHash('sha256').update(JSON.stringify(result.rows)).digest('hex');
}
async function createIntent(id:string,opts:{owner?:string;context?:'real'|'test';category?:string;route?:string;unit?:string;amount?:number;start?:string;recurrence?:string;weekdays?:number[];end?:string|null}={}){
 const owner=opts.owner??A,context=opts.context??'real',category=opts.category??'reading',recurrence=opts.recurrence??'none';
 return scoped(owner,context,`insert into public.planned_activities(id,owner_id,is_test,category_key,option_key,route_identity,label,amount,unit,starts_on,start_time,duration_minutes,recurrence,weekdays,ends_on)
 values($1,$2,$3,$4,$4,$5,$6,$7,$8,$9,'09:00',45,$10,$11::integer[],$12) returning id,owner_id,is_test`,[id,owner,context==='test',category,opts.route??readingRoute,`Synthetic ${category}`,opts.amount??45,opts.unit??'min',opts.start??day,recurrence,opts.weekdays??[],opts.end??null]);
}
async function addOccurrence(id:string,original=day,scheduled=original,status='planned',actualSource:string|null=null,actualId:string|null=null){
 return read(`insert into public.planned_activity_occurrences(activity_id,occurrence_on,owner_id,is_test,scheduled_on,start_time,duration_minutes,status,actual_source,actual_id) values($1,$2,$3,false,$4,'09:00',45,$5,$6,$7) returning activity_id,occurrence_on,scheduled_on,status,actual_source,actual_id`,[id,original,A,scheduled,status,actualSource,actualId]);
}
async function sourceFacts():Promise<ActivityFact[]>{
 const entries=await read(`select id,owner_id,category_key,amount::float8,book_id,medium,deleted_at,to_char(occurred_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') occurred_at from weekly_activity_entries where deleted_at is null`);
 const training=await read('select id,owner_id,performed_on::text,session_type,duration_min::float8,workout_type from training_sessions');
 return projectActivities({weekly_activity_entries:entries,training_sessions:training},activityWindow('2026-11-30','2026-12-07',zone));
}
const sum=(facts:ActivityFact[],field:'readingMinutes'|'trainingCount')=>facts.reduce((n,f)=>n+(f.measurements[field]??0),0);
function progress(facts:ActivityFact[],field:'readingMinutes'|'trainingCount'){
 const rule:GoalRule={id:'synthetic-rule',measurement_type:field==='readingMinutes'?'duration':'count',unit_key:field==='readingMinutes'?'min':'count',custom_unit:null,target_operator:'minimum',target_min:4,target_max:null,period:'week',aggregation:'sum',effective_from:'2026-11-30',effective_to:null};
 return goalSourceProgressRecords({progress_metric:field,progress_category_key:null,progress_currency:null},rule,facts).reduce((n,r)=>n+r.value,0);
}

const intent=(id:number,fields:Partial<PlannedActivity>={}):PlannedActivity=>({
 id:fixtureId(id),owner_id:A,is_test:false,category_key:'reading',option_key:'reading',route_identity:readingRoute,label:'Synthetic reading',amount:45,unit:'min',starts_on:day,start_time:'09:00',duration_minutes:45,recurrence:'none',weekdays:[],ends_on:null,created_at:'2026-12-04T08:00Z',updated_at:'2026-12-04T08:00Z',...fields,
});
const occurrenceRow=(activity:PlannedActivity,fields:Partial<PlannedOccurrenceRow>={}):PlannedOccurrenceRow=>({activity_id:activity.id,owner_id:A,is_test:false,occurrence_on:activity.starts_on,scheduled_on:activity.starts_on,start_time:activity.start_time,duration_minutes:activity.duration_minutes,status:'planned',actual_source:null,actual_id:null,created_at:activity.created_at,updated_at:activity.updated_at,...fields});
describe('V2.6 deterministic planning, actual progress separation and availability',()=>{
 it('projects daily, weekly, and selected weekdays without writing future occurrence rows',()=>{
  const daily=intent(101,{recurrence:'daily',starts_on:'2026-12-01'}),weekly=intent(102,{recurrence:'weekly',starts_on:'2026-11-28'}),weekdays=intent(103,{recurrence:'weekdays',weekdays:[1,3,5],starts_on:'2026-11-30'});
  const rows:PlannedOccurrenceRow[]=[];const week=expandPlannedActivities([daily,weekly,weekdays],rows,'2026-11-30','2026-12-07');
  expect(week.filter(o=>o.activity.id===daily.id).map(o=>o.date)).toEqual(['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06']);
  expect(week.filter(o=>o.activity.id===weekly.id).map(o=>o.date)).toEqual([day]);
  expect(week.filter(o=>o.activity.id===weekdays.id).map(o=>o.date)).toEqual(['2026-11-30','2026-12-02','2026-12-04']);
  expect(rows).toEqual([]);expect(week.every(o=>o.status==='planned'&&o.actualId===null)).toBe(true);
  expect(()=>expandPlannedActivities([daily],rows,'2026-01-01','2027-01-01')).toThrow();
 });
 it('remains consistent across week navigation after moving a single daily occurrence',()=>{
  const activity=intent(104,{recurrence:'daily',starts_on:'2026-12-01'}),override=occurrenceRow(activity,{occurrence_on:day,scheduled_on:'2026-12-08',start_time:'12:15'});
  const oldWeek=expandPlannedActivities([activity],[override],'2026-11-30','2026-12-07');
  const nextWeek=expandPlannedActivities([activity],[override],'2026-12-07','2026-12-14');
  expect(oldWeek.map(o=>o.date)).not.toContain(day);expect(oldWeek.map(o=>o.date)).toContain('2026-12-06');
  expect(nextWeek.find(o=>o.occurrenceOn===day)).toMatchObject({date:'2026-12-08',startTime:'12:15',key:`${activity.id}:${day}`});
  expect(nextWeek.filter(o=>o.date==='2026-12-08')).toHaveLength(2); // normal occurrence plus moved original
  expect(activity.start_time).toBe('09:00');expect(activity.starts_on).toBe('2026-12-01');
 });
 it('rejects a false completion and keeps completed/scheduled/remaining quantities separate',()=>{
  const a=intent(105,{amount:90}),b=intent(106,{amount:60}),c=intent(107,{amount:45}),d=intent(108,{amount:90});
  const rows=[occurrenceRow(b,{status:'completed',actual_source:'weekly_activity_entries',actual_id:fixtureId(109)}),occurrenceRow(c,{status:'skipped'}),occurrenceRow(d,{status:'cancelled'})];
  const items=expandPlannedActivities([a,b,c,d],rows,'2026-11-30','2026-12-07');
  expect(()=>resolveOccurrenceChanges(items.find(x=>x.activity.id===a.id)!,{status:'completed'})).toThrow();
  const actual=[{id:fixtureId(109),category_key:'reading',amount:60,occurred_at:'2026-12-05T01:00Z',book_id:null,medium:'reading' as const}];
  const reading=scheduleTargets([weeklyDefaults.find(x=>x.key==='reading')!],actual,[],[],items,'2026-11-30','2026-12-07',zone)[0];
  expect(reading).toMatchObject({completed:1,scheduled:1.5,unscheduled:4.5});
  const onlyPlanned=scheduleTargets([weeklyDefaults.find(x=>x.key==='reading')!],[],[],[],items,'2026-11-30','2026-12-07',zone)[0];
  expect(onlyPlanned.completed).toBe(0);expect(onlyPlanned.scheduled).toBe(1.5);
 });
 it('uses actual busy intervals, does not double count overlapping meetings, and treats missing coverage as unknown',()=>{
  const blocks:TimeBlock[]=[{key:'busy1',title:'One',startAt:'2026-12-05T01:00Z',endAt:'2026-12-05T03:00Z',busy:true},{key:'busy2',title:'Two',startAt:'2026-12-05T02:00Z',endAt:'2026-12-05T04:00Z',busy:true},{key:'free',title:'Transparent',startAt:'2026-12-05T04:00Z',endAt:'2026-12-05T05:00Z',busy:false}];
  const slot=plannedBlock(expandPlannedActivities([intent(110)],[],day,'2026-12-06')[0],zone)!;
  expect(slot.startAt).toBe('2026-12-05T01:00:00.000Z');expect(conflictsFor(slot,blocks).map(x=>x.key)).toEqual(['busy1']);
  expect(intersectsDate({startAt:'2026-12-04T15:00Z',endAt:'2026-12-04T17:00Z'},day,zone)).toBe(true);
  const now=new Date('2026-12-04T12:00Z');
  expect(potentialOpenings(day,zone,blocks,false,now)).toEqual({known:false,minutes:0,slots:[]});
  const known=potentialOpenings(day,zone,blocks,true,now);expect(known.known).toBe(true);expect(known.minutes).toBe(720); // 15 hours minus union (3 hours)
  const allDay={key:'day',title:'Unavailable',startAt:'2026-12-04T16:00Z',endAt:'2026-12-05T16:00Z',busy:true};
  expect(potentialOpenings(day,zone,[allDay],true,now)).toEqual({known:true,minutes:0,slots:[]});
 });
 it('never fabricates a timed DST-gap commitment',()=>{
  const activity=intent(111,{starts_on:'2026-03-08',start_time:'02:30'});
  expect(plannedBlock(expandPlannedActivities([activity],[],'2026-03-08','2026-03-09')[0],'America/New_York')).toBeNull();
 });
 it('recognizes stale linked Reading and Training records without rewriting them',()=>{
  const reading=intent(112),readingId=fixtureId(113),gym=intent(114,{category_key:'gym',option_key:'gym',route_identity:gymRoute,amount:1,unit:'sessions'}),gymId=fixtureId(115);
  const a=expandPlannedActivities([reading],[occurrenceRow(reading,{status:'completed',actual_source:'weekly_activity_entries',actual_id:readingId})],day,'2026-12-06')[0];
  const b=expandPlannedActivities([gym],[occurrenceRow(gym,{status:'completed',actual_source:'training_sessions',actual_id:gymId})],day,'2026-12-06')[0];
  const actualReading={id:readingId,category_key:'reading',occurred_at:'2026-12-04T16:00Z',deleted_at:null};
  expect(compatiblePlannedActual(a,actualReading,zone)).toBe(true);
  expect(compatiblePlannedActual(a,{...actualReading,occurred_at:'2026-12-04T15:59Z'},zone)).toBe(false);
  expect(compatiblePlannedActual(a,{...actualReading,deleted_at:'2026-12-06T00:00Z'},zone)).toBe(false);
  expect(compatiblePlannedActual(a,undefined,zone)).toBe(false);
  expect(compatiblePlannedActual(b,{id:gymId,performed_on:day,session_type:'normal'},zone)).toBe(true);
  expect(compatiblePlannedActual(b,{id:gymId,performed_on:day,session_type:'rehab'},zone)).toBe(false);
  expect(a.status).toBe('completed');expect(a.actualId).toBe(readingId); // pure, only the verifier determines display status
 });
 it('matches one compatible same-day actual conservatively and exposes ambiguous/retry choices',()=>{
  const a=intent(116),b=intent(117,{start_time:'09:30'}),[first,second]=expandPlannedActivities([a,b],[],day,'2026-12-06');
  const actual:CompletedActivity={source:'weekly_activity_entries',id:fixtureId(118),date:day,categoryKey:'reading',routeIdentity:readingRoute,occurredAt:'2026-12-05T01:25Z',timeZone:zone,amount:45,unit:'min'};
  expect(matchPlanForActual([first],actual).kind).toBe('ready');
  expect(matchPlanForActual([first,second],actual)).toMatchObject({kind:'choice',candidates:[first,second]});
  expect(matchPlanForActual([first],{...actual,amount:5}).kind).toBe('choice');
  expect(matchPlanForActual([first],{...actual,amount:undefined,occurredAt:undefined}).kind).toBe('choice');
  expect(matchPlanForActual([first],{...actual,amount:5},{key:first.key})).toMatchObject({kind:'ready',occurrence:first});
  expect(matchPlanForActual([first],{...actual,date:'2026-12-06'},{key:first.key}).kind).toBe('unavailable');
  const linked={...first,status:'completed' as const,actualSource:actual.source,actualId:actual.id};
  expect(matchPlanForActual([linked,second],actual)).toMatchObject({kind:'linked',occurrence:linked});
  expect(matchPlanForActual([linked,second],actual,{key:second.key}).kind).toBe('unavailable');
 });
});

describe.skipIf(!process.env.FOVYN_PGLITE_MODULE_PATH)('V2.6 scheduling SQL and authoritative activity compatibility',()=>{
 let originalFingerprint:string;
 beforeAll(async()=>{
  const {PGlite}=await import(pathToFileURL(process.env.FOVYN_PGLITE_MODULE_PATH!).href);db=new PGlite();
  await db.exec(readFileSync('scripts/planning-test-schema.sql','utf8'));
  await db.exec(`create role service_role bypassrls; grant usage on schema public to service_role; alter table profiles add column timezone text not null default 'Asia/Makassar'; alter table profiles enable row level security; grant select on profiles to authenticated; create policy scoped_profiles on profiles for select to authenticated using(id=auth.uid());`);
  for(const name of ['20261029062303_fovyn_shared_planning_foundations.sql','20261029065757_fovyn_planning_persistence.sql','20261119020000_weekly_reading.sql'])await db.exec(readFileSync(`supabase/migrations/${name}`,'utf8'));
  await db.exec(`create table training_sessions(id uuid primary key,owner_id uuid not null,is_test boolean not null default false,performed_on date not null,session_type text not null,duration_min numeric,workout_type text,source_payload jsonb);
  create table cardio_entries(id uuid primary key,owner_id uuid not null,is_test boolean not null default false,tracker_id uuid,activity text,performed_on date,duration_min numeric,occurred_at timestamptz,deleted_at timestamptz);
  create table hobby_entries(id uuid primary key,owner_id uuid not null,is_test boolean not null default false,hobby_id uuid,amount numeric,unit text,occurred_at timestamptz,deleted_at timestamptz);
  create table tracking_records(id uuid primary key,owner_id uuid not null,is_test boolean not null default false,tracker_id uuid,value numeric,occurred_at timestamptz,deleted_at timestamptz,occurrence_status text);
  create table hobbies(id uuid primary key,owner_id uuid not null,is_test boolean not null default false,name text,measure_type text,unit text,archived_at timestamptz);
  create table trackers(id uuid primary key,owner_id uuid not null,is_test boolean not null default false,name text,module text,measurement_type text,unit_key text,custom_unit text,status text);
  do $$declare t text;begin foreach t in array array['training_sessions','cardio_entries','hobby_entries','tracking_records','hobbies','trackers'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  execute format('create policy scoped on public.%I to authenticated using(owner_id=auth.uid() and is_test=(private.active_data_context()=''test'')) with check(owner_id=auth.uid() and is_test=(private.active_data_context()=''test''))',t);
  execute format('create trigger test_provenance before insert or update of is_test on public.%I for each row execute function private.apply_test_provenance()',t);
  end loop;end$$;`);
  await read(`insert into goals(id,owner_id,title) values($1,$2,'Existing synthetic goal')`,[existingGoal,A]);
  await read(`insert into tasks(id,owner_id,goal_id,title,status,scheduled_on,scheduled_time) values($1,$2,$3,'Existing synthetic task','todo','2026-12-04','13:00')`,[existingTask,A,existingGoal]);
  originalFingerprint=await fingerprint();
  await db.exec(readFileSync(migration,'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261204071502_v26_calendar_google.sql','utf8'));
 },30000);
 afterAll(async()=>{await db?.close()});

 it('preserves the existing goal/task rows and old My Plan RPC after additive migration',async()=>{
  expect(await fingerprint()).toBe(originalFingerprint);
  const plan=(await read('select public.load_my_plan() as plan'))[0].plan;
  expect(plan.goals.map((g:any)=>g.id)).toEqual([existingGoal]);expect(plan.tasks.map((t:any)=>t.id)).toEqual([existingTask]);
  expect(await read('select id from planned_activities')).toHaveLength(0);
 });
 it('separates owner/context and denies anonymous schedule access',async()=>{
  const a=fixtureId(1),b=fixtureId(2),test=fixtureId(3),ordinary=fixtureId(4);
  expect(await createIntent(a)).toEqual([{id:a,owner_id:A,is_test:false}]);
  expect(await createIntent(b,{owner:B})).toEqual([{id:b,owner_id:B,is_test:false}]);
  expect(await createIntent(test,{context:'test'})).toEqual([{id:test,owner_id:A,is_test:true}]);
  expect(await createIntent(ordinary,{owner:C})).toEqual([{id:ordinary,owner_id:C,is_test:false}]);
  expect((await read('select id from planned_activities')).map(x=>x.id)).toEqual([a]);
  expect((await scoped(B,'real','select id from planned_activities')).map(x=>x.id)).toEqual([b]);
  expect((await scoped(A,'test','select id from planned_activities')).map(x=>x.id)).toEqual([test]);
  expect((await scoped(C,'test','select id from planned_activities')).map(x=>x.id)).toEqual([ordinary]);
  expect(await scoped(B,'real',"update planned_activities set label='Foreign write' where id=$1 returning id",[a])).toHaveLength(0);
  await expect(scoped(A,'real','update planned_activities set is_test=true where id=$1',[a])).rejects.toThrow();
  await expect(scoped(B,'real',`insert into planned_activity_occurrences(activity_id,occurrence_on,owner_id,is_test,scheduled_on,status) values($1,$2,$3,false,$2,'planned')`,[a,day,B])).rejects.toThrow();
  await expect(scoped('','real','select id from planned_activities',[],'anon')).rejects.toThrow();
  await expect(scoped('','real','select activity_id from planned_activity_occurrences',[],'anon')).rejects.toThrow();
 });
 it('keeps OAuth state and encrypted credential columns inaccessible to all browser roles',async()=>{
  // Dummy ciphertext is synthetic; never load provider credentials or an actual account.
  await db.exec('begin; set local role service_role;');
  try{
   await db.query(`insert into public.calendar_google_connections(owner_id,environment,generation,status,refresh_ciphertext) values($1,'alpha',$2,'connected','Synthetic opaque ciphertext')`,[A,fixtureId(5)]);
   await db.exec('commit');
  }catch(error){await db.exec('rollback');throw error;}
  expect((await db.query(`select relrowsecurity from pg_class where oid='public.calendar_google_connections'::regclass`)).rows[0].relrowsecurity).toBe(true);
  await expect(scoped(A,'real','select refresh_ciphertext from calendar_google_connections')).rejects.toThrow();
  await expect(scoped(B,'real','select owner_id from calendar_google_connections')).rejects.toThrow();
  await expect(scoped(A,'test',`update calendar_google_connections set refresh_ciphertext='Synthetic changed'`)).rejects.toThrow();
  await expect(scoped('','real','select flow_state_hash from calendar_google_connections',[],'anon')).rejects.toThrow();
  expect(await fingerprint()).toBe(originalFingerprint);
 });
 it('keeps a recurring reschedule sparse; blocks inconsistent or duplicate occurrence identities',async()=>{
  const series=fixtureId(10);await createIntent(series,{recurrence:'daily',start:'2026-12-01'});
  expect(await read('select activity_id from planned_activity_occurrences where activity_id=$1',[series])).toHaveLength(0);
  await addOccurrence(series,'2026-12-05','2026-12-08');
  expect(await read('select activity_id,occurrence_on::text,scheduled_on::text from planned_activity_occurrences where activity_id=$1',[series])).toEqual([{activity_id:series,occurrence_on:'2026-12-05',scheduled_on:'2026-12-08'}]);
  expect(await read('select starts_on::text,recurrence from planned_activities where id=$1',[series])).toEqual([{starts_on:'2026-12-01',recurrence:'daily'}]);
  await expect(addOccurrence(series,'2026-11-30')).rejects.toThrow();
  await expect(addOccurrence(series,'2026-12-05')).rejects.toThrow();
  const single=fixtureId(11);await createIntent(single);
  await expect(addOccurrence(single,'2026-12-06')).rejects.toThrow();
 });
 it('never contributes planned/in-progress/skipped/cancelled Reading or Gym to completed totals',async()=>{
  const reading=fixtureId(20),gym=fixtureId(21);await createIntent(reading);await createIntent(gym,{category:'gym',route:gymRoute,amount:1,unit:'sessions'});
  await addOccurrence(reading,day,day,'in_progress');await addOccurrence(gym,day,day,'planned');
  let facts=await sourceFacts();expect(facts).toHaveLength(0);expect(progress(facts,'readingMinutes')).toBe(0);expect(progress(facts,'trainingCount')).toBe(0);
  await read(`update planned_activity_occurrences set status='skipped' where activity_id=$1`,[reading]);await read(`update planned_activity_occurrences set status='cancelled' where activity_id=$1`,[gym]);
  facts=await sourceFacts();expect(sum(facts,'readingMinutes')).toBe(0);expect(sum(facts,'trainingCount')).toBe(0);
  expect(weeklyTotal(weeklyDefaults.find(x=>x.key==='gym')!,[],[],[],zone)).toBe(0);expect(weeklyTotal(weeklyDefaults.find(x=>x.key==='reading')!,[],[],[],zone)).toBe(0);
  await expect(addOccurrence(fixtureId(1),day,day,'completed')).rejects.toThrow();
 });
 it('links Reading and saved Training records at most once; derives progress only from original records',async()=>{
  const reading=fixtureId(30),anotherReading=fixtureId(31),gym=fixtureId(32),readingActual=fixtureId(33),gymActual=fixtureId(34);
  await createIntent(reading);await createIntent(anotherReading);await createIntent(gym,{category:'gym',route:gymRoute,amount:1,unit:'sessions'});
  // Saturday midnight in Bali is Friday 16:00 UTC; actual date uses account timezone.
  await read(`insert into weekly_activity_entries(id,category_key,amount,occurred_at) values($1,'reading',45,'2026-12-04T16:00Z')`,[readingActual]);
  await read(`insert into training_sessions(id,owner_id,performed_on,session_type,duration_min,workout_type) values($1,$2,$3,'normal',45,'Workout')`,[gymActual,A,day]);
  await addOccurrence(reading,day,day,'completed','weekly_activity_entries',readingActual);
  await addOccurrence(gym,day,day,'completed','training_sessions',gymActual);
  await expect(addOccurrence(anotherReading,day,day,'completed','weekly_activity_entries',readingActual)).rejects.toThrow();
  await expect(read(`update planned_activity_occurrences set scheduled_on='2026-12-06' where activity_id=$1`,[reading])).rejects.toThrow();
  await expect(read(`update planned_activity_occurrences set status='planned',actual_source=null,actual_id=null where activity_id=$1`,[reading])).rejects.toThrow();
  const facts=await sourceFacts();expect(facts.map(x=>x.identity)).toEqual(expect.arrayContaining([`weekly_activity_entries:${readingActual}`,`training_sessions:${gymActual}`]));expect(facts).toHaveLength(2);
  expect(sum(facts,'readingMinutes')).toBe(45);expect(sum(facts,'trainingCount')).toBe(1);expect(progress(facts,'readingMinutes')).toBe(45);expect(progress(facts,'trainingCount')).toBe(1);
  expect(facts.find(x=>x.sourceId===readingActual)?.dateKey).toBe(day);
  const entries=await read(`select id,category_key,amount::float8,occurred_at::text,book_id,medium from weekly_activity_entries where deleted_at is null`);
  const training=await read('select id,performed_on::text,session_type,duration_min::float8 from training_sessions');
  expect(weeklyTotal(weeklyDefaults.find(x=>x.key==='reading')!,entries,training,[],zone)).toBe(.75);expect(weeklyTotal(weeklyDefaults.find(x=>x.key==='gym')!,entries,training,[],zone)).toBe(1);
  // Historical correction after the link remains a correction of the original row.
  await read('update weekly_activity_entries set amount=30 where id=$1',[readingActual]);
  expect(progress(await sourceFacts(),'readingMinutes')).toBe(30);
  await read('update weekly_activity_entries set deleted_at=now() where id=$1',[readingActual]);
  expect(progress(await sourceFacts(),'readingMinutes')).toBe(0);expect(progress(await sourceFacts(),'trainingCount')).toBe(1);
  expect(await read(`update planned_activity_occurrences set status='planned',actual_source=null,actual_id=null where activity_id=$1 returning status,actual_id`,[reading])).toEqual([{status:'planned',actual_id:null}]);
  expect(await fingerprint()).toBe(originalFingerprint);
 });
 it('refuses nonexistent and foreign-context actual completion links',async()=>{
  const intent=fixtureId(40),foreign=fixtureId(41),test=fixtureId(42);await createIntent(intent);
  await scoped(B,'real',`insert into weekly_activity_entries(id,category_key,amount,occurred_at) values($1,'reading',45,'2026-12-05T01:00Z')`,[foreign]);
  await scoped(A,'test',`insert into weekly_activity_entries(id,category_key,amount,occurred_at) values($1,'reading',45,'2026-12-05T01:00Z')`,[test]);
  for(const id of [fixtureId(999),foreign,test])await expect(addOccurrence(intent,day,day,'completed','weekly_activity_entries',id)).rejects.toThrow();
  expect(await read('select actual_id from planned_activity_occurrences where activity_id=$1',[intent])).toHaveLength(0);
 });
 it('refuses same-owner invalid category/date or incomplete tracked activity',async()=>{
  const reading=fixtureId(50),pianoActual=fixtureId(51),wrongDate=fixtureId(52);await createIntent(reading);
  await read(`insert into weekly_activity_entries(id,category_key,amount,occurred_at) values($1,'piano',45,'2026-12-05T01:00Z'),($2,'reading',45,'2026-12-05T16:00Z')`,[pianoActual,wrongDate]);
  for(const id of [pianoActual,wrongDate])await expect(addOccurrence(reading,day,day,'completed','weekly_activity_entries',id)).rejects.toThrow();
  const tracked=fixtureId(53),trackerId=fixtureId(54),trackedActual=fixtureId(55),route=JSON.stringify(['tracker','tracking_records',trackerId,'learning','duration','min','min']);
  await createIntent(tracked,{category:'learning',route});
  await read(`insert into trackers(id,owner_id,is_test,name,module,measurement_type,unit_key,status) values($1,$2,false,'Learning','metrics','duration','min','active')`,[trackerId,A]);
  await read(`insert into tracking_records(id,owner_id,is_test,tracker_id,value,occurred_at,occurrence_status) values($1,$2,false,$3,45,'2026-12-05T00:00Z','skipped')`,[trackedActual,A,trackerId]);
  await expect(addOccurrence(tracked,day,day,'completed','tracking_records',trackedActual)).rejects.toThrow();
 });
 it('preserves real and foreign schedules during explicit synthetic Test Mode cleanup',async()=>{
  const real=fixtureId(60),test=fixtureId(61),otherTest=fixtureId(62);await createIntent(real);await createIntent(test,{context:'test'});await createIntent(otherTest,{owner:B,context:'test'});
  await scoped(A,'test',`insert into planned_activity_occurrences(activity_id,occurrence_on,owner_id,is_test,scheduled_on,status) values($1,$2,$3,true,$2,'planned')`,[test,day,A]);
  await expect(scoped(C,'real',`select public.clear_my_test_data('planning')`)).rejects.toThrow();
  expect(await read('delete from planned_activities where id=$1 returning id',[real])).toHaveLength(0);
  await scoped(A,'test',`select public.clear_my_test_data('planning')`);
  expect(await scoped(A,'test','select id from planned_activities')).toHaveLength(0);
  expect(await scoped(A,'test','select activity_id from planned_activity_occurrences')).toHaveLength(0);
  expect(await scoped(B,'test','select id from planned_activities where id=$1',[otherTest])).toEqual([{id:otherTest}]);
  expect(await read('select id from planned_activities where id=$1',[real])).toEqual([{id:real}]);
  expect(await fingerprint()).toBe(originalFingerprint);
 });
});
