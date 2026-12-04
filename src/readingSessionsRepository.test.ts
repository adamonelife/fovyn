import {describe,expect,it} from 'vitest';
import {readingLocalTime,readingTimestamp,readingWeekRange} from './readingSessionsRepository';

describe('reading session dates',()=>{
 it('round trips historical Bali time across UTC midnight',()=>{
  expect(readingTimestamp('2026-12-01T00:30','Asia/Makassar')).toBe('2026-11-30T16:30:00.000Z');
  expect(readingLocalTime('Asia/Makassar',new Date('2026-11-30T16:30:00Z'))).toBe('2026-12-01T00:30');
 });
 it('uses the local Monday boundary rather than a UTC day',()=>{
  expect(readingWeekRange('Asia/Makassar',new Date('2026-11-29T17:00:00Z'))).toEqual({start:'2026-11-29T16:00:00.000Z',end:'2026-12-06T16:00:00.000Z'});
 });
 it('rejects invalid dates and times',()=>{
  expect(()=>readingTimestamp('2026-02-30T09:30','Asia/Makassar')).toThrow();
  expect(()=>readingTimestamp('2026-12-04T12:60','Asia/Makassar')).toThrow();
 });
});
