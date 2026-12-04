import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {GoalRule} from './goalsDomain';
import type {ActivityFact,ActivityMeasure} from './activityProjection';

/** Entirely synthetic, RLS-like fixture. Exercise the actual production
 * routing, source repositories and downstream reads; no network or real data.
 * The existing PGlite integration tests cover actual historical RLS policies. */
type Row=Record<string,any>;
const db=vi.hoisted(()=>({owner:'owner-a',isTest:false,rows:{} as Record<string,Row[]>,calls:[] as {table:string;op:string;filters:Record<string,unknown>}[]}));
vi.mock('./supabase',()=>({supabase:{
 auth:{getUser:async()=>({data:{user:{id:db.owner}},error:null})},
 from(table:string){
  const rows=()=>db.rows[table]??(db.rows[table]=[]),filters:Record<string,unknown>={},predicates:((r:Row)=>boolean)[]=[],sorts:{field:string;asc:boolean}[]=[];
  const visible=(r:Row)=>(r.owner_id==null||r.owner_id===db.owner)&&(r.is_test==null||r.is_test===db.isTest);
  let op='select',payload:Row|Row[]|undefined,one='none',range:[number,number]|undefined,limit:number|undefined,ignoreDuplicates=false;
  const add=(name:string,field:string,value:unknown,fn:(a:any,b:any)=>boolean)=>{filters[`${name}:${field}`]=value;predicates.push(r=>fn(r[field],value));return chain};
  const compare=(a:any,b:any)=>String(a??'').localeCompare(String(b??''));
  const chain={
   select:()=>chain,
   insert:(value:Row|Row[])=>{op='insert';payload=value;return chain},
   upsert:(value:Row|Row[],options?:{ignoreDuplicates?:boolean})=>{op='upsert';payload=value;ignoreDuplicates=!!options?.ignoreDuplicates;return chain},
   update:(value:Row)=>{op='update';payload=value;return chain},
   delete:()=>{op='delete';return chain},
   eq:(k:string,v:unknown)=>add('eq',k,v,(a,b)=>a===b||(k==='source_payload'&&JSON.stringify(a)===b)),neq:(k:string,v:unknown)=>add('neq',k,v,(a,b)=>a!==b),
   is:(k:string,v:unknown)=>add('is',k,v,(a,b)=>(a??null)===(b??null)),in:(k:string,v:unknown[])=>add('in',k,v,(a,b)=>b.includes(a)),
   gte:(k:string,v:unknown)=>add('gte',k,v,(a,b)=>compare(a,b)>=0),gt:(k:string,v:unknown)=>add('gt',k,v,(a,b)=>compare(a,b)>0),
   lt:(k:string,v:unknown)=>add('lt',k,v,(a,b)=>compare(a,b)<0),lte:(k:string,v:unknown)=>add('lte',k,v,(a,b)=>compare(a,b)<=0),
   // The fixture's only date-containing OR expressions are the existing
   // timestamp-aware cardio history windows. All cardio rows have occurred_at.
   or:(expression:string)=>{filters['or']=expression;const lo=/occurred_at\.gte\.([^,)]*)/.exec(expression)?.[1],hi=/occurred_at\.lt\.([^,)]*)/.exec(expression)?.[1];if(lo)predicates.push(r=>String(r.occurred_at)>=lo);if(hi)predicates.push(r=>String(r.occurred_at)<hi);return chain},
   order:(field:string,options?:{ascending?:boolean})=>{sorts.push({field,asc:options?.ascending!==false});return chain},
   range:(from:number,to:number)=>{range=[from,to];return chain},limit:(n:number)=>{limit=n;return chain},
   single:()=>{one='single';return chain},maybeSingle:()=>{one='maybe';return chain},
   then(resolve:(result:unknown)=>void){
    const matched=rows().filter(r=>visible(r)&&predicates.every(fn=>fn(r)));let result=[...matched];let error:null|{message:string}=null;
    if(op==='insert'||op==='upsert'){
      result=[];
      for(const item of Array.isArray(payload)?payload:[payload!]){
        const row={...item,owner_id:item.owner_id??db.owner,is_test:item.is_test??db.isTest,id:item.id??`fixture-${table}-${rows().length+1}`};
        if(row.owner_id!==db.owner||row.is_test!==db.isTest){error={message:'Fixture row is not owned by the active context'};break;}
        const previous=rows().find(r=>r.id===row.id);
        if(previous){if(ignoreDuplicates)continue;if(op!=='upsert'||!visible(previous)){error={message:'Duplicate identity'};break;}Object.assign(previous,row);result.push(previous);}
        else{rows().push(row);result.push(row);}
      }
    }else if(op==='update'){
      if(payload&&(!('owner_id'in payload)||payload.owner_id===db.owner)&&(!('is_test'in payload)||payload.is_test===db.isTest))result.forEach(r=>Object.assign(r,payload));else error={message:'Fixture scope mutation denied'};
    }else if(op==='delete')db.rows[table]=rows().filter(r=>!matched.includes(r));
    result.sort((a,b)=>{for(const sort of sorts){const n=compare(a[sort.field],b[sort.field]);if(n)return sort.asc?n:-n;}return 0});
    if(range)result=result.slice(range[0],range[1]+1);if(limit!=null)result=result.slice(0,limit);
    if(one==='single'&&result.length!==1)error??={message:'Expected one result'};
    db.calls.push({table,op,filters});resolve({data:error?null:one!=='none'?result[0]??null:result,error,count:result.length});
   }
  };return chain;
 },rpc:async()=>({data:null,error:null})
}}));
import {loadQuickCaptureOptions,saveQuickCapture,undoQuickCapture,checkQuickCaptureOverlap,type QuickCaptureOption} from './quickCaptureRouting';
import {loadWeek,saveWeeklyEntry} from './weeklyRepository';
import {loadReadingHistory,loadReadingWeekMinutes} from './readingSessionsRepository';
import {weeklyDefaults,weeklyTotal,type WeeklyCategory} from './weeklyDomain';
import {activityWindow} from './activityProjection';
import {loadActivityProjection} from './activityProjectionRepository';
import {loadHistory} from './historyRepository';
import {goalSourceProgressRecords,type GoalSourceMetric} from './goalSourceProgress';
import {goalProgress} from './goalsDomain';
import {deriveGoalRecords,type GoalRow,type RuleRow} from './goalsRepository';
import {loadHobbies} from './hobbiesRepository';
import {loadActivities} from './activityRepository';
import {loadQuickCaptureRecents,matchQuickCaptureRecent,recentAmountForOption} from './quickCaptureRecents';
import {saveWorkout,reviewHistoricalWorkoutDuplicates,correctHistoricalWorkoutTime,type WorkoutSave} from './trainingRepository';

