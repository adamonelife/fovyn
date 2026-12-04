import {describe,expect,it} from 'vitest';
import {overlapsManualSleep,type ImportedSleepEntry,type SleepEntry} from './sleepRepository';

const imported:ImportedSleepEntry={id:'imported',source_record_id:'source',data_origin:'Samsung Health',sleep_date:'2026-12-01',started_at:'2026-11-30T14:00:00Z',ended_at:'2026-11-30T22:00:00Z',duration_minutes:480,stages:{}};
const manual=(bedtime:string,wake_time:string):SleepEntry=>({id:'manual',bedtime,wake_time,quality:'good',waking_energy:'high',notes:null,corrected_at:null,goalIds:[]});
describe('imported sleep source overlap',()=>{
 it('flags overlapping manual records without modifying either original',()=>{
  const records=[manual('2026-11-30T15:00:00Z','2026-11-30T21:00:00Z')];
  expect(overlapsManualSleep(imported,records)).toBe(true);
  expect(imported.duration_minutes).toBe(480);
  expect(records).toHaveLength(1);
 });
 it('does not flag separately recorded naps or touching boundaries',()=>{
  expect(overlapsManualSleep(imported,[manual('2026-11-30T22:00:00Z','2026-12-01T00:00:00Z')])).toBe(false);
 });
});
