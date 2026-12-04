import {describe,expect,it} from 'vitest';
import {captureLocalTime,captureLocalTimestamp,resolveCaptureTime,captureInterval,startCaptureTimer,pauseCaptureTimer,resumeCaptureTimer,finishCaptureTimer,timerElapsedMs,timerCapture,readCaptureTimer,writeCaptureTimer} from './quickCaptureTime';
import {weekStart} from './weeklyDomain';

function memoryStorage(){
 const store=new Map<string,string>();
 return {getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>{store.set(key,value)},removeItem:(key:string)=>{store.delete(key)},store};
}

describe('capture timestamps in account timezone',()=>{
 const tz='Asia/Makassar',now=new Date('2026-12-06T16:10:30Z'); // Monday 00:10 Bali; Sunday UTC
 it('preserves exact now and resolves earlier today across UTC date boundary',()=>{
  expect(captureLocalTime(tz,now)).toBe('2026-12-07T00:10');
  expect(resolveCaptureTime({mode:'now'},tz,now)).toBe('2026-12-06T16:10:30.000Z');
  expect(resolveCaptureTime({mode:'earlier',local:'00:04'},tz,now)).toBe('2026-12-06T16:04:00.000Z');
 });
 it('attributes yesterday to the historical week and allows editing the shortcut time',()=>{
  const yesterday=resolveCaptureTime({mode:'yesterday'},tz,now);
  expect(yesterday).toBe('2026-12-06T04:00:00.000Z');
  expect(weekStart(yesterday,tz)).toBe('2026-11-30');
  expect(weekStart(resolveCaptureTime({mode:'now'},tz,now),tz)).toBe('2026-12-07');
  expect(resolveCaptureTime({mode:'yesterday',local:'21:15'},tz,now)).toBe('2026-12-06T13:15:00.000Z');
 });
 it('rejects invalid, future and wrong shortcut dates',()=>{
  expect(()=>resolveCaptureTime({mode:'earlier',local:'2026-12-06T20:00'},tz,now)).toThrow(/earlier today/i);
  expect(()=>resolveCaptureTime({mode:'earlier',local:'23:59'},tz,now)).toThrow(/future/i);
  expect(()=>resolveCaptureTime({mode:'yesterday',local:'2026-12-05T12:00'},tz,now)).toThrow(/yesterday/i);
  expect(()=>resolveCaptureTime({mode:'custom',local:'2026-02-30T12:00'},tz,now)).toThrow(/valid/i);
  expect(()=>resolveCaptureTime({mode:'custom',local:'2026-12-01T24:00'},tz,now)).toThrow(/valid/i);
  expect(()=>resolveCaptureTime({mode:'custom',local:'2026-12-08T00:00'},tz,now)).toThrow(/future/i);
 });
 it('supports different non-hour timezones and rejects DST gaps and folds',()=>{
  expect(captureLocalTimestamp('2026-01-10T12:13','Asia/Kathmandu')).toBe('2026-01-10T06:28:00.000Z');
  expect(()=>captureLocalTimestamp('2026-03-29T01:30','Europe/London')).toThrow(/does not exist/i);
  expect(()=>captureLocalTimestamp('2026-10-25T01:30','Europe/London')).toThrow(/twice/i);
  expect(()=>captureLocalTimestamp('2026-10-04T02:15','Australia/Lord_Howe')).toThrow(/does not exist/i);
  expect(()=>captureLocalTimestamp('2026-04-05T01:45','Australia/Lord_Howe')).toThrow(/twice/i);
 });
 it('calculates actual elapsed duration across clock changes, midnight and rejects invalid interval',()=>{
  expect(captureInterval('2026-03-29T00:30','2026-03-29T02:30','Europe/London',now)).toMatchObject({amount:60,occurredAt:'2026-03-29T00:30:00.000Z',endAt:'2026-03-29T01:30:00.000Z'});
  expect(captureInterval('2026-10-25T00:30','2026-10-25T02:30','Europe/London',now)).toMatchObject({amount:180});
  expect(captureInterval('2026-12-06T23:55','2026-12-07T00:05',tz,now)).toMatchObject({amount:10,occurredAt:'2026-12-06T15:55:00.000Z'});
  expect(()=>captureInterval('2026-12-06T20:00','2026-12-06T20:00',tz,now)).toThrow(/positive/i);
  expect(()=>captureInterval('2026-12-06T20:30','2026-12-06T20:00',tz,now)).toThrow(/positive/i);
 });
});

