import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {Activity,Check,RefreshCw,Smartphone} from 'lucide-react';
import {defaultHealthTargets,loadHealthSettings,openCompanion,saveHealthTargets,type HealthTargets} from './healthRepository';
import {healthSyncLabel} from './healthDomain';
import {nativeUserAgentMarker} from './nativeAuth';
import {canReplaceHealthTargetDraft,healthDeviceActions,healthRefreshEligible} from './healthPresentation';

const fields: {key:keyof HealthTargets;label:string;min:number;max?:number;step?:number}[]=[
 {key:'actual_steps_daily',label:'Actual steps / day',min:100},
 {key:'activity_equivalent_daily',label:'Activity equivalent / day',min:100},
 {key:'active_calories_daily',label:'Active calories / day',min:10},
 {key:'sleep_hours_daily',label:'Sleep hours / day',min:1,max:16,step:0.25},
 {key:'exercise_minutes_weekly',label:'Exercise minutes / week',min:1},
];
type TargetDraft=Record<keyof HealthTargets,string>;
const toDraft=(targets:HealthTargets)=>Object.fromEntries(fields.map(({key})=>[key,String(targets[key])])) as TargetDraft;

export default function HealthConnectionPanel(){
 const unified=nativeUserAgentMarker.test(navigator.userAgent);
 const device=healthDeviceActions(unified);
 const [data,setData]=useState<Awaited<ReturnType<typeof loadHealthSettings>>>();
 const [targets,setTargets]=useState<TargetDraft>(()=>toDraft(defaultHealthTargets));
 const [loadError,setLoadError]=useState('');
 const [saveError,setSaveError]=useState('');
 const [notice,setNotice]=useState('');
 const [refreshing,setRefreshing]=useState(false);
 const [saving,setSaving]=useState(false);
 const [dirty,setDirty]=useState(false);
 const editRevision=useRef(0);
 const dirtyRef=useRef(false);
 const mounted=useRef(false);
 const inFlight=useRef(false);
 const lastStartedAt=useRef(0);
 const saveInFlight=useRef(false);

 const load=useCallback(async(force=false)=>{
  if(!healthRefreshEligible(inFlight.current,force,lastStartedAt.current,Date.now()))return;
  inFlight.current=true;lastStartedAt.current=Date.now();setRefreshing(true);
  const revision=editRevision.current;
  try{
   const next=await loadHealthSettings();
   if(!mounted.current)return;
   setData(next);setLoadError('');
   // Returning from Android permissions and visible-page refresh must never
   // replace a target that the user is currently editing.
   if(canReplaceHealthTargetDraft(dirtyRef.current,revision,editRevision.current))setTargets(toDraft(next.targets));
  }catch(e){if(mounted.current)setLoadError((e as Error).message)}
  finally{inFlight.current=false;if(mounted.current)setRefreshing(false)}
 },[]);

 useEffect(()=>{
  mounted.current=true;void load(true);
  const visible=()=>{if(document.visibilityState==='visible')void load()};
  const timer=window.setInterval(visible,30_000);
  window.addEventListener('focus',visible);document.addEventListener('visibilitychange',visible);
  return()=>{mounted.current=false;clearInterval(timer);window.removeEventListener('focus',visible);document.removeEventListener('visibilitychange',visible)};
 },[load]);

 const changeTarget=(key:keyof HealthTargets,value:string)=>{
  editRevision.current++;dirtyRef.current=true;setDirty(true);setNotice('');setSaveError('');
  setTargets(current=>({...current,[key]:value}));
 };
 const save=async(event:FormEvent)=>{
  event.preventDefault();
  if(saveInFlight.current||!data||!dirtyRef.current)return;
  saveInFlight.current=true;setSaving(true);setSaveError('');setNotice('');
  const revision=editRevision.current;
  try{
   const next=Object.fromEntries(fields.map(({key})=>[key,Number(targets[key])])) as HealthTargets;
   await saveHealthTargets(next);
   if(!mounted.current)return;
   if(revision===editRevision.current){
    dirtyRef.current=false;setDirty(false);editRevision.current++;
    setNotice('Health targets saved.');
   }
   setData(current=>current?{...current,targets:next}:current);
  }catch(e){if(mounted.current)setSaveError((e as Error).message)}
  finally{saveInFlight.current=false;if(mounted.current)setSaving(false)}
 };

 const primary=data?.connections.find(x=>x.is_primary)??data?.connections[0];
 const label=healthSyncLabel(primary?.last_successful_sync_at??null,primary?.last_sync_status??'never',data?.request?.status);
 const statusClass=primary?.last_error?'error':data?.request?.status==='pending'||!primary?'pending':'';
 return <section className="settings-panel health-settings">
  <div className="settings-title"><div><p className="eyebrow">SAMSUNG HEALTH</p><h2>Health Connect</h2></div><Activity aria-hidden="true"/></div>
  <div className={`health-connection-state ${statusClass}`} role="status" aria-live="polite">
   <span className="health-connection-device">{primary?<Check aria-hidden="true"/>:<Smartphone aria-hidden="true"/>}{primary?primary.device_name:data?'No recorded sync connection':loadError?'Import status unavailable':'Checking imported records…'}</span>
   {data&&<strong>{label}</strong>}
   {primary?<small>Last successful import: {primary.last_successful_sync_at?new Date(primary.last_successful_sync_at).toLocaleString():'Not synced yet'}{primary.app_version?` · App ${primary.app_version}`:''}</small>:data&&<small>Connect one primary Samsung phone for Health Connect imports.</small>}
   {primary?.last_sync_trigger&&<small>Last trigger: {primary.last_sync_trigger.replaceAll('_',' ')}</small>}
   {!!primary?.permissions?.length&&<small>Last reported permissions: {primary.permissions.length}. Check current access on your device.</small>}
   {primary?.last_error&&<small className="health-state-warning">Last import issue: {primary.last_error}</small>}
   {data&&loadError&&<small className="health-state-warning">Showing the last successfully loaded import status.</small>}
  </div>
  {data&&<div className="health-import-summary" aria-label="Imported Health Connect records">
   <span><b>{data.recordCounts.daily}</b>Daily summaries</span><span><b>{data.recordCounts.exercises}</b>Exercise sessions</span><span><b>{data.recordCounts.sleep}</b>Sleep sessions</span><span><b>{data.recordCounts.heartRateDays}</b>Heart-rate days</span>
  </div>}
  <div className="health-device-panel">
   <h3>{device.heading}</h3>
   <p className="panel-copy">{device.description}</p>
   <div className="health-actions">
    <button type="button" className="health-primary-action" onClick={()=>openCompanion('sync')}><RefreshCw aria-hidden="true"/>{device.primaryLabel}</button>
    <button type="button" onClick={()=>openCompanion('permissions')}><Smartphone aria-hidden="true"/>{device.secondaryLabel}</button>
    <button type="button" onClick={()=>void load(true)} disabled={refreshing}><RefreshCw aria-hidden="true"/>{refreshing?'Refreshing…':'Refresh status'}</button>
   </div>
  </div>
  {loadError&&<p role="alert" className="goal-error">Could not refresh Health Connect: {loadError}</p>}
  <details className="health-targets" onToggle={()=>{if(!data)void load()}}>
   <summary>Health targets</summary>
   <p className="panel-copy">Measured steps and cycling estimates are separate. Workout calories are not added to daily active calories.</p>
   <form onSubmit={save} noValidate>
    <div className="health-target-grid">{fields.map(field=><label key={field.key}>{field.label}<input type="number" inputMode="decimal" required min={field.min} max={field.max} step={field.step??1} value={targets[field.key]} disabled={!data||saving} onChange={e=>changeTarget(field.key,e.target.value)}/></label>)}</div>
    {saveError&&<p role="alert" className="goal-error">{saveError}</p>}
    {notice&&<p role="status" className="settings-notice">{notice}</p>}
    <button type="submit" className="soft-button" disabled={!data||saving||!dirty}>{saving?'Saving…':'Save health targets'}</button>
   </form>
  </details>
 </section>
}
