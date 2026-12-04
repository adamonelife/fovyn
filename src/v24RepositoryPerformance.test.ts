import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

type Row=Record<string,unknown>;
const db=vi.hoisted(()=>({rows:{} as Record<string,Record<string,unknown>[]>,calls:[] as {table:string;filters:Record<string,unknown>;returned:number}[]}));
vi.mock('./supabase',()=>({supabase:{
 auth:{getUser:async()=>({data:{user:{id:'owner'}},error:null})},
 from(table:string){
  let rows=[...(db.rows[table]??[])],range:[number,number]|undefined,limit:number|undefined,one=false,head=false;
  const filters:Record<string,unknown>={},sorts:{key:string;ascending:boolean}[]=[];
  const match=(key:string,value:unknown,predicate:(a:unknown,b:unknown)=>boolean,operator:string)=>{filters[`${operator}:${key}`]=value;rows=rows.filter(row=>predicate(row[key],value));return chain;};
  const compare=(a:unknown,b:unknown)=>String(a??'').localeCompare(String(b??''));
  const chain={
   select:(_fields:string,options?:{head?:boolean})=>{head=!!options?.head;return chain;},
   eq:(key:string,value:unknown)=>match(key,value,(a,b)=>a===b,'eq'),
   neq:(key:string,value:unknown)=>match(key,value,(a,b)=>a!==b,'neq'),
   is:(key:string,value:unknown)=>match(key,value,(a,b)=>(a??null)===(b??null),'is'),
   in:(key:string,values:unknown[])=>match(key,values,a=>values.includes(a),'in'),
   gte:(key:string,value:unknown)=>match(key,value,(a,b)=>compare(a,b)>=0,'gte'),
   gt:(key:string,value:unknown)=>match(key,value,(a,b)=>compare(a,b)>0,'gt'),
   lt:(key:string,value:unknown)=>match(key,value,(a,b)=>compare(a,b)<0,'lt'),
   lte:(key:string,value:unknown)=>match(key,value,(a,b)=>compare(a,b)<=0,'lte'),
   or:()=>chain,
   limit:(value:number)=>{limit=value;return chain;},
   range:(from:number,to:number)=>{range=[from,to];return chain;},
   order:(key:string,options?:{ascending?:boolean})=>{sorts.push({key,ascending:options?.ascending!==false});return chain;},
   single:()=>{one=true;return chain;},maybeSingle:()=>{one=true;return chain;},
   then(resolve:(result:unknown)=>void){
    rows.sort((a,b)=>{for(const order of sorts){const n=compare(a[order.key],b[order.key]);if(n)return order.ascending?n:-n;}return 0;});
    const count=rows.length,selected=range?rows.slice(range[0],range[1]+1):limit!==undefined?rows.slice(0,limit):rows;
    db.calls.push({table,filters,returned:selected.length});resolve({data:head?null:one?selected[0]??null:selected,error:null,count});
   }
  };return chain;
 },rpc:async()=>({data:null,error:null})
}}));
import {loadHome,loadTodaySummary} from './homeRepository';
import {loadWeek,loadReadingOverviewBooks} from './weeklyRepository';
import {loadNutrition} from './nutritionRepository';
import {latestWorkoutRows} from './trainingRepository';
import {latestForExercise} from './trainingEngine';
import {loadHistory} from './historyRepository';

