import {describe, expect, it} from 'vitest';
import {buildStrengthAnalytics, calculateE1RM, estimateWeightForReps, getSetPersonalBest, isE1RMQualifyingSet, isQualifyingWorkingSet, REP_RECORD_TARGETS, weightConventionLabel, type StrengthSet} from './strengthDomain';

const log = (id: string, overrides: Partial<StrengthSet> = {}): StrengthSet => ({
  id, exerciseId: 'barbell', exerciseName: 'Barbell Incline Press', familyId: 'incline', familyName: 'Incline Chest Press',
  variationLabel: 'Barbell', sessionId: 's1', date: '2026-01-01', weightKg: 60, reps: 5, completed: true,
  measurementType: 'Reps', weightConvention: 'total_weight', ...overrides,
});

describe('Epley calculator', () => {
  it('uses the recorded weight for a single and Epley otherwise', () => {
    expect(calculateE1RM(100, 1)).toBe(100);
    expect(calculateE1RM(90, 10)).toBeCloseTo(120);
    expect(calculateE1RM(60, 5)).toBeCloseTo(70);
    expect(calculateE1RM(60, 15)).toBeCloseTo(90);
    expect(estimateWeightForReps(70, 5)).toBeCloseTo(60);
    expect(estimateWeightForReps(100, 1)).toBe(100);
  });
  it.each([[null, 5], [0, 5], [-20, 5], [NaN, 5], [Infinity, 5], [50, 0], [50, -1], [50, 2.5], [50, NaN], [50, Infinity], [50, null]])('rejects invalid input (%s, %s)', (weight, reps) => {
    expect(calculateE1RM(weight, reps)).toBeNull();
    expect(estimateWeightForReps(weight, reps)).toBeNull();
  });
});

describe('Working-set eligibility', () => {
  it('keeps older valid completed sets with no classification or convention', () => {
    const old = log('old', {weightConvention: null, measurementType: null, setKind: null});
    expect(isQualifyingWorkingSet(old)).toBe(true);
    expect(isE1RMQualifyingSet(old)).toBe(true);
  });
  it.each<Partial<StrengthSet>>([
    {completed: false}, {weightKg: null}, {weightKg: 0}, {weightKg: -10}, {reps: null}, {reps: 0}, {reps: -2}, {reps: 2.52},
    {weightKg: NaN}, {reps: Infinity}, {setKind: 'warm-up'}, {setKind: 'warmup'}, {setKind: 'Failed'}, {setKind: 'incomplete'},
    {measurementType: 'Seconds'}, {measurementType: 'Minutes'}, {measurementType: 'Distance'}, {date: ''}, {date: '2026-02-30'},
    {weightConvention: 'bodyweight_only'}, {weightConvention: 'bodyweight_assistance'},
  ])('excludes invalid or nonworking set %o', overrides => expect(isQualifyingWorkingSet(log('no', overrides))).toBe(false));
  it('records high-rep working sets as actual weight, not official e1RM; never estimates bodyweight', () => {
    const high = log('high', {reps: 15, weightKg: 100});
    expect(isQualifyingWorkingSet(high)).toBe(true);
    expect(isE1RMQualifyingSet(high)).toBe(false);
    const added = log('added', {weightConvention: 'bodyweight_added'});
    expect(isQualifyingWorkingSet(added)).toBe(true);
    expect(isE1RMQualifyingSet(added)).toBe(false);
    expect(buildStrengthAnalytics([high]).exercises[0].heaviest?.value).toBe(100);
    expect(buildStrengthAnalytics([high]).exercises[0].e1rm).toBeNull();
  });
});

