import {describe,expect,it} from 'vitest';
import {captureLocalTimestamp} from './quickCaptureTime';
import {weeklyDefaults} from './weeklyDomain';
import type {PlannedOccurrence} from './plannedActivityDomain';
import {conflictsFor,intersectsDate,plannedBlock,potentialOpenings,scheduleTargets,weeklyScheduledAmount,type TimeBlock} from './planningScheduleDomain';

const zone='Asia/Makassar',week='2026-11-30',end='2026-12-07';
const plan=(key:string,category:string,date:string,status:PlannedOccurrence['status']='planned',amount=1,unit='session',time:string|null='07:00',duration:number|null=30):PlannedOccurrence=>({key:`${key}:${date}`,activity:{id:key,owner_id:'owner',is_test:false,category_key:category,option_key:category,route_identity:'[]',label:category,amount,unit,starts_on:date,start_time:time,duration_minutes:duration,recurrence:'none',weekdays:[],ends_on:null,created_at:'',updated_at:''},occurrenceOn:date,date,startTime:time,durationMinutes:duration,status,actualSource:null,actualId:null,updatedAt:null});
const gym=weeklyDefaults.find(c=>c.key==='gym')!,reading=weeklyDefaults.find(c=>c.key==='reading')!;
const timed=(key:string,start:string,end:string,busy=true):TimeBlock=>({key,title:key,startAt:captureLocalTimestamp(start,zone),endAt:captureLocalTimestamp(end,zone),busy});
describe('Planning schedule projection',()=>{
 it('separates actual gym progress, active scheduled amount and unscheduled target',()=>{
  const plans=[plan('a','gym','2026-12-05'),plan('b','gym','2026-12-03','completed'),plan('c','gym','2026-12-06','skipped'),plan('d','gym','2026-12-06','cancelled')];
  const targets=scheduleTargets([gym],[],[{id:'s1',performed_on:'2026-12-01',session_type:'normal'},{id:'s2',performed_on:'2026-12-03',session_type:'normal'}],[],plans,week,end,zone);
  expect(targets[0]).toEqual({category:gym,completed:2,scheduled:1,unscheduled:1});
 });
 it('normalizes minute/hour/second units for time targets and ignores incompatible units',()=>{
  const plans=[plan('a','reading','2026-12-05','planned',45,'min'),plan('b','reading','2026-12-06','in_progress',0.5,'hours'),plan('c','reading','2026-12-06','planned',1800,'seconds'),plan('d','reading','2026-12-06','planned',10,'km')];
  expect(weeklyScheduledAmount(reading,plans,week,end)).toBe(1.75);
 });
 it('does not count moved occurrences in their original week or negative unscheduled amount',()=>{
  const moved={...plan('a','gym','2026-12-06'),date:'2026-12-07'};
  expect(weeklyScheduledAmount(gym,[moved],week,end)).toBe(0);
  expect(weeklyScheduledAmount(gym,[moved],end,'2026-12-14')).toBe(1);
  expect(scheduleTargets([{...gym,target:1}],[],[],[],[plan('a','gym','2026-12-01'),plan('b','gym','2026-12-02')],week,end,zone)[0].unscheduled).toBe(0);
 });
});
describe('Conservative calendar availability',()=>{
 it('never yields suggestions for incomplete or invalid busy calendar coverage',()=>{
  expect(potentialOpenings('2026-12-05',zone,[],false,new Date(0))).toEqual({known:false,minutes:0,slots:[]});
  expect(potentialOpenings('2026-12-05',zone,[{key:'bad',title:'bad',startAt:'not a timestamp',endAt:'',busy:true}],true,new Date(0)).known).toBe(false);
 });
 it('merges overlapping busy events, ignores free events and bounds openings to 07–22',()=>{
  const blocks=[timed('a','2026-12-05T09:00','2026-12-05T10:00'),timed('b','2026-12-05T09:30','2026-12-05T11:00'),timed('free','2026-12-05T12:00','2026-12-05T14:00',false)];
  const openings=potentialOpenings('2026-12-05',zone,blocks,true,new Date(0));
  expect(openings.minutes).toBe(13*60);expect(openings.slots.length).toBe(2);expect(conflictsFor(blocks[0],blocks)).toEqual([blocks[1]]);
 });
 it('busy all-day and cross-midnight events block the right local days',()=>{
  const allDay=timed('all','2026-12-05T00:00','2026-12-06T00:00'),overnight=timed('night','2026-12-05T23:30','2026-12-06T07:30');
  expect(intersectsDate(allDay,'2026-12-05',zone)).toBe(true);expect(intersectsDate(allDay,'2026-12-06',zone)).toBe(false);
  expect(intersectsDate(overnight,'2026-12-06',zone)).toBe(true);expect(potentialOpenings('2026-12-05',zone,[allDay],true,new Date(0)).minutes).toBe(0);
  expect(potentialOpenings('2026-12-06',zone,[overnight],true,new Date(0)).minutes).toBe(14.5*60);
 });
 it('uses the actual current instant, not midnight, for today availability',()=>{
  const now=new Date(captureLocalTimestamp('2026-12-05T19:30',zone));
  expect(potentialOpenings('2026-12-05',zone,[],true,now).minutes).toBe(150);
 });
 it('does not infer timed blocks for untimed or terminal plans, rejects ambiguous local clock instants',()=>{
  expect(plannedBlock(plan('a','reading','2026-12-05','planned',45,'min',null,45),zone)).toBeNull();
  expect(plannedBlock(plan('b','reading','2026-12-05','completed',45,'min','07:00',45),zone)).toBeNull();
  expect(plannedBlock(plan('c','reading','2026-03-29','planned',45,'min','01:30',45),'Europe/London')).toBeNull();
  expect(plannedBlock(plan('d','reading','2026-10-25','planned',45,'min','01:30',45),'Europe/London')).toBeNull();
  expect(plannedBlock(plan('e','reading','2026-12-05','in_progress',45,'min','07:00',45),zone)?.endAt).toBe(captureLocalTimestamp('2026-12-05T07:45',zone));
 });
});
