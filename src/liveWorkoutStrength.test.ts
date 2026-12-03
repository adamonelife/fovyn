import {describe,expect,it} from 'vitest';
import {liveSetKey,liveWorkoutBests,savedWorkoutBestNames} from './liveWorkoutStrength';
import type {Exercise} from './trainingEngine';
import type {StrengthSet} from './strengthDomain';

const exercise:Exercise={profileId:'smith',exerciseId:'smith-key',exerciseName:'Incline Smith',group:'chest',defaultSets:3,equipment:'Smith',minReps:5,maxReps:8,incrementKg:2.5,progressionType:'Fixed',active:true,trackingType:'Reps',weightConvention:'total_weight'};
const saved=(change:Partial<StrengthSet>={}):StrengthSet=>({id:'base',exerciseId:'smith',exerciseName:'Incline Smith',sessionId:'session-1',date:'2026-11-01',weightKg:60,reps:5,completed:true,measurementType:'Reps',weightConvention:'total_weight',setNumber:1,...change});
const context={date:'2026-11-02'};

describe('live workout PB comparison',()=>{
  it('does not claim the prefilled target is a completed PB',()=>{
    expect(liveWorkoutBests([{exercise,sets:[{kg:'70',value:5}]}],[saved()],context).size).toBe(0);
  });
  it('uses full prior history, not just the last session',()=>{
    const history=[saved({weightKg:80}),saved({id:'later',sessionId:'later',date:'2026-11-02',weightKg:50})];
    const result=liveWorkoutBests([{exercise,sets:[{kg:'70',value:5,edited:true}]}],history,{date:'2026-11-03'});
    expect(result.size).toBe(0);
  });
  it('groups a candidate with multiple record types and exposes previous value',()=>{
    const result=liveWorkoutBests([{exercise,sets:[{kg:'70',value:5,edited:true},{kg:'70',value:5,edited:true}]}],[saved()],context);
    const first=result.get(liveSetKey(0,0));
    expect(first?.records.map(record=>record.type)).toEqual(['weight','e1rm','reps']);
    expect(first?.records[0].previous?.value).toBe(60);
    expect(result.has(liveSetKey(0,1))).toBe(false);
  });
  it('does not borrow other variation records',()=>{
    const result=liveWorkoutBests([{exercise:{...exercise,profileId:'dumbbell'},sets:[{kg:'25',value:5,edited:true}]}],[saved()],context);
    expect(result.get(liveSetKey(0,0))?.records[0].previous).toBeNull();
  });
  it('rejects invalid sets and assisted load',()=>{
    expect(liveWorkoutBests([{exercise,sets:[{kg:'',value:5,edited:true},{kg:'70',value:0,edited:true}]}],[],context).size).toBe(0);
    expect(liveWorkoutBests([{exercise:{...exercise,weightConvention:null,resistanceType:'assisted_bodyweight'},sets:[{kg:'70',value:5,edited:true}]}],[],context).size).toBe(0);
  });
  it('does not double or repeat equal unilateral performances',()=>{
    const result=liveWorkoutBests([{exercise:{...exercise,weightConvention:'per_side',unilateral:true},sets:[],sideSets:{left:[{kg:'20',value:5,edited:true}],right:[{kg:'20',value:5,edited:true}]}}],[],context);
    expect(result.get(liveSetKey(0,0,'left'))?.set.weightKg).toBe(20);
    expect(result.get(liveSetKey(0,0,'left'))?.set.side).toBe('left');
    expect(result.has(liveSetKey(0,0,'right'))).toBe(false);
  });
  it('only confirms records from the requested saved session, once per variation name',()=>{
    const rows=[saved(),saved({id:'new1',sessionId:'saved',date:'2026-11-02',weightKg:65}),saved({id:'new2',sessionId:'saved',date:'2026-11-02',weightKg:70,setNumber:2}),saved({id:'failed',sessionId:'saved',exerciseId:'other',exerciseName:'Other',completed:false})];
    expect(savedWorkoutBestNames(rows,'saved')).toEqual(['Incline Smith']);
    expect(savedWorkoutBestNames(rows,'queued')).toEqual([]);
  });
});
