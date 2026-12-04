import {captureLocalTimestamp} from './quickCaptureTime';
import {fovynDateRange} from './fovynDate';
import {weeklyTotal,weeklyAmountForUnit,type WeeklyCategory,type WeeklyEntry,type TrainingWeekEntry} from './weeklyDomain';
import type {PlannedOccurrence} from './plannedActivityDomain';

export type ScheduleTarget={category:WeeklyCategory;completed:number;scheduled:number;unscheduled:number};
/** All amounts use the existing Weekly display convention. A schedule never
 * contributes to completed totals, and terminal occurrences never count as
 * remaining commitments. Unknown/incompatible unit amounts aren't guessed. */
export function weeklyScheduledAmount(category:WeeklyCategory,occurrences:PlannedOccurrence[],start:string,endExclusive:string){
 return occurrences.filter(o=>o.activity.category_key===category.key&&o.date>=start&&o.date<endExclusive&&['planned','in_progress'].includes(o.status)).reduce((sum,o)=>{
  const {amount,unit}=o.activity;if(!Number.isFinite(amount)||amount<=0)return sum;
  const normalized=unit.trim().toLowerCase();
  const amountForWeek=category.kind==='time'?(['min','minutes','minute'].includes(normalized)?amount:['h','hr','hrs','hour','hours'].includes(normalized)?amount*60:['s','sec','second','seconds'].includes(normalized)?amount/60:null):
   weeklyAmountForUnit(amount,category.kind,unit)??(normalized===category.unit.trim().toLowerCase()?amount:null);
  return amountForWeek==null?sum:sum+(category.kind==='time'&&category.unit==='hours'?amountForWeek/60:amountForWeek);
 },0);
}
export function scheduleTargets(categories:WeeklyCategory[],entries:WeeklyEntry[],training:TrainingWeekEntry[],existing:WeeklyEntry[],occurrences:PlannedOccurrence[],week:string,endExclusive:string,timezone:string):ScheduleTarget[]{
 return categories.map(category=>{const completed=weeklyTotal(category,entries,training,existing,timezone),scheduled=weeklyScheduledAmount(category,occurrences,week,endExclusive);return{category,completed,scheduled,unscheduled:Math.max(0,category.target-completed-scheduled)}});
}
export type TimeBlock={key:string;title:string;startAt:string;endAt:string;busy:boolean};
export function plannedBlock(occurrence:PlannedOccurrence,timezone:string):TimeBlock|null{
 if(!occurrence.startTime||!occurrence.durationMinutes||!['planned','in_progress'].includes(occurrence.status))return null;
 try{const startAt=captureLocalTimestamp(`${occurrence.date}T${occurrence.startTime.slice(0,5)}`,timezone);return{key:occurrence.key,title:occurrence.activity.label,startAt,endAt:new Date(Date.parse(startAt)+occurrence.durationMinutes*60000).toISOString(),busy:true}}catch{return null}
}
export function overlapsBlock(a:TimeBlock,b:TimeBlock){return a.key!==b.key&&a.busy&&b.busy&&Date.parse(a.startAt)<Date.parse(b.endAt)&&Date.parse(b.startAt)<Date.parse(a.endAt)}
export function conflictsFor(block:TimeBlock,others:TimeBlock[]){return others.filter(other=>overlapsBlock(block,other))}
export function intersectsDate(block:Pick<TimeBlock,'startAt'|'endAt'>,date:string,timezone:string){const range=fovynDateRange(date,timezone);return Date.parse(block.startAt)<range.end.getTime()&&Date.parse(block.endAt)>range.start.getTime()}
/** Potential openings only within an explicit 07:00–22:00 display window.
 * Complete read of selected calendars required; busy blocks are clipped and
 * merged, not added (overlapping meetings must not double-count minutes). */
export function potentialOpenings(date:string,timezone:string,blocks:TimeBlock[],complete:boolean,now=new Date()){
 if(!complete||blocks.some(b=>b.busy&&(!Number.isFinite(Date.parse(b.startAt))||!Number.isFinite(Date.parse(b.endAt))||Date.parse(b.endAt)<=Date.parse(b.startAt))))return{known:false,minutes:0,slots:[] as {startAt:string;endAt:string}[]};
 try{
  const start=Math.max(now.getTime(),Date.parse(captureLocalTimestamp(`${date}T07:00`,timezone))),end=Date.parse(captureLocalTimestamp(`${date}T22:00`,timezone));
  if(start>=end)return{known:true,minutes:0,slots:[]};
  const spans=blocks.filter(b=>b.busy).map(b=>[Math.max(start,Date.parse(b.startAt)),Math.min(end,Date.parse(b.endAt))]).filter(([a,b])=>a<b).sort((a,b)=>a[0]-b[0]);
  const slots:{startAt:string;endAt:string}[]=[];let cursor=start;
  for(const [a,b] of spans){if(a>cursor)slots.push({startAt:new Date(cursor).toISOString(),endAt:new Date(a).toISOString()});cursor=Math.max(cursor,b)}
  if(cursor<end)slots.push({startAt:new Date(cursor).toISOString(),endAt:new Date(end).toISOString()});
  return{known:true,minutes:Math.floor(slots.reduce((sum,s)=>sum+Date.parse(s.endAt)-Date.parse(s.startAt),0)/60000),slots};
 }catch{return{known:false,minutes:0,slots:[]}}
}
