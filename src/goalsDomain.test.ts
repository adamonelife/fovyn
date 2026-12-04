import {describe, expect, it} from 'vitest';
import {aggregateRecords, convertValue, goalProgress, progressFor, type GoalRule} from './goalsDomain';

const rule: GoalRule = {id:'r',measurement_type:'mass',unit_key:'g',custom_unit:null,target_operator:'minimum',target_min:160,target_max:null,period:'day',aggregation:'sum',effective_from:'2026-08-30',effective_to:null};

describe('Goal progress', () => {
  it('derives progress from numeric records', () => expect(goalProgress(rule,[{value:155,occurred_at:'2026-08-30T10:00:00Z'}],new Date('2026-08-30T12:00:00Z')).percent).toBeCloseTo(96.875));
  it('recalculates when a corrected value changes', () => expect(goalProgress(rule,[{value:165,occurred_at:'2026-08-30T10:00:00Z'}],new Date('2026-08-30T12:00:00Z')).percent).toBe(100));
  it('keeps old periods out of daily totals', () => expect(aggregateRecords(rule,[{value:155,occurred_at:'2026-08-29T10:00:00Z'}],new Date('2026-08-30T12:00:00Z'))).toBe(0));
  it('counts existing records from the real Goal start date without inventing earlier progress',()=>{
    const total={...rule,period:'total' as const};
    const records=[{value:1,occurred_at:'2026-08-29T10:00:00Z'},{value:1,occurred_at:'2026-08-30T10:00:00Z'},{value:1,occurred_at:'2026-09-01T10:00:00Z'}];
    expect(aggregateRecords(total,records,new Date('2026-09-02T12:00:00Z'),1,'2026-08-30')).toBe(2);
  });
  it('supports maximum and range rules mathematically', () => {
    expect(progressFor({...rule,target_operator:'maximum',target_min:2},3)).toBeCloseTo(66.666,2);
    expect(progressFor({...rule,target_operator:'range',target_min:7,target_max:9},8)).toBe(100);
  });
  it('uses the actual Bali Monday-week boundary rather than UTC',()=>{
    const weekly={...rule,period:'week' as const,effective_from:'2026-11-01'};
    const entries=[{value:30,occurred_at:'2026-11-29T15:59:00Z'},{value:45,occurred_at:'2026-11-29T16:00:00Z'},{value:15,occurred_at:'2026-12-01T10:00:00Z'}];
    expect(goalProgress(weekly,entries,new Date('2026-12-04T09:00:00Z'),1,undefined,null,'Asia/Makassar').actual).toBe(60);
  });
  it('uses the date of an all-day source record, not its synthetic timestamp',()=>{
    const weekly={...rule,period:'week' as const,effective_from:'2026-11-01'};
    expect(goalProgress(weekly,[{value:30,occurred_at:'2026-11-29T14:00:00Z',activity_date:'2026-11-30'}],new Date('2026-12-04T09:00:00Z'),1,undefined,null,'Asia/Makassar').actual).toBe(30);
  });
  it('ignores failed, deleted, future and invalid contributions; does not award success on missing data',()=>{
    const records=[{value:1,occurred_at:'2026-08-30T10:00:00Z',occurrence_status:'failed' as const},{value:2,occurred_at:'2026-08-30T11:00:00Z',deleted_at:'2026-08-30T12:00:00Z'},{value:5,occurred_at:'2026-08-31T10:00:00Z'},{value:2,occurred_at:'invalid'}];
    expect(goalProgress({...rule,target_operator:'maximum'},records,new Date('2026-08-30T12:00:00Z'))).toEqual({actual:0,percent:0,hasData:false});
  });
  it('retains prospective rule boundaries and excludes future dates from an overall goal',()=>{
    const records=[{value:30,occurred_at:'2026-11-30T10:00:00Z'},{value:45,occurred_at:'2026-12-01T10:00:00Z'},{value:30,occurred_at:'2026-12-05T10:00:00Z'}];
    expect(goalProgress({...rule,period:'total',effective_from:'2026-12-01'},records,new Date('2026-12-04T09:00:00Z')).actual).toBe(45);
  });
});

describe('controlled unit conversion',()=>{
  it('converts through a shared base unit',()=>{
    expect(convertValue(5,{measurement_type:'distance',to_base_factor:1000},{measurement_type:'distance',to_base_factor:1})).toBe(5000);
    expect(convertValue(10,{measurement_type:'weight',to_base_factor:0.45359237},{measurement_type:'weight',to_base_factor:1})).toBeCloseTo(4.5359237);
  });
  it('refuses unrelated measurement types',()=>{
    expect(()=>convertValue(1,{measurement_type:'distance',to_base_factor:1},{measurement_type:'duration',to_base_factor:1})).toThrow('same thing');
  });
});
