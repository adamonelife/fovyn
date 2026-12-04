import type {PlannedOccurrence} from './plannedActivityDomain';
import {loadPlannedActivities,savePlannedOccurrence} from './plannedActivityRepository';
import {shiftDateKey,fovynDateKey} from './fovynDate';
import type {ActivitySource} from './activityProjection';

/** Completion is a link to an already-confirmed module record, never an
 * alternative activity write. Every retry uses that original source ID. */
export type CompletedActivity={source:ActivitySource;id:string;date:string;categoryKey:string;routeIdentity:string;timeZone?:string;occurredAt?:string;amount?:number;unit?:string};
export type PlanCompletion={kind:'none'}|{kind:'linked';occurrence:PlannedOccurrence}|{kind:'choice';candidates:PlannedOccurrence[];reason:string}|{kind:'unavailable';reason:string};
type CompletionMatch=PlanCompletion|{kind:'ready';occurrence:PlannedOccurrence};
export type PlanReference={key:string};
export type PendingWorkoutPlanLink={actual:CompletedActivity;reference?:PlanReference};
const pendingWorkoutKey=(owner:string,isTest:boolean)=>`fovyn:pending-workout-plan:v1:${encodeURIComponent(owner)}:${isTest?'test':'live'}`;
/** A minimal same-device recovery marker for the already-saved Training ID.
 * Never stores workout notes/sets, calendar commitments or credentials. */
export function readPendingWorkoutPlanLink(owner:string,isTest:boolean):PendingWorkoutPlanLink|undefined{
 try{const raw=localStorage.getItem(pendingWorkoutKey(owner,isTest));if(!raw)return;const value=JSON.parse(raw) as PendingWorkoutPlanLink,a=value.actual;if(a?.source!=='training_sessions'||typeof a.id!=='string'||!/^[0-9a-f-]{36}$/i.test(a.id)||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(a.date)||!['gym','mobility'].includes(a.categoryKey)||typeof a.routeIdentity!=='string'||a.amount!==1||typeof a.unit!=='string'||value.reference&&typeof value.reference.key!=='string')return;return value}catch{return undefined}
}
export function keepPendingWorkoutPlanLink(owner:string,isTest:boolean,value:PendingWorkoutPlanLink){
 try{const existing=readPendingWorkoutPlanLink(owner,isTest);if(existing&&existing.actual.id!==value.actual.id)return false;localStorage.setItem(pendingWorkoutKey(owner,isTest),JSON.stringify(value));return true}catch{return false}
}
export function clearPendingWorkoutPlanLink(owner:string,isTest:boolean,id:string){
 try{if(readPendingWorkoutPlanLink(owner,isTest)?.actual.id===id)localStorage.removeItem(pendingWorkoutKey(owner,isTest))}catch{/* Recovery storage is optional; original workout remains saved. */}
}

function eligible(occurrence:PlannedOccurrence,actual:CompletedActivity){
 return occurrence.date===actual.date&&occurrence.activity.category_key===actual.categoryKey&&occurrence.activity.route_identity===actual.routeIdentity;
}
function nearPlannedTime(occurrence:PlannedOccurrence,actual:CompletedActivity){
 // A date-only Training record cannot establish a precise time. Unscheduled
 // and in-progress occurrences are intentional same-day candidates.
 if(!occurrence.startTime||occurrence.status==='in_progress')return true;
 if(!actual.occurredAt||!actual.timeZone)return actual.source==='training_sessions';
 const instant=new Date(actual.occurredAt);
 if(Number.isNaN(instant.getTime())||fovynDateKey(actual.timeZone,instant)!==actual.date)return false;
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:actual.timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(instant);
 const at=Number(parts.find(p=>p.type==='hour')?.value)*60+Number(parts.find(p=>p.type==='minute')?.value);
 const [hour,minute]=occurrence.startTime.split(':').map(Number),start=hour*60+minute;
 // Capture may record either start or finish; 60-minute allowance on each
 // side avoids brittle matching, but an unrelated distant event stays review.
 return at>=start-60&&at<=start+(occurrence.durationMinutes??0)+60;
}
function similarAmount(occurrence:PlannedOccurrence,actual:CompletedActivity){
 if(actual.amount===undefined||actual.unit===undefined)return false;
 let route:unknown;try{route=JSON.parse(actual.routeIdentity)}catch{return false}
 const measure=Array.isArray(route)?route[4]:null;
 const normalizedUnit=(unit:string)=>{const value=unit.trim().toLowerCase();return measure==='count'||measure==='specialized'?value.replace(/s$/,''):value};
 if(normalizedUnit(actual.unit)!==normalizedUnit(occurrence.activity.unit))return false;
 if(measure==='duration')return Math.abs(actual.amount-occurrence.activity.amount)<=Math.max(10,occurrence.activity.amount*.25);
 return actual.amount===occurrence.activity.amount;
}

/** Pure decision function. Never chooses between multiple possible plans. A
 * previous matched identity wins for an idempotent retry, not a new claim. */
export function matchPlanForActual(candidates:readonly PlannedOccurrence[],actual:CompletedActivity,explicit?:PlanReference):CompletionMatch{
 const linked=candidates.find(c=>c.status==='completed'&&c.actualSource===actual.source&&c.actualId===actual.id);
 if(linked){return !explicit||linked.key===explicit.key?{kind:'linked',occurrence:linked}:{kind:'unavailable',reason:'This completed activity is already linked to another plan.'};}
 const open=candidates.filter(c=>(c.status==='planned'||c.status==='in_progress')&&eligible(c,actual));
 if(explicit){const occurrence=open.find(c=>c.key===explicit.key);return occurrence?{kind:'ready',occurrence}:{kind:'unavailable',reason:'The selected plan is no longer compatible with this saved activity. Your original activity is unchanged.'};}
 if(!open.length)return{kind:'none'};
 if(open.length>1)return{kind:'choice',candidates:open,reason:'Several planned activities could match. Choose one, or keep this activity unlinked.'};
 return nearPlannedTime(open[0],actual)&&similarAmount(open[0],actual)?{kind:'ready',occurrence:open[0]}:{kind:'choice',candidates:open,reason:'The recorded amount or time differs from the plan, or could not be verified. Link only if this was the same activity.'};
}

/** Safe after-save workflow. The data API verifies the actual record, owner,
 * context, category and occurrence date; its CAS/unique constraint protects
 * concurrent claims. A link failure never changes the confirmed source. */
export async function completePlanForActual(ownerId:string,isTest:boolean,actual:CompletedActivity,explicit?:PlanReference):Promise<PlanCompletion>{
 try{
  const candidates=await loadPlannedActivities(ownerId,isTest,actual.date,shiftDateKey(actual.date,1));
  const match=matchPlanForActual(candidates,actual,explicit);
  if(match.kind!=='ready')return match;
  const occurrence=match.occurrence;
  const saved=await savePlannedOccurrence(ownerId,isTest,occurrence,{status:'completed',actualSource:actual.source,actualId:actual.id});
  return{kind:'linked',occurrence:saved};
 }catch{
  return{kind:'unavailable',reason:'Activity saved, but the plan link could not be confirmed. Retry the link only; do not log again.'};
 }
}
