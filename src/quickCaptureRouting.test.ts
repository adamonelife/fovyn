import {describe,expect,it,vi} from 'vitest';
import {activityWindow,projectActivities} from './activityProjection';
import {goalSourceProgressRecords} from './goalSourceProgress';
import type {GoalRule} from './goalsDomain';
import {weeklyDefaults,type WeeklyCategory} from './weeklyDomain';
import type {Hobby} from './hobbiesRepository';
import type {Tracker} from './trackerRepository';
vi.mock('./supabase',()=>({supabase:{}}));
import {buildQuickCaptureOptions,capturePayload,captureStoredAmount,quickCaptureRouteIdentity,type QuickCaptureOption} from './quickCaptureRouting';

const date='2026-12-04',owner='fixture-owner',stamp='2026-12-04T02:30:00.000Z',id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',zone='Asia/Makassar';
const hobby=(id:string,name:string,measure_type:Hobby['measure_type']='duration',unit='min'):Hobby=>({id,name,measure_type,unit,notes:null,category:null,project_name:null});
const tracker=(id:string,name:string,overrides:Partial<Tracker>={}):Tracker=>({id,name,module:'metrics',unit_key:'min',custom_unit:null,measurement_type:'duration',status:'active',metric_record_cardinality:'multiple_per_day',icon_key:'activity',area_key:'health',subcategory_id:null,metric_summary_mode:'sum',metric_summary_period:'week',created_at:stamp,schedule:null,recordCount:0,recentCount:0,lastRecordedAt:null,recordDates:[],relatedGoals:[],...overrides} as unknown as Tracker);
const options=(hobbies:Hobby[]=[],trackers:Tracker[]=[],categories:WeeklyCategory[]=weeklyDefaults)=>buildQuickCaptureOptions([{effective_week:'2026-11-30',categories}],date,hobbies,trackers);
const find=(list:QuickCaptureOption[],key:string)=>{const option=list.find(o=>o.key===key);if(!option)throw new Error(`Missing ${key}`);return option};
const input=(option:QuickCaptureOption,amount=30)=>({option,amount,occurredAt:stamp,clientId:id,timeZone:zone});

describe('Quick Capture routes are canonical and deterministic',()=>{
 it('has supported built-in activities without introducing new weekly targets',()=>{
  const list=options();
  for(const key of ['reading','piano','social','learning','personal_projects','hobbies_leisure','ps5','nads'])expect(find(list,key).source).toBe('weekly_activity_entries');
  for(const key of ['exercise','walking','cycling'])expect(find(list,key).source).toBe('cardio_entries');
  expect(find(list,'mobility')).toMatchObject({route:'rehab',source:'training_sessions',measurement:'count',defaultAmount:1});
  expect(find(list,'gym').route).toBe('training');expect(find(list,'nutrition').route).toBe('nutrition');
  expect(weeklyDefaults.map(c=>c.key)).toEqual(['gym','mobility','reading','piano','social','ps5','nads']);
 });
 it('prioritises actual source definitions and converts canonical quantities without duplicate weekly entries',()=>{
  const list=options([hobby('piano','Piano','duration','hours'),hobby('project','Personal project','duration','h')],[tracker('walk','Walking',{module:'activity'})]);
  const piano=find(list,'piano');expect(piano).toMatchObject({route:'hobby',sourceDefinitionId:'piano',measurement:'duration',unit:'min'});
  expect(captureStoredAmount(piano,45)).toBe(.75);
  expect(list.filter(x=>x.sourceDefinitionId==='piano')).toHaveLength(1);
  expect(find(list,'personal_projects')).toMatchObject({route:'hobby',sourceDefinitionId:'project'});
  expect(find(list,'walking')).toMatchObject({route:'activity',sourceDefinitionId:'walk'});
  expect(capturePayload(input(piano,45),owner,false,stamp,date)).toMatchObject({id,owner_id:owner,is_test:false,hobby_id:'piano',amount:.75,unit:'hours',occurred_at:stamp});
 });
 it('fails closed on ambiguous inferred sources and missing explicit bindings',()=>{
  const duplicate=options([hobby('a','Piano'),hobby('b','Piano')]);
  expect(duplicate.find(x=>x.key==='piano')).toBeUndefined();expect(find(duplicate,'hobby:a').sourceDefinitionId).toBe('a');expect(find(duplicate,'hobby:b').sourceDefinitionId).toBe('b');
  const custom:WeeklyCategory={key:'private-study',name:'Study',kind:'time',target:1,maximum:4,unit:'hours',sourceBinding:{source:'hobby_entries',id:'gone'}};
  const missing=options([hobby('unrelated','Study')],[],[...weeklyDefaults,custom]);
  expect(missing.find(x=>x.key==='private-study')).toBeUndefined();expect(find(missing,'hobby:unrelated').sourceDefinitionId).toBe('unrelated');
 });
 it('respects a linked one-per-day tracker and never creates a second daily counter',()=>{
  const daily=tracker('daily','Piano',{metric_record_cardinality:'one_per_day'});
  const linked={...weeklyDefaults[3],sourceBinding:{source:'tracking_records' as const,id:daily.id}};
  const list=options([], [daily], [linked]);
  expect(find(list,'piano')).toMatchObject({route:'module',sourceDefinitionId:'daily',measurement:'specialized'});
 });
 it('keeps dedicated Reading and Rehab sources even if name aliases exist in old configurations',()=>{
  const list=options([hobby('old-read','Reading'),hobby('old-rehab','Rehab','count','sessions')],[tracker('legacy-read','Reading')]);
  expect(list.filter(x=>x.categoryKey==='reading')).toHaveLength(1);expect(find(list,'reading').route).toBe('weekly');
  expect(list.filter(x=>x.categoryKey==='mobility')).toHaveLength(1);expect(find(list,'mobility').route).toBe('rehab');
  expect(capturePayload(input(find(list,'mobility'),1),owner,false,stamp,date)).toEqual({id,owner_id:owner,is_test:false,performed_on:date,workout_type:'Mobility / Rehab',variant:'Custom',session_type:'rehab',duration_min:null,notes:'',source_payload:{source:'quick_capture_v25'}});
 });
 it('uses cardio for configured physical duration and distance remains separate from step/calorie data',()=>{
  const walking:WeeklyCategory={key:'walking',name:'Walking',kind:'time',target:2,maximum:5,unit:'hours'};
  const option=find(options([],[],[...weeklyDefaults,walking]),'walking');expect(option.route).toBe('activity');
  const payload=capturePayload({...input(option),distanceKm:2.2},owner,true,stamp,date);
  expect(payload).toMatchObject({performed_on:date,distance_km:2.2,watch_calories:null,owner_id:owner,is_test:true,duration_min:30});
  expect(payload).not.toHaveProperty('cycling_equivalent_steps');expect(payload).not.toHaveProperty('actual_steps');
 });
 it('route identity changes with the authoritative binding but not display names',()=>{
  const a=find(options([hobby('a','Piano')]),'piano'),b=find(options([hobby('b','Piano')]),'piano');
  expect(quickCaptureRouteIdentity({...a,label:'Different label'})).toBe(quickCaptureRouteIdentity(a));
  expect(quickCaptureRouteIdentity(a)).not.toBe(quickCaptureRouteIdentity(b));
 });
});

