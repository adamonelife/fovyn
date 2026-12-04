import {beforeEach,describe,expect,it,vi} from 'vitest';
import {createPlannedActivity,savePlannedOccurrence} from './plannedActivityRepository';
import {plannedOccurrence,type PlannedActivityInput} from './plannedActivityDomain';

const fixture=vi.hoisted(()=>({owner:'11111111-1111-4111-8111-111111111111',viewer:'',tables:{} as Record<string,Array<Record<string,unknown>>>,writes:0,revision:0}));
vi.mock('./supabase',()=>({supabase:{auth:{getUser:async()=>({data:{user:{id:fixture.viewer}},error:null})},from:(table:string)=>{
 const filters:Array<[string,unknown]>=[];let operation='read',payload:Record<string,unknown>={},onConflict='id';
 const query={select:()=>query,eq:(key:string,value:unknown)=>{filters.push([key,value]);return query},upsert:(body:Record<string,unknown>,options:{onConflict:string})=>{operation='insert';payload=body;onConflict=options.onConflict;return query},update:(body:Record<string,unknown>)=>{operation='update';payload=body;return query},maybeSingle:async()=>{
  const rows=fixture.tables[table]??(fixture.tables[table]=[]),match=(row:Record<string,unknown>)=>filters.every(([key,value])=>row[key]===value);
  if(operation==='insert'){
   if(rows.some(row=>onConflict.split(',').every(key=>row[key]===payload[key])))return{data:null,error:null};
   const time=new Date(Date.UTC(2026,11,4,0,0,fixture.revision++)).toISOString(),row={...payload,created_at:time,updated_at:time};rows.push(row);fixture.writes++;return{data:{...row},error:null};
  }
  const row=rows.find(match);if(!row)return{data:null,error:null};if(operation==='update'){Object.assign(row,payload,{updated_at:new Date(Date.UTC(2026,11,4,0,0,fixture.revision++)).toISOString()});fixture.writes++}return{data:{...row},error:null};
 }};return query;
}}}));

const id='a1111111-1111-4111-8111-111111111111';
const reading:PlannedActivityInput={id,category_key:'reading',option_key:'reading',route_identity:JSON.stringify(['weekly','weekly_activity_entries',null,'reading','duration','min',null]),label:'Reading',amount:45,unit:'min',starts_on:'2026-12-05',start_time:'08:00',duration_minutes:45,recurrence:'weekly',weekdays:[],ends_on:null};

describe('planned activity repository stable persistence',()=>{
 beforeEach(()=>{fixture.viewer=fixture.owner;fixture.tables={};fixture.revision=0;fixture.writes=0});
 it('reuses the exact create identity without overwriting or inserting a second activity',async()=>{
  const first=await createPlannedActivity(fixture.owner,false,reading),retry=await createPlannedActivity(fixture.owner,false,reading);
  expect(retry).toEqual(first);expect(fixture.writes).toBe(1);
  await expect(createPlannedActivity(fixture.owner,false,{...reading,amount:30})).rejects.toThrow('different or updated activity');
  expect(fixture.tables.planned_activities[0].amount).toBe(45);expect(fixture.writes).toBe(1);
 });
 it('uses a stable occurrence key for rescheduling and rejects stale conflicting changes',async()=>{
  const activity=await createPlannedActivity(fixture.owner,false,reading),original=plannedOccurrence(activity,reading.starts_on);
  const moved=await savePlannedOccurrence(fixture.owner,false,original,{date:'2026-12-06',startTime:'10:30'});
  expect(moved).toMatchObject({key:original.key,occurrenceOn:original.occurrenceOn,date:'2026-12-06',startTime:'10:30',status:'planned'});
  expect(await savePlannedOccurrence(fixture.owner,false,original,{date:'2026-12-06',startTime:'10:30'})).toEqual(moved);
  const skipped=await savePlannedOccurrence(fixture.owner,false,moved,{status:'skipped'});
  await expect(savePlannedOccurrence(fixture.owner,false,moved,{status:'cancelled'})).rejects.toThrow('changed elsewhere');
  expect(await savePlannedOccurrence(fixture.owner,false,moved,{status:'skipped'})).toEqual(skipped);
  expect(fixture.tables.planned_activity_occurrences).toHaveLength(1);expect(fixture.writes).toBe(3);
 });
 it('blocks another authenticated identity before any schedule write',async()=>{
  fixture.viewer='22222222-2222-4222-8222-222222222222';
  await expect(createPlannedActivity(fixture.owner,false,reading)).rejects.toThrow('sign-in changed');
  expect(fixture.writes).toBe(0);
 });
});
