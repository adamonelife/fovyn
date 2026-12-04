import {beforeEach,describe,expect,it,vi} from 'vitest';
import {activityWindow} from './activityProjection';
const mock=vi.hoisted(()=>({calls:[] as {table:string;filters:Record<string,unknown>;range?:[number,number]}[],rows:{} as Record<string,Record<string,unknown>[]>}));
vi.mock('./supabase',()=>({supabase:{from(table:string){
  const entry:{table:string;filters:Record<string,unknown>;range?:[number,number]}={table,filters:{}};mock.calls.push(entry);
  const chain={select:()=>chain,eq:(column:string,value:unknown)=>{entry.filters[`eq:${column}`]=value;return chain;},is:(column:string,value:unknown)=>{entry.filters[`is:${column}`]=value;return chain;},gte:(column:string,value:unknown)=>{entry.filters[`gte:${column}`]=value;return chain;},gt:(column:string,value:unknown)=>{entry.filters[`gt:${column}`]=value;return chain;},lt:(column:string,value:unknown)=>{entry.filters[`lt:${column}`]=value;return chain;},lte:(column:string,value:unknown)=>{entry.filters[`lte:${column}`]=value;return chain;},in:()=>chain,or:()=>chain,order:()=>chain,limit:()=>chain,range:(from:number,to:number)=>{entry.range=[from,to];return chain;},then(resolve:(v:unknown)=>void){resolve({data:entry.range?(mock.rows[table]??[]).slice(entry.range[0],entry.range[1]+1):(mock.rows[table]??[]),error:null});}};
  return chain;
}}}));
import {collectActivityPages,loadActivityProjection} from './activityProjectionRepository';

describe('bounded, owner-scoped activity reads',()=>{
  beforeEach(()=>{mock.calls.length=0;mock.rows={};});
  it('follows all pages rather than truncating a goal at a server cap',async()=>{
    const fixture=Array.from({length:801},(_,i)=>({id:String(i)}));
    const pages:number[]=[];const rows=await collectActivityPages(async(from,to)=>{pages.push(from);return{data:fixture.slice(from,to+1),error:null}});
    expect(pages).toEqual([0,400,800]);expect(rows).toHaveLength(801);
  });
  it('stops on a failed page, never reports partial totals as complete',async()=>{
    await expect(collectActivityPages(async()=>({data:[],error:{message:'offline'}}))).rejects.toThrow('offline');
  });
  it('queries only requested sources and required reconciliation dependencies',async()=>{
    const owner='owner';mock.rows.health_exercise_sessions=[{owner_id:owner,id:'hc',started_at:'2026-12-08T00:00:00Z',ended_at:'2026-12-08T01:00:00Z',local_date:'2026-12-08',exercise_type:70,duration_minutes:60}];
    mock.rows.training_sessions=[{owner_id:owner,id:'t',performed_on:'2026-12-08',duration_min:60}];
    const window=activityWindow('2026-12-07','2026-12-14','Asia/Makassar');
    const rows=await loadActivityProjection(owner,window,['health_exercise_sessions']);
    expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({source:'health_exercise_sessions',possibleDuplicate:true,measurements:{}});
    expect(mock.calls.map(c=>c.table).sort()).toEqual(['cardio_entries','health_exercise_sessions','training_sessions']);
    expect(mock.calls.every(c=>c.filters['eq:owner_id']===owner)).toBe(true);
    expect(mock.calls.find(c=>c.table==='training_sessions')?.filters).toMatchObject({'gte:performed_on':'2026-12-07','lt:performed_on':'2026-12-14'});
    expect(mock.calls.find(c=>c.table==='health_exercise_sessions')?.filters).toMatchObject({'gte:started_at':window.startAt,'lt:started_at':window.endAt,'is:deleted_at':null});
  });
  it('rejects a wrongly scoped response even if RLS is assumed by the caller',async()=>{
    mock.rows.nutrition_entries=[{id:'other',owner_id:'other-owner',occurred_at:'2026-12-08T00:00:00Z',calories:500}];
    await expect(loadActivityProjection('owner',activityWindow('2026-12-07','2026-12-14','Asia/Makassar'),['nutrition_entries'])).rejects.toThrow('ownership');
  });
});
