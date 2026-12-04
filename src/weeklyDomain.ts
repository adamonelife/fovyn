import {categoryKeyForName,normaliseActivityName} from './activityCategory';
import {fovynDateKey} from './fovynDate';
export type WeeklyCategory = { key: string; name: string; target: number; maximum: number; unit: string; kind: 'time' | 'count'; sourceBinding?:{source:'hobby_entries'|'tracking_records'|'cardio_entries';id:string} };
export const weeklyDefaults: WeeklyCategory[] = [
  {key:'gym',name:'Gym',target:4,maximum:7,unit:'sessions',kind:'count'},
  {key:'mobility',name:'Mobility / Rehab',target:7,maximum:10,unit:'sessions',kind:'count'},
  {key:'reading',name:'Reading',target:7,maximum:12,unit:'hours',kind:'time'},
  {key:'piano',name:'Piano',target:3,maximum:10,unit:'hours',kind:'time'},
  {key:'social',name:'Social',target:2,maximum:7,unit:'occasions',kind:'count'},
  {key:'ps5',name:'PS5',target:5,maximum:12,unit:'hours',kind:'time'},
  {key:'nads',name:'NADS',target:6,maximum:12,unit:'hours',kind:'time'},
];
/** Canonical general activity descriptors available without a new weekly
 * target. They supply historical meaning to Quick Capture rows; they do not
 * define new targets or affect existing completion calculations. */
