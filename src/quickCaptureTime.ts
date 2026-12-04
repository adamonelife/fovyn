import {fovynDateKey,shiftDateKey} from './fovynDate';

export type CaptureTimeChoice={mode:'now'|'earlier'|'yesterday'|'custom';local?:string};
const localPattern=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const timePattern=/^\d{2}:\d{2}$/;
const minuteMs=60_000;

function checkedTimestamp(value:number){
 if(!Number.isSafeInteger(value)||value<0||value>8_640_000_000_000_000)throw new Error('Choose a valid date and time.');
 return value;
}

export function captureLocalTime(timezone:string,instant=new Date()){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(instant);
 const get=(key:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===key)?.value;
 return `${get('year')?.padStart(4,'0')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

/** Resolve a local wall-clock minute independently of the device zone. Sample
 * offsets on both sides of the date to detect gap/fold and non-hour DST offsets.
 * An ambiguous clock minute is rejected rather than silently picking an instant. */
export function captureLocalTimestamp(local:string,timezone:string){
 const match=localPattern.exec(local);
 if(!match)throw new Error('Choose a valid local date and time.');
 const [,year,month,day,hour,minute]=match.map(Number);
 if(year<1970||year>9999||month<1||month>12||day<1||day>31||hour>23||minute>59)throw new Error('Choose a valid local date and time.');
 const target=Date.UTC(year,month-1,day,hour,minute),sample=new Date(target);
 if(sample.getUTCFullYear()!==year||sample.getUTCMonth()!==month-1||sample.getUTCDate()!==day)throw new Error('Choose a valid local date and time.');
 const offsets=new Set<number>();
 // 72-hour window allows both old/new offsets even across a date-line change.
 for(const hours of [-36,-24,-12,0,12,24,36]){
  const sampleMs=target+hours*60*minuteMs;
  const wall=captureLocalTime(timezone,new Date(sampleMs));
  const fields=localPattern.exec(wall);
  if(fields){const [,y,m,d,h,n]=fields.map(Number);offsets.add(Date.UTC(y,m-1,d,h,n)-sampleMs)}
 }
 const candidates=[...offsets].map(offset=>target-offset).filter(candidate=>captureLocalTime(timezone,new Date(candidate))===local);
 if(!candidates.length)throw new Error('That local time does not exist (clock change). Choose another time.');
 if(candidates.length>1)throw new Error('That local time occurs twice (clock change). Choose an unambiguous time.');
 return new Date(checkedTimestamp(candidates[0])).toISOString();
}

/** Now preserves exact seconds; retrospective options use the user's timezone. */
export function resolveCaptureTime(choice:CaptureTimeChoice,timezone:string,now=new Date()){
 const nowMs=checkedTimestamp(now.getTime());
 if(choice.mode==='now')return now.toISOString();
 const today=fovynDateKey(timezone,now),yesterday=shiftDateKey(today,-1);
 let local=choice.local?.trim()??'';
 if(choice.mode==='earlier'){
  if(timePattern.test(local))local=`${today}T${local}`;
  if(!local.startsWith(`${today}T`))throw new Error('Select a time earlier today.');
 }else if(choice.mode==='yesterday'){
  if(!local)local=`${yesterday}T12:00`;
  else if(timePattern.test(local))local=`${yesterday}T${local}`;
  if(!local.startsWith(`${yesterday}T`))throw new Error('Select a time yesterday.');
 }
 const value=captureLocalTimestamp(local,timezone);
 if(Date.parse(value)>nowMs)throw new Error('An activity cannot be logged in the future.');
 return value;
}

/** Explicit start/end counts elapsed time, not arithmetic on wall clock digits.
 * Source occurrence uses the start instant to preserve existing day/week rules. */
export function captureInterval(startLocal:string,endLocal:string,timezone:string,now=new Date()){
 const occurredAt=resolveCaptureTime({mode:'custom',local:startLocal},timezone,now);
 const endAt=resolveCaptureTime({mode:'custom',local:endLocal},timezone,now);
 const amount=durationAmount(Date.parse(endAt)-Date.parse(occurredAt));
 return{occurredAt,endAt,amount};
}

function durationAmount(ms:number){
 const amount=Math.round(ms/minuteMs*100)/100;
 if(!Number.isFinite(amount)||amount<=0||amount>=100000)throw new Error('Enter a positive, valid duration. Check your start and finish times.');
 return amount;
}

export type CaptureTimer={
 activityId:string;id:string;startedAt:number;accumulatedMs:number;
 runningSince:number|null;finishedAt:number|null;updatedAt:number;
};

function checkTimer(timer:CaptureTimer){
 if(!timer||typeof timer.id!=='string'||!timer.id.trim()||typeof timer.activityId!=='string'||!timer.activityId.trim())throw new Error('Saved timer is invalid. Enter the time manually.');
 const start=checkedTimestamp(timer.startedAt),updated=checkedTimestamp(timer.updatedAt);
 if(updated<start||!Number.isSafeInteger(timer.accumulatedMs)||timer.accumulatedMs<0||timer.accumulatedMs>updated-start)throw new Error('Saved timer is invalid. Enter the time manually.');
 if(timer.runningSince!==null&&(!Number.isSafeInteger(timer.runningSince)||timer.runningSince<start||timer.runningSince>updated||timer.accumulatedMs>timer.runningSince-start))throw new Error('Saved timer is invalid. Enter the time manually.');
 if(timer.finishedAt!==null&&(timer.runningSince!==null||timer.finishedAt!==updated))throw new Error('Saved timer is invalid. Enter the time manually.');
 return timer;
}
function checkClock(timer:CaptureTimer,now:number){
 checkTimer(timer);checkedTimestamp(now);
 if(now<timer.updatedAt)throw new Error('The device clock moved backwards. Correct the duration manually.');
}

export function startCaptureTimer(activityId:string,now=Date.now(),id:string=crypto.randomUUID()):CaptureTimer{
 checkedTimestamp(now);
 return checkTimer({activityId,id,startedAt:now,accumulatedMs:0,runningSince:now,finishedAt:null,updatedAt:now});
}
export function timerElapsedMs(timer:CaptureTimer,now=Date.now()){
 checkTimer(timer);
 if(timer.finishedAt!==null)return timer.accumulatedMs;
 checkClock(timer,now);
 return timer.accumulatedMs+(timer.runningSince===null?0:now-timer.runningSince);
}
export function pauseCaptureTimer(timer:CaptureTimer,now=Date.now()):CaptureTimer{
 checkClock(timer,now);
 if(timer.finishedAt!==null||timer.runningSince===null)return timer;
 return checkTimer({...timer,accumulatedMs:timerElapsedMs(timer,now),runningSince:null,updatedAt:now});
}
export function resumeCaptureTimer(timer:CaptureTimer,now=Date.now()):CaptureTimer{
 checkClock(timer,now);
 if(timer.finishedAt!==null)throw new Error('This timer is finished. Save its duration or start another timer.');
 if(timer.runningSince!==null)return timer;
 return checkTimer({...timer,runningSince:now,updatedAt:now});
}
export function finishCaptureTimer(timer:CaptureTimer,now=Date.now()):CaptureTimer{
 checkTimer(timer);
 if(timer.finishedAt!==null)return timer;
 checkClock(timer,now);
 return checkTimer({...timer,accumulatedMs:timerElapsedMs(timer,now),runningSince:null,finishedAt:now,updatedAt:now});
}
export function timerCapture(timer:CaptureTimer){
 checkTimer(timer);
 if(timer.finishedAt===null)throw new Error('Finish the timer before saving.');
 return{occurredAt:new Date(timer.startedAt).toISOString(),amount:durationAmount(timer.accumulatedMs),clientId:timer.id};
}

// Only the timer type/identity and timestamps are persisted; no free text, book
// names, project details or separate completed activity record. Test/real and
// different accounts are isolated. Backend persistence receives the timer UUID.
type TimerStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
function timerStorageKey(owner:string,isTest:boolean){
 if(!owner.trim())throw new Error('Sign in before using a timer.');
 return `fovyn:quick-capture-timer:v1:${encodeURIComponent(owner)}:${isTest?'test':'real'}`;
}
function getStorage(storage?:TimerStorage){
 if(storage)return storage;
 try{return globalThis.localStorage??(()=>{throw new Error('Unavailable')})()}catch{throw new Error('This device cannot preserve the timer. Enter the duration manually instead.');}
}
export function readCaptureTimer(owner:string,isTest:boolean,storage?:TimerStorage):CaptureTimer|null{
 const key=timerStorageKey(owner,isTest);
 let raw:string|null;
 try{raw=getStorage(storage).getItem(key)}catch{throw new Error('This device cannot recover the timer. Enter the duration manually instead.');}
 if(!raw)return null;
 try{const data=JSON.parse(raw);if(data.version!==1||data.owner!==owner||data.isTest!==isTest)throw new Error('Wrong timer scope');return checkTimer(data.timer)}catch{throw new Error('Saved timer could not be recovered. Discard it and enter the duration manually.');}
}
export function writeCaptureTimer(owner:string,isTest:boolean,timer:CaptureTimer|null,storage?:TimerStorage,expectedId?:string){
 const key=timerStorageKey(owner,isTest),target=getStorage(storage);
 try{
  // Avoid clearing a different timer after stale tab/save callbacks; explicitly
  // discarded invalid storage remains removable when no id is known.
  if(expectedId&&readCaptureTimer(owner,isTest,target)?.id!==expectedId)throw new Error('Another timer changed on this device. Reopen Quick Capture.');
  if(timer){checkTimer(timer);const prior=readCaptureTimer(owner,isTest,target);if(prior&&prior.id!==timer.id)throw new Error('Finish or discard the existing timer first.');if(prior&&(prior.updatedAt>timer.updatedAt||prior.finishedAt!==null&&timer.finishedAt===null))throw new Error('Another timer changed on this device. Reopen Quick Capture.');target.setItem(key,JSON.stringify({version:1,owner,isTest,timer}));}
  else target.removeItem(key);
 }catch(e){throw new Error(`Timer state was not saved. ${(e instanceof Error?e.message:'Enter the duration manually.')}`)}
}
