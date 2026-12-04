import {describe,it,expect,vi} from 'vitest';
import {historicalWorkoutInstant,historicalWorkoutMetadata,blankHistoricalSets,validateHistoricalSets} from './historicalWorkout';
import {buildStrengthAnalytics,compareStrengthSets,type StrengthSet} from './strengthDomain';

describe('historical workout dates and times',()=>{
 it('uses Bali local date at midnight and preserves unknown time as unknown',()=>{
  expect(historicalWorkoutInstant('2026-11-19',{historical_time:'00:05',historical_timezone:'Asia/Makassar'})).toBe('2026-11-18T16:05:00.000Z');
  expect(historicalWorkoutInstant('2026-11-19',{historical_time:null,historical_timezone:'Asia/Makassar'})).toBeUndefined();
  expect(historicalWorkoutInstant('2026-11-19',{historical_time:'25:05',historical_timezone:'Asia/Makassar'})).toBeUndefined();
 });
 it('accepts backdated entries, rejects impossible or future dates',()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-04T08:00:00Z'));try{
   expect(historicalWorkoutMetadata('2026-11-06',{time:'06:30',timeZone:'Asia/Makassar'})).toEqual({historical_time:'06:30',historical_timezone:'Asia/Makassar'});
   expect(()=>historicalWorkoutMetadata('2026-12-05',{time:'',timeZone:'Asia/Makassar'})).toThrow();
   expect(()=>historicalWorkoutMetadata('2026-11-31',{time:'',timeZone:'Asia/Makassar'})).toThrow();
   expect(()=>historicalWorkoutMetadata('2026-12-04',{time:'23:59',timeZone:'Asia/Makassar'})).toThrow();
  }finally{vi.useRealTimers()}
 });
 it('does not prefill historical sets, and rejects blank reps',()=>{
  expect(blankHistoricalSets([{kg:'50',value:10}])).toEqual([{kg:'',value:null}]);
  expect(()=>validateHistoricalSets([{exerciseName:'Press',sets:[{kg:'50',value:null}]}])).toThrow();
  expect(()=>validateHistoricalSets([{exerciseName:'Press',sets:[{kg:'50',value:10}]}])).not.toThrow();
 });
 it('chronologically derives PBs by workout date even if imported out of order, using explicit local time for same-day records',()=>{
  const base={exerciseId:'press',exerciseName:'Press',reps:8,completed:true,measurementType:'Reps',weightConvention:'total',setNumber:1};
  const set=(id:string,date:string,weightKg:number,time:string):StrengthSet=>({...base,id,sessionId:id,date,weightKg,sessionCreatedAt:historicalWorkoutInstant(date,{historical_time:time,historical_timezone:'Asia/Makassar'})});
  const later=set('later','2026-11-19',55,'11:00'),earlier=set('earlier','2026-11-19',50,'06:00'),old=set('old','2026-11-06',45,'12:00');
  expect([later,earlier,old].sort(compareStrengthSets).map(s=>s.id)).toEqual(['old','earlier','later']);
  expect(buildStrengthAnalytics([later,earlier,old]).recentPBs.map(event=>event.set.id)).toEqual(['later','earlier','old']);
 });
});