describe('Derived PBs and progression', () => {
  it('keeps heaviest and highest e1RM independent, with exact rep-specific records', () => {
    const stats = buildStrengthAnalytics([
      log('one', {weightKg: 100, reps: 1}),
      log('five', {weightKg: 90, reps: 5}),
      log('ten', {weightKg: 65, reps: 10}),
      log('three', {weightKg: 80, reps: 3}),
    ]).exercises[0];
    expect(stats.heaviest?.set.id).toBe('one');
    expect(stats.e1rm?.set.id).toBe('five');
    expect(stats.e1rm?.value).toBeCloseTo(105);
    expect(REP_RECORD_TARGETS.map(reps => stats.repRecords[reps]?.value ?? null)).toEqual([100, 80, 90, null, 65]);
    expect(stats.repRecords[8]).toBeNull();
  });
  it('never combines movements or converts per-hand loads; retains gym and recorded conventions', () => {
    const db = log('db', {exerciseId: 'dumbbell', exerciseName: 'Incline Dumbbell', weightConvention: 'per_hand', weightKg: 26, gymId: 'gym-a', gymName: 'Gym A'});
    const cable = log('cable', {exerciseId: 'cable', weightConvention: 'per_side', weightKg: 34});
    const result = buildStrengthAnalytics([log('bb'), db, cable]);
    expect(result.exercises).toHaveLength(3);
    expect(result.exercises.find(row => row.exerciseId === 'dumbbell')?.heaviest?.value).toBe(26);
    expect(result.exercises.find(row => row.exerciseId === 'dumbbell')?.heaviest?.set.gymName).toBe('Gym A');
    expect(result.exercises.find(row => row.exerciseId === 'cable')?.heaviest?.value).toBe(34);
    expect(weightConventionLabel('per_hand')).toBe('Per hand');
    expect(weightConventionLabel(null)).toContain('unspecified');
  });
  it('retains unilateral side and does not combine left and right weights', () => {
    const left = log('left', {weightKg: 20, reps: 5, weightConvention: 'per_side', side: 'left'});
    const right = log('right', {weightKg: 22, reps: 5, weightConvention: 'per_side', side: 'right'});
    const result = buildStrengthAnalytics([left,right]);
    expect(result.exercises).toHaveLength(1);
    expect(result.exercises[0].heaviest).toMatchObject({value:22,set:{side:'right'}});
    expect(result.exercises[0].e1rm?.value).toBeCloseTo(25.6667,3);
  });
  it('groups multiple improvements per actual set, ignores duplicate-value ties, and sorts by performed date rather than insertion order', () => {
    const first = log('first', {date: '2026-01-01', sessionId: 's-z', weightKg: 60});
    const tied = log('tie', {date: '2026-02-01', sessionId: 's-a', weightKg: 60});
    const last = log('last', {date: '2026-03-01', sessionId: 's-b', weightKg: 70});
    const result = buildStrengthAnalytics([last, tied, first]);
    expect(result.recentPBs.map(event => event.set.id)).toEqual(['last', 'first']);
    expect(result.recentPBs[0].records.map(record => record.type)).toEqual(['weight', 'e1rm', 'reps']);
    expect(result.recentPBs[0].records.map(record => record.previous?.set.id)).toEqual(['first', 'first', 'first']);
    expect(result.recentPBs[1].records.every(record => record.previous === null)).toBe(true);
    expect(result).toEqual(buildStrengthAnalytics([first, tied, last]));
  });
  it('suppresses near-identical calculated estimates arising from floating point', () => {
    const result = buildStrengthAnalytics([log('first', {reps: 5, weightKg: 60,setNumber:1}), log('later', {reps: 10,weightKg: 52.5,setNumber:2})]);
    expect(result.exercises[0].e1rm?.set.id).toBe('first');
    expect(result.recentPBs[0].records.map(r => r.type)).toEqual(['reps']);
  });
  it('uses same-day session timestamps and set order to determine prior record', () => {
    const first = log('first', {sessionId: 'z', sessionCreatedAt: '2026-01-01T08:00:00Z', setNumber: 1, weightKg: 60});
    const middle = log('middle', {sessionId: 'a', sessionCreatedAt: '2026-01-01T18:00:00Z', setNumber: 1, weightKg: 62});
    const later = log('later', {sessionId: 'a', sessionCreatedAt: '2026-01-01T18:00:00Z', setNumber: 2, weightKg: 64});
    expect(buildStrengthAnalytics([later, middle, first]).recentPBs.map(e => e.set.id)).toEqual(['later','middle','first']);
    expect(getSetPersonalBest(later, [first,middle])?.records[0].previous?.set.id).toBe('middle');
  });
  it('uses the best relevant set per session for each metric and recalculates after correction or deletion', () => {
    const x = log('a', {weightKg: 100,reps:1,setNumber:1});
    const y = log('b', {weightKg: 90,reps:5,setNumber:2});
    const z = log('c', {weightKg: 110,reps:20,setNumber:3});
    const next = log('next', {date:'2026-02-01',sessionId:'s2',weightKg:105,reps:2});
    const stats = buildStrengthAnalytics([next,z,y,x]).exercises[0];
    expect(stats.progression.e1rm.map(point => point.set.id)).toEqual(['b','next']);
    expect(stats.progression.weight.map(point => point.set.id)).toEqual(['c','next']);
    expect(stats.progression.weight[0]).toMatchObject({date:'2026-01-01',sessionId:'s1',value:110});
    expect(buildStrengthAnalytics([next,{...z,weightKg:80},y,x]).exercises[0].heaviest?.set.id).toBe('next');
    expect(buildStrengthAnalytics([next,y,x]).exercises[0].progression.weight[0].set.id).toBe('a');
    expect(buildStrengthAnalytics([y,x]).exercises[0].e1rm?.set.id).toBe('b');
  });
  it('evaluates the candidate in chronological context, without modifying source history', () => {
    const first = log('early', {date:'2026-01-01',weightKg:60});
    const late = log('late', {date:'2026-03-01',weightKg:70});
    const backdated = log('new', {date:'2026-02-01',weightKg:65});
    const history = Object.freeze([Object.freeze(first),Object.freeze(late)]);
    expect(getSetPersonalBest(backdated,history)?.records[0].previous?.value).toBe(60);
    expect(getSetPersonalBest(log('low', {date:'2026-04-01',weightKg:65}),history)).toBeNull();
    expect(history).toHaveLength(2);
  });
  it('exposes no fabricated records for empty or invalid history', () => {
    expect(buildStrengthAnalytics([])).toEqual({exercises:[],recentPBs:[]});
    const invalid = buildStrengthAnalytics([log('failed',{completed:false})]);
    expect(invalid.exercises[0].heaviest).toBeNull();
    expect(invalid.exercises[0].e1rm).toBeNull();
    expect(invalid.exercises[0].progression).toEqual({e1rm:[],weight:[]});
    expect(invalid.recentPBs).toEqual([]);
  });
});