describe('recoverable timestamp timer',()=>{
 const now=Date.parse('2026-12-06T15:50:00Z'),minute=60_000,id='96ff12f8-813d-43f9-888a-52881921c79c';
 it('excludes paused time and freezes finished state',()=>{
  const started=startCaptureTimer('reading',now,id);
  const paused=pauseCaptureTimer(started,now+15*minute);
  expect(timerElapsedMs(paused,now+30*minute)).toBe(15*minute);
  const resumed=resumeCaptureTimer(paused,now+30*minute);
  expect(timerElapsedMs(resumed,now+60*minute)).toBe(45*minute);
  const finished=finishCaptureTimer(resumed,now+60*minute);
  expect(timerElapsedMs(finished,now+500*minute)).toBe(45*minute);
  expect(timerCapture(finished)).toEqual({amount:45,occurredAt:'2026-12-06T15:50:00.000Z',clientId:id});
  expect(finishCaptureTimer(finished,now+100*minute)).toBe(finished);
  expect(()=>resumeCaptureTimer(finished,now+100*minute)).toThrow(/finished/i);
 });
 it('recovers from background/suspension using persisted wall timestamps and the same idempotency key',()=>{
  const storage=memoryStorage();writeCaptureTimer('alice',false,startCaptureTimer('piano',now,id),storage);
  const recovered=readCaptureTimer('alice',false,storage)!;
  expect(timerElapsedMs(recovered,now+35*minute)).toBe(35*minute);
  const paused=pauseCaptureTimer(recovered,now+35*minute);writeCaptureTimer('alice',false,paused,storage);
  expect(timerElapsedMs(readCaptureTimer('alice',false,storage)!,now+1000*minute)).toBe(35*minute);
  const finished=finishCaptureTimer(paused,now+1000*minute);writeCaptureTimer('alice',false,finished,storage);
  expect(timerCapture(readCaptureTimer('alice',false,storage)!)).toEqual({amount:35,occurredAt:'2026-12-06T15:50:00.000Z',clientId:id});
  // Clear only after confirmed save.
  writeCaptureTimer('alice',false,null,storage,id);expect(readCaptureTimer('alice',false,storage)).toBeNull();
 });
 it('never shares a recovered timer between owners or test contexts',()=>{
  const storage=memoryStorage();writeCaptureTimer('alice',false,startCaptureTimer('reading',now,id),storage);
  expect(readCaptureTimer('alice',true,storage)).toBeNull();
  expect(readCaptureTimer('bob',false,storage)).toBeNull();
  writeCaptureTimer('alice',true,startCaptureTimer('piano',now,'separate-test'),storage);
  expect(readCaptureTimer('alice',false,storage)?.id).toBe(id);
  expect(readCaptureTimer('alice',true,storage)?.activityId).toBe('piano');
 });
 it('guards against stale state transitions and preserves the new timer',()=>{
  const storage=memoryStorage(),old=startCaptureTimer('reading',now,id);
  writeCaptureTimer('alice',false,old,storage);
  expect(()=>writeCaptureTimer('alice',false,startCaptureTimer('piano',now,'new'),storage)).toThrow(/existing timer/i);
  const finished=finishCaptureTimer(old,now+minute);writeCaptureTimer('alice',false,finished,storage);
  expect(()=>writeCaptureTimer('alice',false,old,storage)).toThrow(/changed/i);
  writeCaptureTimer('alice',false,null,storage,id);
  writeCaptureTimer('alice',false,startCaptureTimer('piano',now+minute,'new'),storage);
  expect(()=>writeCaptureTimer('alice',false,null,storage,id)).toThrow(/changed/i);
  expect(readCaptureTimer('alice',false,storage)?.id).toBe('new');
 });
 it('detects clock regression, corrupt storage and zero/unfinished values with a manual fallback',()=>{
  const started=startCaptureTimer('piano',now,id);
  expect(()=>timerElapsedMs(started,now-1)).toThrow(/clock moved backwards/i);
  expect(()=>timerCapture(started)).toThrow(/finish/i);
  expect(()=>timerCapture(finishCaptureTimer(started,now))).toThrow(/positive/i);
  expect(timerCapture(finishCaptureTimer(started,now+30_000)).amount).toBe(0.5);
  const storage=memoryStorage();writeCaptureTimer('alice',false,started,storage);
  const key=[...storage.store.keys()][0];storage.setItem(key,'{bad');
  expect(()=>readCaptureTimer('alice',false,storage)).toThrow(/could not be recovered/i);
  writeCaptureTimer('alice',false,null,storage);expect(readCaptureTimer('alice',false,storage)).toBeNull();
 });
 it('uses explicit storage failure errors, never silently claims a timer persisted',()=>{
  const storage={getItem:()=>null,setItem:()=>{throw new Error('Quota full')},removeItem:()=>{}};
  expect(()=>writeCaptureTimer('alice',false,startCaptureTimer('reading',now,id),storage)).toThrow(/not saved/i);
 });
});