const owner='owner-a',other='owner-b',zone='Asia/Makassar',day='2026-12-04',week='2026-11-30',occurredAt='2026-12-04T03:00:00.000Z';
const fixture=(id:string,extra:Row={},account=owner,isTest=false)=>({owner_id:account,is_test:isTest,id,...extra});
const sum=(facts:ActivityFact[],metric:ActivityMeasure)=>facts.reduce((total,fact)=>total+(fact.measurements[metric]??0),0);
const goalActual=(facts:ActivityFact[],metric:GoalSourceMetric,measurement:GoalRule['measurement_type'],unit:string,category:string|null=null)=>{
 const rule:GoalRule={id:'fixture-rule',measurement_type:measurement,unit_key:unit,custom_unit:null,target_operator:'minimum',target_min:3,target_max:null,period:'week',aggregation:'sum',effective_from:'2026-11-01',effective_to:null};
 return goalProgress(rule,goalSourceProgressRecords({progress_metric:metric,progress_category_key:category,progress_currency:null},rule,facts),new Date(occurredAt),1,'2026-11-01',null,zone).actual;
};
const idOf=(label:string)=>`12345678-1234-4123-8123-${[...label].reduce((n,c)=>(n*31n+BigInt(c.charCodeAt(0)))%281474976710656n,0n).toString(16).padStart(12,'0')}`;
const buildInput=(option:QuickCaptureOption,id:string,amount:number,time=occurredAt,extra:Record<string,unknown>={})=>({option,amount,occurredAt:time,clientId:id.includes('-1234-4123-')?id:idOf(id),timeZone:zone,...extra});
const findOption=(options:QuickCaptureOption[],category:string)=>{const option=options.find(c=>c.categoryKey===category&&c.measurement!=='specialized');if(!option)throw new Error(`Missing fixture capture option: ${category}`);return option};
const activeRows=(table:string)=>db.rows[table]?.filter(row=>row.owner_id===owner&&!row.is_test&&!row.deleted_at)??[];
const weekFacts=()=>loadActivityProjection(owner,activityWindow(week,'2026-12-07',zone));
const customCategory:WeeklyCategory={key:'custom-study',name:'Fixture Study',target:2,maximum:8,unit:'hours',kind:'time',sourceBinding:{source:'hobby_entries',id:'hobby-study'}};