const row=(id:string,extra:Row={}):Row=>({id,owner_id:'owner',...extra});
const calls=(table:string)=>db.calls.filter(c=>c.table===table);
describe('V2.4 bounded repository reads (synthetic, no network)',()=>{
 beforeEach(()=>{db.rows={};db.calls=[];vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-04T03:00:00Z'));});
 afterEach(()=>vi.useRealTimers());
 it('renders a complete Today summary in ten bounded reads without archived work or duplicated nutrition',async()=>{
  db.rows.health_daily_summaries=[row('health',{local_date:'2026-12-04',actual_steps:1200,cycling_equivalent_steps:300})];
  db.rows.sleep_entries=[row('manual',{bedtime:'2026-12-03T15:00:00Z',wake_time:'2026-12-03T21:00:00Z'})];
  db.rows.health_sleep_sessions=[row('auto',{sleep_date:'2026-12-04',started_at:'2026-12-03T15:00:00Z',ended_at:'2026-12-03T21:00:00Z',duration_minutes:360})];
  db.rows.nutrition_entries=[row('meal',{occurred_at:'2026-12-04T01:00:00Z',name:'Food',calories:400,protein_g:30,carbs_g:40,fat_g:10,fibre_g:5})];
  db.rows.training_sessions=[row('workout',{performed_on:'2026-12-04',duration_min:45,session_type:'normal',workout_type:'Push'})];
  db.rows.weekly_activity_entries=[row('reading',{category_key:'reading',amount:30,occurred_at:'2026-12-04T01:00:00Z'})];
  const result=await loadTodaySummary('owner','Asia/Makassar');
  expect(result).toMatchObject({date:'2026-12-04',steps:1200,cyclingEquivalentSteps:300,activityEquivalentSteps:1500,sleepMinutes:360,calories:400,proteinGrams:30,nutritionEntries:1,workouts:1,workoutMinutes:45});
  expect(calls('nutrition_entries')).toHaveLength(1);expect(db.calls).toHaveLength(10);
  expect(db.calls.every(c=>c.filters['eq:owner_id']==='owner')).toBe(true);
  expect(result.weekly.categories.find(c=>c.key==='gym')?.actual).toBe(1);
 });
 it('keeps unknown health and nutrition measurements unknown on an empty day',async()=>{
  expect(await loadTodaySummary('owner','Asia/Makassar')).toMatchObject({steps:null,cyclingEquivalentSteps:null,activityEquivalentSteps:null,sleepMinutes:null,calories:null,proteinGrams:null,nutritionEntries:0});
 });
 it('retains non-Forest Today data without retrieving archived historical progression metadata',async()=>{
  db.rows.profiles=[row('owner',{timezone:'Asia/Makassar',week_starts_on:1,first_name:'Fixture',onboarding_completed_at:'2026-01-01'})];
  db.rows.goals=[row('goal',{title:'Read',status:'active',presentation_priority:'primary',created_at:'2026-11-30T00:00:00Z',starts_on:'2026-11-30',forest_stage:2,progress_metric:'readingMinutes',progress_category_key:'reading',progress_currency:null})];
  const result=await loadHome();
  expect(result.profile.timezone).toBe('Asia/Makassar');expect(result.goals).toHaveLength(1);
  for(const table of ['forest_test_overrides','goal_dormancy_periods','goal_evaluation_periods','goal_contributions'])expect(calls(table)).toHaveLength(0);
  expect(calls('profiles')).toHaveLength(1);
  expect(db.calls).toHaveLength(15);
 });
 it('paginates a busy week instead of silently losing records at the server cap',async()=>{
  db.rows.weekly_activity_entries=Array.from({length:1201},(_,n)=>row(String(n).padStart(4,'0'),{category_key:'reading',amount:1,occurred_at:'2026-12-04T01:00:00Z'}));
  const result=await loadWeek('owner','2026-11-30','Asia/Makassar');
  expect(result.entries).toHaveLength(1201);expect(calls('weekly_activity_entries').map(c=>c.returned)).toEqual([400,400,400,1]);
 });
 it('reads a historic nutrition day beyond the old 300-entry recent cap and includes previous day and exact source',async()=>{
  db.rows.nutrition_entries=[...Array.from({length:330},(_,n)=>row(`recent-${n}`,{occurred_at:'2026-12-04T01:00:00Z',calories:100})),...Array.from({length:410},(_,n)=>row(`old-${n}`,{occurred_at:'2026-07-31T20:00:00Z',calories:2})),row('previous',{occurred_at:'2026-07-30T20:00:00Z',calories:300,meal_type:'breakfast'}),row('linked-old',{occurred_at:'2026-01-01T02:00:00Z',calories:200})];
  db.rows.nutrition_entry_goals=[row('link-old',{nutrition_entry_id:'old-1',goal_id:'g'}),row('link-unrelated',{nutrition_entry_id:'recent-0',goal_id:'not-loaded'})];
  const result=await loadNutrition({date:'2026-08-01',timezone:'Asia/Makassar',entryId:'linked-old'});
  expect(result.entries.filter(e=>e.id.startsWith('old-'))).toHaveLength(410);
  expect(result.entries.filter(e=>e.id.startsWith('recent-'))).toHaveLength(30);
  expect(result.entries.find(e=>e.id==='old-1')?.goalIds).toEqual(['g']);
  expect(result.entries.some(e=>e.id==='previous')).toBe(true);expect(result.entries.some(e=>e.id==='linked-old')).toBe(true);
  expect(calls('nutrition_entry_goals').every(c=>Array.isArray(c.filters['in:nutrition_entry_id'])&&(c.filters['in:nutrition_entry_id'] as unknown[]).length<=100)).toBe(true);
 });
 it('reads currently-reading and referenced history books instead of the full library',async()=>{
  db.rows.reading_books=[row('current',{status:'reading',title:'Current'}),row('history',{status:'completed',title:'Older'}),...Array.from({length:893},(_,n)=>row('unneeded'+n,{status:'want',title:'Reference'+n}))];
  expect((await loadReadingOverviewBooks('owner',['history'])).map(b=>b.id)).toEqual(['current','history']);
  expect(calls('reading_books').map(c=>c.returned)).toEqual([1,1]);
 });
 it('keeps full requested Log history without fetching archived tree events',async()=>{
  db.rows.profiles=[row('owner',{timezone:'Asia/Makassar'})];
  db.rows.nutrition_entries=Array.from({length:1201},(_,n)=>row(String(n),{name:'Food',meal_type:'breakfast',occurred_at:'2026-12-04T03:00:00Z',calories:1,protein_g:1,carbs_g:1,fat_g:1,fibre_g:1}));
  const result=await loadHistory(30,{includeGrowth:false});
  expect(result.items.filter(item=>item.kind==='nutrition')).toHaveLength(1201);
  expect(calls('nutrition_entries').map(c=>c.returned)).toEqual([400,400,400,1]);expect(calls('goal_events')).toHaveLength(0);
  expect(calls('nutrition_entry_goals')[0].filters['gte:nutrition_entries.occurred_at']).toBeTypeOf('string');
 });
 it('uses precisely the prior progression comparator but reduces the set read candidates',()=>{
  const sessions=Array.from({length:1200},(_,n)=>({id:`s${n}`,legacy_session_id:n,performed_on:'2026-12-01'}));
  const entries=sessions.map((s,n)=>({id:`r${n}`,session_id:s.id,exercise_id:'profile'}));
  const rows=latestWorkoutRows(sessions,entries,new Map([['profile','exercise']]));
  const baseline=latestForExercise(sessions.map(s=>({sessionId:String(s.legacy_session_id),exerciseId:'exercise',date:s.performed_on,sets:[]})),'exercise');
  expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject(baseline!);expect(rows[0].rowId).toBe('r1199');
 });
});
