import {supabase} from './supabase';
import {fovynDateKey} from './fovynDate';
import type {PlannedOccurrence} from './plannedActivityDomain';

const sourceFields={
 weekly_activity_entries:'id,owner_id,is_test,category_key,occurred_at,deleted_at',
 training_sessions:'id,owner_id,is_test,session_type,performed_on',
 hobby_entries:'id,owner_id,is_test,hobby_id,occurred_at,deleted_at',
 tracking_records:'id,owner_id,is_test,tracker_id,occurred_at,occurrence_status,deleted_at',
 cardio_entries:'id,owner_id,is_test,tracker_id,activity,performed_on,occurred_at,deleted_at',
} as const;
type LinkedSource=keyof typeof sourceFields;
type Row=Record<string,unknown>;
const isLinkedSource=(source:string|null):source is LinkedSource=>source!==null&&Object.hasOwn(sourceFields,source);

/** Verify a persisted link against current authoritative source facts. This is
 * a presentation-level reconciliation only: no read deletes or rewrites data. */
export function compatiblePlannedActual(occurrence:PlannedOccurrence,row:Row|undefined,timeZone:string){
 if(!row||row.deleted_at||row.id!==occurrence.actualId||!isLinkedSource(occurrence.actualSource))return false;
 let fingerprint:unknown;try{fingerprint=JSON.parse(occurrence.activity.route_identity)}catch{return false}
 if(!Array.isArray(fingerprint)||fingerprint.length!==7)return false;
 const [route,source,definition,key]=fingerprint;
 if(key!==occurrence.activity.category_key)return false;
 const actualDate=typeof row.occurred_at==='string'&&Number.isFinite(Date.parse(row.occurred_at))?fovynDateKey(timeZone,new Date(row.occurred_at)):row.performed_on;
 if(actualDate!==occurrence.date)return false;
 if(occurrence.actualSource==='training_sessions')return route==='training'&&key==='gym'&&source===null&&definition===null&&row.session_type!=='rehab'||route==='rehab'&&key==='mobility'&&source==='training_sessions'&&definition===null&&row.session_type==='rehab';
 if(source!==occurrence.actualSource)return false;
 if(occurrence.actualSource==='weekly_activity_entries')return route==='weekly'&&row.category_key===key;
 if(occurrence.actualSource==='hobby_entries')return route==='hobby'&&row.hobby_id===definition;
 if(occurrence.actualSource==='tracking_records')return route==='tracker'&&row.tracker_id===definition&&(row.occurrence_status==null||row.occurrence_status==='complete');
 if(occurrence.actualSource==='cardio_entries')return route==='activity'&&(row.tracker_id??null)===(definition??null)&&(definition!==null||typeof row.activity==='string'&&row.activity.trim().toLowerCase()===occurrence.activity.label.trim().toLowerCase());
 return false;
}

export async function reconcilePlannedOccurrences(ownerId:string,isTest:boolean,occurrences:PlannedOccurrence[]):Promise<PlannedOccurrence[]>{
 const completed=occurrences.filter(item=>item.status==='completed');
 if(!completed.length)return occurrences;
 const profile=await supabase.from('profiles').select('timezone').eq('id',ownerId).maybeSingle();
 if(profile.error)throw new Error('Could not verify the account timezone for completed plans.');
 const timezone=profile.data?.timezone||'Asia/Makassar';
 const bySource=new Map<LinkedSource,Set<string>>();
 for(const occurrence of completed){if(!isLinkedSource(occurrence.actualSource)||!occurrence.actualId)continue;const ids=bySource.get(occurrence.actualSource)??new Set<string>();ids.add(occurrence.actualId);bySource.set(occurrence.actualSource,ids)}
 const verified=new Map<string,Row>();
 for(const [source,ids] of bySource){const list=[...ids];for(let offset=0;offset<list.length;offset+=100){const response=await supabase.from(source).select(sourceFields[source]).eq('owner_id',ownerId).eq('is_test',isTest).in('id',list.slice(offset,offset+100));if(response.error)throw new Error('Could not confirm linked activities. Retry Planning.');for(const raw of response.data??[]){const row=raw as unknown as Row;if(row.owner_id!==ownerId||row.is_test!==isTest||typeof row.id!=='string'||!ids.has(row.id))throw new Error('Activity ownership could not be verified.');verified.set(`${source}:${row.id}`,row)}}}
 return occurrences.map(occurrence=>occurrence.status==='completed'&&!compatiblePlannedActual(occurrence,verified.get(`${occurrence.actualSource}:${occurrence.actualId}`),timezone)?{...occurrence,status:'planned',actualId:null,actualSource:null,linkNeedsReview:true}:occurrence);
}