export const weeklyCaptureCategories: readonly WeeklyCategory[] = [
  {key:'learning',name:'Learning',target:1,maximum:1,unit:'hours',kind:'time'},
  {key:'personal_projects',name:'Personal projects',target:1,maximum:1,unit:'hours',kind:'time'},
  {key:'hobbies_leisure',name:'Hobbies & leisure',target:1,maximum:1,unit:'hours',kind:'time'},
];
const baliDateFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Makassar',year:'numeric',month:'2-digit',day:'2-digit'});
export const baliDate=(date:Date|string=new Date())=>baliDateFormatter.format(new Date(date));
export function shiftDate(date:string,days:number){const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
export function monday(date:string){return shiftDate(date,-((new Date(`${date}T12:00:00Z`).getUTCDay()+6)%7))}
export const weeklyDate=(date:Date|string=new Date(),timeZone='Asia/Makassar')=>timeZone==='Asia/Makassar'?baliDate(date):fovynDateKey(timeZone,new Date(date));
export const weekStart=(date:Date|string=new Date(),timeZone='Asia/Makassar')=>monday(weeklyDate(date,timeZone));
export const baliTimestamp=(date:string)=>new Date(`${date}T00:00:00+08:00`).toISOString();
export type WeeklyEntry={id:string;category_key:string;amount:number;occurred_at:string;book_id:string|null;medium:'reading'|'audiobook'|null};
export type TrainingWeekEntry={id:string;performed_on:string;session_type:string|null;duration_min?:number|null;workout_type?:string};
/** Legacy weekly workout counters stay editable but are not counted on days
 * where a detailed training record exists. A new workout must use Training. */
export function isTrainingCategory(key:string){return key==='gym'||key==='mobility'}
export function legacyTrainingOverlap(entry:WeeklyEntry,training:TrainingWeekEntry[],timeZone='Asia/Makassar'){return isTrainingCategory(entry.category_key)&&training.some(t=>t.performed_on===weeklyDate(entry.occurred_at,timeZone)&&(entry.category_key==='gym'?t.session_type!=='rehab':t.session_type==='rehab'))}
export type WeeklyDestination={source:'hobby_entries'|'tracking_records'|'cardio_entries';id:string;name:string;unit:string;module?:string;measureType?:string};
export function matchesWeeklyCategory(category:WeeklyCategory,sourceName:string,sourceKey?:string|null){const known=categoryKeyForName(sourceName);return category.key===sourceKey||category.key===known||normaliseActivityName(category.name)===normaliseActivityName(sourceName)||normaliseActivityName(category.key)===normaliseActivityName(sourceName)}
export function weeklyAmountForUnit(amount:number,kind:WeeklyCategory['kind'],unit:string){
 const u=unit.trim().toLowerCase();
 if(kind==='time')return ['min','minute','minutes'].includes(u)?amount:['h','hr','hrs','hour','hours'].includes(u)?amount/60:['s','sec','second','seconds'].includes(u)?amount*60:null;
 return ['count','counts','session','sessions','occasion','occasions','times','each','unit','units'].includes(u)?amount:null;
}
export function weeklyDestinationAmount(amount:number,category:WeeklyCategory,destination:WeeklyDestination){
 if(destination.measureType&&destination.measureType!==(category.kind==='time'?'duration':'count'))return null;
 return weeklyAmountForUnit(amount,category.kind,destination.unit)??(category.kind==='count'&&destination.measureType==='count'&&normaliseActivityName(category.unit)===normaliseActivityName(destination.unit)?amount:null);
}
export function chooseWeeklyDestination(category:WeeklyCategory,options:WeeklyDestination[]){
 if(category.key==='reading'||isTrainingCategory(category.key))return null;
 const choices=options.filter(d=>(category.sourceBinding?category.sourceBinding.source===d.source&&category.sourceBinding.id===d.id:matchesWeeklyCategory(category,d.name,`${d.source==='hobby_entries'?'hobby':'tracker'}:${d.id}`))&&weeklyDestinationAmount(1,category,d)!=null);
 if(choices.length>1)throw new Error('More than one configured source matches this activity. Open its individual module to choose the correct item.');
 if(!choices.length&&category.sourceBinding)throw new Error('The linked activity is no longer available with a compatible measurement. Open its original module.');
 return choices[0]??null;
}
export function weeklyTotal(category:WeeklyCategory,entries:WeeklyEntry[],training:TrainingWeekEntry[],existing:WeeklyEntry[]=[],timeZone='Asia/Makassar'){
 const manual=entries.filter(e=>e.category_key===category.key);
 const source=training.filter(e=>category.key==='gym'?e.session_type!=='rehab':category.key==='mobility'?e.session_type==='rehab':false);
 // Workout/rehab records are authoritative. A manual session is a fallback on days without a corresponding detailed record.
 const days=new Set(source.map(e=>e.performed_on));
 const integrated=existing.filter(e=>e.category_key===category.key);
 const total=manual.filter(e=>days.size===0||!days.has(weeklyDate(e.occurred_at,timeZone))).reduce((sum,e)=>sum+Number(e.amount),0)+source.length+integrated.reduce((sum,e)=>sum+Number(e.amount),0);
 return category.kind==='time'&&category.unit==='hours'?total/60:total;
}
export const presets=(category:WeeklyCategory)=>category.kind==='count'?[1]:category.key==='reading'?[15,30,45,60]:category.key==='nads'?[60,120]:[30,60];
export const displayAmount=(value:number)=>Number(value.toFixed(2)).toString();
export function metricCategory(name:string,unit:string|null){const key=name.trim().toLowerCase();return ['reading','piano','ps5','nads'].includes(key)&&['min','minute','minutes','h','hr','hours'].includes(unit??'')?key:null}
export function validateCategory(c:WeeklyCategory){if(!c.name.trim()||!c.unit.trim()||!Number.isFinite(c.target)||!Number.isFinite(c.maximum)||c.target<=0||c.maximum<c.target)throw new Error('Enter a name, unit, positive target and a display maximum at least as large as the target.');}
export type GoalVersion={effective_week:string;categories:WeeklyCategory[]};
export function categoriesForWeek(versions:GoalVersion[],week:string){return [...versions].filter(v=>v.effective_week<=week).sort((a,b)=>b.effective_week.localeCompare(a.effective_week))[0]?.categories??weeklyDefaults;}
export function categoryForWeek(versions:GoalVersion[],week:string,key:string){return categoriesForWeek(versions,week).find(c=>c.key===key)??weeklyDefaults.find(c=>c.key===key)??weeklyCaptureCategories.find(c=>c.key===key)}
