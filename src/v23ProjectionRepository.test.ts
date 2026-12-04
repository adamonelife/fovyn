import { describe, expect, it, vi, beforeEach } from 'vitest';
import { activityWindow } from './activityProjection';

type Call={table:string;ops:Array<[string,...unknown[]]>};
const db=vi.hoisted(()=>({calls:[] as Call[],data:{} as Record<string,Record<string,unknown>[]>}));
vi.mock('./supabase',()=>({supabase:{from(table:string){
  const call:Call={table,ops:[]};db.calls.push(call);
  let from=0,to=Number.MAX_SAFE_INTEGER;
  const builder:any={};
  for(const op of ['select','eq','is','in','gte','gt','lte','lt','or','order','limit','range']) builder[op]=(...args:unknown[])=>{
    call.ops.push([op,...args]); if(op==='range'){from=Number(args[0]);to=Number(args[1]);} return builder;
  };
  builder.then=(resolve:(value:unknown)=>unknown,reject:(error:unknown)=>unknown)=>Promise.resolve({data:(db.data[table]??[]).slice(from,to+1),error:null}).then(resolve,reject);
  return builder;
}}}));
import { loadActivityProjection } from './activityProjectionRepository';

describe('V2.3 shared projection query contract (mocked transport)',()=>{
  const owner='owner-fixture';
  const window=activityWindow('2026-11-30','2026-12-07','Asia/Makassar');
  beforeEach(()=>{db.calls.length=0;db.data={};});
  it('queries only requested sources and necessary reconciliation dependencies with owner and date filters',async()=>{
    db.data.training_sessions=[{id:'training1',owner_id:owner,performed_on:'2026-12-01',session_type:'normal'}];
    db.data.health_exercise_sessions=[{id:'hc-strength',owner_id:owner,local_date:'2026-12-01',started_at:'2026-12-01T00:00:00Z',ended_at:'2026-12-01T00:30:00Z',duration_minutes:30,exercise_type:70,exercise_label:'Strength training'}];
    const facts=await loadActivityProjection(owner,window,['health_exercise_sessions']);
    expect(facts).toEqual([expect.objectContaining({possibleDuplicate:true,source:'health_exercise_sessions',measurements:{}})]);
    expect(db.calls.map(c=>c.table).sort()).toEqual(['cardio_entries','health_exercise_sessions','training_sessions']);
    for(const call of db.calls) expect(call.ops).toContainEqual(['eq','owner_id',owner]);
    const training=db.calls.find(c=>c.table==='training_sessions')!;
    expect(training.ops).toContainEqual(['gte','performed_on','2026-11-30']);
    expect(training.ops).toContainEqual(['lt','performed_on','2026-12-07']);
    const imported=db.calls.find(c=>c.table==='health_exercise_sessions')!;
    expect(imported.ops).toContainEqual(['gte','started_at','2026-11-29T16:00:00.000Z']);
    expect(imported.ops).toContainEqual(['lt','started_at','2026-12-06T16:00:00.000Z']);
    expect(imported.ops).toContainEqual(['is','deleted_at',null]);
  });
  it('fails closed if a wrongly scoped response contains a foreign-owned record',async()=>{
    db.data.training_sessions=[{id:'foreign-training',owner_id:'foreign',performed_on:'2026-12-01',session_type:'normal'}];
    await expect(loadActivityProjection(owner,window,['training_sessions'])).rejects.toThrow(/ownership/i);
  });
  it('pages bounded records rather than silently truncating goals with more than 400 occurrences',async()=>{
    db.data.training_sessions=Array.from({length:401},(_,i)=>({id:`training${i}`,owner_id:owner,performed_on:'2026-12-01',session_type:'normal'}));
    expect(await loadActivityProjection(owner,window,['training_sessions'])).toHaveLength(401);
    expect(db.calls.map(c=>c.ops.find(o=>o[0]==='range'))).toEqual([['range',0,399],['range',400,799]]);
    expect(db.calls.every(c=>c.ops.some(o=>o[0]==='order'&&o[1]==='id'))).toBe(true);
  });
  it('rejects missing owner and an invalid range without loading personal data',async()=>{
    await expect(loadActivityProjection('',window)).rejects.toThrow(/sign in/i);
    expect(()=>activityWindow('2026-12-01','2026-11-30','Asia/Makassar')).toThrow();
    expect(db.calls).toHaveLength(0);
  });
});