describe('V2.5 Quick Capture cross-module contracts (synthetic backend, no personal data)',()=>{
 beforeEach(()=>{
  db.owner=owner;db.isTest=false;db.calls=[];
  db.rows={profiles:[{id:owner,timezone:zone,week_starts_on:1},{id:other,timezone:zone,week_starts_on:1}],
   weekly_goal_versions:[fixture('version',{effective_week:week,categories:[...weeklyDefaults,customCategory]})],
   hobbies:[fixture('hobby-piano',{name:'Piano',unit:'hours',measure_type:'duration'}),fixture('hobby-study',{name:'Fixture Study',unit:'min',measure_type:'duration'}),fixture('hobby-foreign',{name:'Fixture Study',unit:'min',measure_type:'duration'},other)],
   reading_books:[fixture('book-current',{title:'Synthetic current book',status:'reading'}),fixture('book-foreign',{title:'Synthetic unrelated book',status:'reading'},other)],
   weekly_activity_entries:[fixture('foreign',{category_key:'reading',amount:111,occurred_at:occurredAt},other),fixture('test',{category_key:'reading',amount:222,occurred_at:occurredAt},owner,true)],
   training_sessions:[],health_exercise_sessions:[],hobby_entries:[],cardio_entries:[],tracking_records:[],nutrition_entries:[]};
  vi.useFakeTimers();vi.setSystemTime(new Date(occurredAt));vi.stubGlobal('window',new EventTarget());
  vi.stubGlobal('sessionStorage',{getItem:(k:string)=>k==='fovyn-data-context'&&db.isTest?'test':null});
 });
 afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
 it('records one Reading session visible in history, Log, Weekly and goal progress; retries do not change its identity',async()=>{
  db.calls=[];const reading=findOption(await loadQuickCaptureOptions(owner,false,day),'reading'),input=buildInput(reading,'reading-1',30,occurredAt,{bookId:'book-current',medium:'reading'});
  expect(db.calls).toHaveLength(3);db.calls=[];
  const saved=await saveQuickCapture(owner,false,input);expect(db.calls).toHaveLength(3);expect(db.calls.filter(c=>c.op!=='select')).toHaveLength(1);db.calls=[];
  const retry=await saveQuickCapture(owner,false,input);expect(db.calls).toHaveLength(1);expect(db.calls[0].op).toBe('select');expect(retry).toMatchObject({id:saved.id,reused:true,canUndo:false});
  expect(saved.source).toBe('weekly_activity_entries');expect(saved.id).toBe(idOf('reading-1'));
  expect(activeRows('weekly_activity_entries')).toEqual([expect.objectContaining({id:saved.id,category_key:'reading',amount:30,book_id:'book-current'})]);
  expect((await loadReadingHistory(owner,false)).entries.map(e=>e.id)).toEqual([saved.id]);
  expect(await loadReadingWeekMinutes(owner,false,zone)).toBe(30);
  const weekly=await loadWeek(owner,week,zone),category=weeklyDefaults.find(c=>c.key==='reading')!;
  expect(weeklyTotal(category,weekly.entries,weekly.training,weekly.existing,zone)).toBe(.5);
  expect((await loadHistory(30,{includeGrowth:false})).items.filter(x=>x.kind==='reading').map(x=>x.id)).toEqual([saved.id]);
  expect(goalActual(await weekFacts(),'readingMinutes','duration','min')).toBe(30);
  // Explicit repeat last is a new action, hence a fresh ID; unlike retry.
  await saveQuickCapture(owner,false,{...input,clientId:idOf('reading-repeat')});
  expect(await loadReadingWeekMinutes(owner,false,zone)).toBe(60);
  await saveWeeklyEntry(owner,false,{category_key:'reading',amount:45,occurred_at:occurredAt,book_id:'book-current',medium:'reading'},saved.id);
  expect(await loadReadingWeekMinutes(owner,false,zone)).toBe(75);
  const afterEditRetry=await saveQuickCapture(owner,false,input);expect(afterEditRetry).toMatchObject({id:saved.id,reused:true,canUndo:false});expect(await loadReadingWeekMinutes(owner,false,zone)).toBe(75);
  await undoQuickCapture(owner,false,saved);
  expect(await loadReadingWeekMinutes(owner,false,zone)).toBe(30);
  expect((await loadHistory(30,{includeGrowth:false})).items.filter(x=>x.kind==='reading').map(x=>x.id)).toEqual([idOf('reading-repeat')]);
 });
 it('routes piano and explicitly bound custom time through real hobby records, not duplicate weekly counters',async()=>{
  const options=await loadQuickCaptureOptions(owner,false,day),piano=findOption(options,'piano'),custom=findOption(options,'custom-study');
  const a=await saveQuickCapture(owner,false,buildInput(piano,'piano-1',45));
  const b=await saveQuickCapture(owner,false,buildInput(custom,'study-1',30));
  expect(a.source).toBe('hobby_entries');expect(b.source).toBe('hobby_entries');expect(activeRows('weekly_activity_entries')).toHaveLength(0);
  expect(activeRows('hobby_entries')).toEqual(expect.arrayContaining([expect.objectContaining({id:a.id,hobby_id:'hobby-piano',amount:.75,unit:'hours'}),expect.objectContaining({id:b.id,hobby_id:'hobby-study',amount:30,unit:'min'})]));
  const hobbies=await loadHobbies();expect(hobbies.entries.map(x=>x.id)).toEqual(expect.arrayContaining([a.id,b.id]));
  const weekly=await loadWeek(owner,week,zone);expect(weeklyTotal(weeklyDefaults.find(c=>c.key==='piano')!,weekly.entries,weekly.training,weekly.existing,zone)).toBe(.75);
  expect(weeklyTotal(customCategory,weekly.entries,weekly.training,weekly.existing,zone)).toBe(.5);
  expect(goalActual(await weekFacts(),'durationMinutes','duration','min','piano')).toBe(45);
  expect(goalActual(await weekFacts(),'durationMinutes','duration','min','hobby:hobby-study')).toBe(30);
  expect(goalActual(await weekFacts(),'durationMinutes','duration','min','custom-study')).toBe(30);
  const linkedGoal={id:'custom-goal',title:'Fixture target',description:null,area_key:'health',subcategory_id:null,status:'active',presentation_priority:'primary',goal_kind:'permanent',negotiability:'negotiable',starts_on:'2026-11-01',ends_on:null,created_at:occurredAt,forest_stage:1,progress_metric:'durationMinutes',progress_category_key:'custom-study',progress_currency:null,rule:{id:'rule-custom',goal_id:'custom-goal',measurement_type:'duration',unit_key:'min',custom_unit:null,target_operator:'minimum',target_min:60,target_max:null,period:'week',aggregation:'sum',effective_from:'2026-11-01',effective_to:null}} satisfies GoalRow&{rule:RuleRow};
  const derived=await deriveGoalRecords(owner,[linkedGoal],zone);expect(derived.get(linkedGoal.id)).toEqual([expect.objectContaining({source_type:'hobby_entries',source_id:b.id,value:30})]);
  expect((await loadHistory(30,{includeGrowth:false})).items.filter(x=>x.kind==='hobby').map(x=>x.id)).toEqual(expect.arrayContaining([a.id,b.id]));
 });
 it('records unbound social and learning without inventing a workout or silently dropping goal measurements',async()=>{
  const options=await loadQuickCaptureOptions(owner,false,day),social=findOption(options,'social'),learning=findOption(options,'learning');
  const event=await saveQuickCapture(owner,false,buildInput(social,'social-1',1));
  const study=await saveQuickCapture(owner,false,buildInput(learning,'learning-1',60));
  expect(activeRows('training_sessions')).toHaveLength(0);expect(activeRows('cardio_entries')).toHaveLength(0);
  const facts=await weekFacts();expect(facts.find(f=>f.sourceId===event.id)).toMatchObject({categoryKey:'social',measurements:{activityCount:1}});
  expect(goalActual(facts,'activityCount','count','count','social')).toBe(1);expect(goalActual(facts,'durationMinutes','duration','min','learning')).toBe(60);
  expect((await loadHistory(30,{includeGrowth:false})).items.map(x=>x.id)).toEqual(expect.arrayContaining([event.id,study.id]));
 });
 it('records one rehab session for mobility and leaves specialized workout/food options without placeholder data',async()=>{
  const options=await loadQuickCaptureOptions(owner,false,day),rehab=findOption(options,'mobility');
  expect(options.some(o=>o.route==='training'&&o.measurement==='specialized')).toBe(true);
  expect(options.some(o=>o.route==='nutrition'&&o.measurement==='specialized')).toBe(true);
  expect(activeRows('training_sessions')).toHaveLength(0);expect(activeRows('nutrition_entries')).toHaveLength(0);
  const input=buildInput(rehab,'rehab-1',1),saved=await saveQuickCapture(owner,false,input);await saveQuickCapture(owner,false,input);
  expect(saved.source).toBe('training_sessions');expect(activeRows('training_sessions')).toEqual([expect.objectContaining({id:saved.id,session_type:'rehab',performed_on:day})]);
  expect(activeRows('weekly_activity_entries')).toHaveLength(0);expect(activeRows('training_sets')).toHaveLength(0);
  const weekly=await loadWeek(owner,week,zone);expect(weeklyTotal(weeklyDefaults.find(c=>c.key==='mobility')!,weekly.entries,weekly.training,weekly.existing,zone)).toBe(1);
  expect(goalActual(await weekFacts(),'rehabCount','count','count')).toBe(1);
  expect((await loadHistory(30,{includeGrowth:false})).items.filter(x=>x.kind==='training').map(x=>x.id)).toEqual([saved.id]);
 });
 it('uses actual recent records for repeat defaults and keeps on-demand suggestion reads bounded',async()=>{
  const options=await loadQuickCaptureOptions(owner,false,day),reading=findOption(options,'reading');
  db.calls=[];expect(await loadQuickCaptureRecents(owner,false,zone)).toEqual([]);expect(db.calls).toHaveLength(5);
  const saved=await saveQuickCapture(owner,false,buildInput(reading,'reading-recent',45,occurredAt,{bookId:'book-current',medium:'audiobook'}));
  db.calls=[];const history=await loadQuickCaptureRecents(owner,false,zone);
  expect(history).toHaveLength(1);expect(history[0]).toMatchObject({categoryKey:'reading',amount:45,unit:'min',bookId:'book-current',medium:'audiobook'});
  expect(db.calls.length).toBeLessThanOrEqual(9);expect(db.calls.every(c=>c.op==='select'&&c.filters['eq:owner_id']===owner&&c.filters['eq:is_test']===false)).toBe(true);
  const matched=matchQuickCaptureRecent(history[0],options)!;expect(matched.key).toBe(reading.key);
  const copy=await saveQuickCapture(owner,false,buildInput(matched,'reading-new-identity',recentAmountForOption(history[0],matched)!,occurredAt,{bookId:history[0].bookId,medium:history[0].medium}));
  expect(copy.id).not.toBe(saved.id);expect(await loadReadingWeekMinutes(owner,false,zone)).toBe(90);
  expect((await loadQuickCaptureRecents(owner,false,zone))[0].uses).toBe(2);
 });
 it('assigns backdated local-Sunday and Monday-boundary activities to the correct historical week',async()=>{
  const reading=findOption(await loadQuickCaptureOptions(owner,false,day),'reading');
  await saveQuickCapture(owner,false,buildInput(reading,'sunday',15,'2026-11-29T15:59:00.000Z'));
  await saveQuickCapture(owner,false,buildInput(reading,'monday',45,'2026-11-29T16:00:00.000Z'));
  const old=await loadWeek(owner,'2026-11-23',zone),current=await loadWeek(owner,week,zone);
  expect(old.entries.map(e=>e.id)).toEqual([idOf('sunday')]);expect(current.entries.map(e=>e.id)).toEqual([idOf('monday')]);
  expect(sum(await weekFacts(),'readingMinutes')).toBe(45);expect(await loadReadingWeekMinutes(owner,false,zone)).toBe(45);
  expect((await loadHistory(30,{includeGrowth:false})).items.filter(x=>x.kind==='reading').map(x=>[x.id,x.dateKey])).toEqual([[idOf('monday'),'2026-11-30'],[idOf('sunday'),'2026-11-29']]);
 });
 it('fails closed if a backdated activity would use a different effective weekly binding',async()=>{
  db.rows.hobbies.push(fixture('hobby-old-study',{name:'Older project',unit:'min',measure_type:'duration'}));
  db.rows.weekly_goal_versions.push(fixture('prior-version',{effective_week:'2026-11-23',categories:[...weeklyDefaults,{...customCategory,sourceBinding:{source:'hobby_entries',id:'hobby-old-study'}}]}));
  const current=findOption(await loadQuickCaptureOptions(owner,false,day),'custom-study');
  const backdated='2026-11-29T12:00:00.000Z';
  await expect(saveQuickCapture(owner,false,buildInput(current,'wrong-binding',30,backdated))).rejects.toThrow(/configuration has changed/i);
  expect(activeRows('hobby_entries')).toHaveLength(0);
  const older=findOption(await loadQuickCaptureOptions(owner,false,'2026-11-29'),'custom-study');
  const saved=await saveQuickCapture(owner,false,buildInput(older,'historic-binding',30,backdated));
  expect(activeRows('hobby_entries')).toEqual([expect.objectContaining({id:saved.id,hobby_id:'hobby-old-study'})]);
  const historic=await loadWeek(owner,'2026-11-23',zone);expect(weeklyTotal({...customCategory,sourceBinding:{source:'hobby_entries',id:'hobby-old-study'}},historic.entries,historic.training,historic.existing,zone)).toBe(.5);
 });
 it('does not allow same client IDs to access another owner or context; verifies actual owner before saving',async()=>{
  const reading=findOption(await loadQuickCaptureOptions(owner,false,day),'reading');
  const untouched=JSON.stringify(db.rows.weekly_activity_entries);
  await expect(saveQuickCapture(other,false,buildInput(reading,'escape',30))).rejects.toThrow();
  await expect(saveQuickCapture(owner,true,buildInput(reading,'escape-context',30))).rejects.toThrow();
  await expect(saveQuickCapture(owner,false,buildInput(reading,'escape-book',30,occurredAt,{bookId:'book-foreign'}))).rejects.toThrow(/book/i);
  expect(JSON.stringify(db.rows.weekly_activity_entries)).toBe(untouched);
  const own=await saveQuickCapture(owner,false,buildInput(reading,'new-own',30));
  db.isTest=true;
  const ownTest=findOption(await loadQuickCaptureOptions(owner,true,day),'reading');
  await expect(saveQuickCapture(owner,true,buildInput(ownTest,own.id,60))).rejects.toThrow();
  expect((await loadReadingHistory(owner,true)).entries.map(e=>e.id)).toEqual(['test']);
  db.isTest=false;expect((await loadReadingHistory(owner,false)).entries.map(e=>e.id)).toEqual([own.id]);
 });
 it('reviews Health Connect overlap before writing and retains source attribution and imported corrections',async()=>{
  db.rows.health_exercise_sessions=[fixture('walking-hc',{source_record_id:'import-walking',exercise_label:'Walking',title:'Walking',started_at:'2026-12-04T02:55:00.000Z',ended_at:'2026-12-04T03:35:00.000Z',local_date:day,duration_minutes:40,active_duration_minutes:35,active_duration_source:'manual'}),fixture('foreign-hc',{source_record_id:'private',exercise_label:'Walking',started_at:occurredAt,ended_at:'2026-12-04T03:45:00.000Z',local_date:day},other)];
  db.rows.health_daily_summaries=[fixture('steps',{local_date:day,actual_steps:1000,cycling_equivalent_steps:5000})];
  const walk=findOption(await loadQuickCaptureOptions(owner,false,day),'walking'),input=buildInput(walk,'walk-manual',30,'2026-12-04T03:00:00.000Z',{distanceKm:2});
  const baseline=JSON.stringify([db.rows.health_exercise_sessions,db.rows.health_daily_summaries]);
  const candidates=await checkQuickCaptureOverlap(owner,false,input);expect(candidates).toHaveLength(1);
  await expect(saveQuickCapture(owner,false,input)).rejects.toThrow();expect(activeRows('cardio_entries')).toHaveLength(0);
  const result=await saveQuickCapture(owner,false,{...input,overlapConfirmed:true});
  expect(result.source).toBe('cardio_entries');expect((await loadActivities()).entries.map(x=>x.id)).toContain(result.id);
  expect(JSON.stringify([db.rows.health_exercise_sessions,db.rows.health_daily_summaries])).toBe(baseline);
  const facts=await weekFacts();expect(facts.find(f=>f.sourceId==='walking-hc')).toMatchObject({possibleDuplicate:true,corrected:true,externalSourceId:'import-walking'});expect(sum(facts,'measuredSteps')).toBe(1000);expect(sum(facts,'cyclingEquivalentSteps')).toBe(5000);
 });
 it('saves a synthetic four-week-old workout as one canonical actual record, preserving date, time, gym, variation and historical progress',async()=>{
  const date='2026-11-09';db.rows.training_exercises=[fixture('exercise-profile',{exercise_key:'fixture-press'})];
  const payload:WorkoutSave={date,type:'Manual',variant:'Custom',gymId:'fixture-gym',duration:50,historicalTime:{time:'06:30',timeZone:zone},historicalScope:{ownerId:owner,isTest:false},items:[{exerciseId:'fixture-press',exerciseName:'Fixture Incline Press',slotName:'Chest',sets:[{kg:'40',value:10},{kg:'50',value:8},{kg:'',value:6}]}]};
  expect(await reviewHistoricalWorkoutDuplicates(owner,false,date,payload.historicalTime!)).toEqual([]);
  const id=await saveWorkout(payload);
  expect(activeRows('training_sessions')).toEqual([expect.objectContaining({id,performed_on:date,gym_id:'fixture-gym',duration_min:50,source_payload:{source:'unified_forbair_v1',historical_time:'06:30',historical_timezone:zone}})]);
  expect(activeRows('training_session_exercises')).toEqual([expect.objectContaining({session_id:id,exercise_id:'exercise-profile'})]);
  expect(activeRows('training_sets').map(row=>[row.load_kg,row.target_value])).toEqual([[40,10],[50,8],[null,6]]);
  const historical=await loadActivityProjection(owner,activityWindow(date,'2026-11-16',zone));expect(historical.find(f=>f.sourceId===id)).toMatchObject({dateKey:date,occurredAt:'2026-11-08T22:30:00.000Z',timeKnown:true,measurements:{trainingCount:1,trainingDurationMinutes:50}});
  const historicWeek=await loadWeek(owner,date,zone),gym=weeklyDefaults.find(c=>c.key==='gym')!;expect(weeklyTotal(gym,historicWeek.entries,historicWeek.training,historicWeek.existing,zone)).toBe(1);
  const rule:GoalRule={id:'fixture-training-rule',measurement_type:'count',unit_key:'sessions',custom_unit:null,target_operator:'minimum',target_min:4,target_max:null,period:'week',aggregation:'sum',effective_from:'2026-11-01',effective_to:null};expect(goalProgress(rule,goalSourceProgressRecords({progress_metric:'trainingCount',progress_category_key:null,progress_currency:null},rule,historical),new Date('2026-11-12T01:00:00Z'),1,'2026-11-01',null,zone).actual).toBe(1);
  expect(sum(await weekFacts(),'trainingCount')).toBe(0);
  const log=(await loadHistory(30,{includeGrowth:false})).items.find(item=>item.id===id);expect(log).toMatchObject({dateKey:date,occurredAt:'2026-11-08T22:30:00.000Z',timeKnown:true});
  const beforeSets=JSON.stringify(db.rows.training_sets),beforeHealth=JSON.stringify(db.rows.health_exercise_sessions);await correctHistoricalWorkoutTime(id,date,'07:15');expect(activeRows('training_sessions')[0].source_payload).toMatchObject({historical_time:'07:15',historical_timezone:zone,source:'unified_forbair_v1'});expect(JSON.stringify(db.rows.training_sets)).toBe(beforeSets);expect(JSON.stringify(db.rows.health_exercise_sessions)).toBe(beforeHealth);
  await expect(correctHistoricalWorkoutTime(id,'2026-11-10','07:30')).rejects.toThrow(/changed/);
  expect((await loadHistory(30,{includeGrowth:false})).items.find(item=>item.id===id)).toMatchObject({dateKey:date,occurredAt:'2026-11-08T23:15:00.000Z'});
  await correctHistoricalWorkoutTime(id,date,'07:15','2026-11-16');expect(JSON.stringify(db.rows.training_sets)).toBe(beforeSets);expect(sum(await loadActivityProjection(owner,activityWindow(date,'2026-11-16',zone)),'trainingCount')).toBe(0);expect(sum(await loadActivityProjection(owner,activityWindow('2026-11-16','2026-11-23',zone)),'trainingCount')).toBe(1);
 });
 it('reviews existing workouts and strength imports read-only, excluding foreign/test/deleted records',async()=>{
  const date='2026-11-19';db.rows.training_sessions=[fixture('actual',{performed_on:date,workout_type:'Push',variant:'A'}),fixture('foreign',{performed_on:date},other),fixture('test',{performed_on:date},owner,true)];
  db.rows.health_exercise_sessions=[fixture('hc',{exercise_type:70,started_at:'2026-11-18T22:00:00.000Z',ended_at:'2026-11-18T23:00:00.000Z',distance_source:'manual'}),fixture('walk',{exercise_label:'Walking',started_at:'2026-11-18T22:00:00.000Z',ended_at:'2026-11-18T23:00:00.000Z'}),fixture('deleted',{exercise_type:70,started_at:'2026-11-18T22:00:00.000Z',ended_at:'2026-11-18T23:00:00.000Z',deleted_at:occurredAt})];
  const before=JSON.stringify(db.rows);const matches=await reviewHistoricalWorkoutDuplicates(owner,false,date,{time:'06:30',timeZone:zone});expect(matches.map(m=>m.id)).toEqual(['actual','hc']);expect(JSON.stringify(db.rows)).toBe(before);
  await expect(reviewHistoricalWorkoutDuplicates(other,false,date,{time:'06:30',timeZone:zone})).rejects.toThrow(/account/);
 });
 it('rejects unrecorded historical sets before a database write',async()=>{
  await expect(saveWorkout({date:'2026-11-19',type:'Manual',variant:'Custom',historicalTime:{time:'',timeZone:zone},historicalScope:{ownerId:owner,isTest:false},items:[{exerciseId:'fixture',exerciseName:'Fixture',slotName:'Chest',sets:[{kg:'',value:null}]}]})).rejects.toThrow(/actual sets/);expect(activeRows('training_sessions')).toHaveLength(0);
 });
});