describe('Quick Capture projections retain explicit historical source identities',()=>{
 it('derives duration for general activities even when no weekly target exists',()=>{
  const facts=projectActivities({weekly_activity_entries:['learning','personal_projects','hobbies_leisure'].map((category_key,i)=>({id:`g${i}`,owner_id:owner,category_key,occurred_at:stamp,amount:45}))},activityWindow(date,'2026-12-05',zone));
  expect(facts.map(f=>f.measurements.durationMinutes)).toEqual([45,45,45]);
  expect(facts.map(f=>f.unit)).toEqual(['min','min','min']);expect(facts).toHaveLength(3);
 });
 it('uses an explicit source binding from the activity date, not the latest definition or matching title',()=>{
  const custom:WeeklyCategory={key:'custom-study',name:'Study',target:2,maximum:4,unit:'hours',kind:'time',sourceBinding:{source:'hobby_entries',id:'a'}};
  const facts=projectActivities({weekly_goal_versions:[{effective_week:'2026-11-30',categories:[custom]},{effective_week:'2026-12-07',categories:[{...custom,sourceBinding:{source:'hobby_entries',id:'b'}}]}],hobbies:[hobby('a','Study'),hobby('b','Study')],hobby_entries:[{id:'old',owner_id:owner,hobby_id:'a',amount:30,unit:'min',occurred_at:stamp},{id:'unlinked',owner_id:owner,hobby_id:'b',amount:60,unit:'min',occurred_at:stamp}]},activityWindow(date,'2026-12-05',zone));
  expect(facts.find(f=>f.sourceId==='old')?.weeklyCategoryKeys).toEqual(['custom-study']);
  expect(facts.find(f=>f.sourceId==='unlinked')?.weeklyCategoryKeys).toBeUndefined();
  const rule={id:'r',measurement_type:'duration',unit_key:'min',custom_unit:null,target_operator:'minimum',target_min:120,target_max:null,period:'week',aggregation:'sum',effective_from:'2026-11-30',effective_to:null} as GoalRule;
  const records=goalSourceProgressRecords({progress_metric:'durationMinutes',progress_category_key:'custom-study',progress_currency:null},rule,facts);
  expect(records).toEqual([expect.objectContaining({source_id:'old',source_type:'hobby_entries',value:30})]);
 });
});
