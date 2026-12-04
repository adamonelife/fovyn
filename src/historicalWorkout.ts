import {fovynDateInstant,fovynDateKey} from './fovynDate';

export type HistoricalWorkoutTime={time:string;timeZone:string};

export function historicalWorkoutInstant(date:string,source:unknown):string|undefined{
  const meta=source as {historical_time?:unknown;historical_timezone?:unknown}|null;
  const time=meta?.historical_time,zone=meta?.historical_timezone;
  if(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||typeof zone!=='string')return;
  try{
    const [h,m]=time.split(':').map(Number),instant=new Date(fovynDateInstant(date,zone,h).getTime()+m*60000);
    const actual=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(instant);
    if(fovynDateKey(zone,instant)!==date||actual!==time)return;
    return instant.toISOString();
  }catch{return undefined}
}

export function historicalWorkoutMetadata(date:string,when:HistoricalWorkoutTime){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(`${date}T12:00:00Z`))||new Date(`${date}T12:00:00Z`).toISOString().slice(0,10)!==date||date>fovynDateKey(when.timeZone))throw new Error('Choose a valid date on or before today.');
  if(!when.time)return {historical_time:null,historical_timezone:when.timeZone};
  const source={historical_time:when.time,historical_timezone:when.timeZone},instant=historicalWorkoutInstant(date,source);
  if(!instant||Date.parse(instant)>Date.now())throw new Error('Choose a valid workout time that is not in the future.');
  return source;
}

export const blankHistoricalSets=<T>(sets:readonly T[])=>sets.map(()=>({kg:'',value:null}));
export function validateHistoricalSets(items:readonly {exerciseName:string;sets:readonly {kg:string;value:number|null}[];sides?:readonly {load?:number;reps?:number;durationSeconds?:number}[]}[]){
  if(!items.length)throw new Error('Add an exercise before saving.');
  for(const item of items){
    if(!item.sets.length&&!item.sides?.length)throw new Error(`Enter the actual sets for ${item.exerciseName}.`);
    for(const set of item.sets)if(set.value==null||!Number.isFinite(set.value)||set.value<=0||set.kg.trim()!==''&&set.kg.toUpperCase()!=='BW'&&(!Number.isFinite(Number(set.kg))||Number(set.kg)<0))throw new Error(`Enter valid actual sets for ${item.exerciseName}, or remove unperformed sets.`);
    for(const set of item.sides??[])if(!(Number(set.reps)>0||Number(set.durationSeconds)>0)||set.load!=null&&(!Number.isFinite(set.load)||set.load<0))throw new Error(`Enter valid actual side sets for ${item.exerciseName}.`);
  }
}
