import { useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { planRepository } from './adam/planRepository';
import { PlanWorkspace } from './adam/PlanWorkspace';
import { PlanEditor, type Edit } from './adam/PlanEditor';
import { ProgrammeSettings } from './adam/ProgrammeSettings';
import type { Action, Plan } from './adam/planning';
import { fovynDateKey } from './fovynDate';
import PlanningSchedule from './PlanningSchedule';
import type {PlannedOccurrence} from './plannedActivityDomain';
import './personal-plan.css';

export default function PersonalPlanModule({ownerId,isTest,openGoal,initialCategoryKey,initialDate,openCapture,openTraining}:{ownerId:string;isTest:boolean;openGoal:(id?:string)=>void;initialCategoryKey?:string;initialDate?:string;openCapture:(request:{initialCategoryKey?:string;initialDate?:string;initialAmount?:number;plannedOccurrence?:PlannedOccurrence})=>void;openTraining:(occurrence?:PlannedOccurrence)=>void}) {
 const [timezone,setTimezone]=useState<string>();const [timezoneError,setTimezoneError]=useState('');const [plan,setPlan]=useState<Plan>(); const [error,setError]=useState(''); const [notice,setNotice]=useState('');
 const [tab,setTab]=useState('schedule');const [editing,setEditing]=useState<Edit>();const [busy,setBusy]=useState(false);const [reload,setReload]=useState(0);
 const saving=useRef(false);const generation=useRef(0);const scope={ownerId,isTest};
 useEffect(()=>{const version=++generation.current;setPlan(undefined);setEditing(undefined);setError('');setNotice('');setTimezone(undefined);setTimezoneError('');
  const repo=planRepository(supabase,{ownerId,isTest});void repo.load().then(value=>{if(generation.current===version)setPlan(value)}).catch(e=>{if(generation.current===version)setError(e.message)});
  void Promise.resolve(supabase.from('profiles').select('timezone').eq('id',ownerId).single()).then(profile=>{if(profile.error)throw new Error(profile.error.message);const zone=profile.data.timezone||'Asia/Makassar';new Intl.DateTimeFormat('en',{timeZone:zone});if(generation.current===version)setTimezone(zone)}).catch(()=>{if(generation.current===version)setTimezoneError('Could not load your activity timezone. Retry before scheduling.');});
  return()=>{generation.current++};
 },[ownerId,isTest,reload]);
 async function apply(action:Action){
  if(!plan||saving.current)return false;const version=generation.current;saving.current=true;setBusy(true);setError('');setNotice('Saving…');
  try{const saved=await planRepository(supabase,scope).save(plan,action);if(generation.current!==version)return false;setPlan(saved);setNotice('Saved');return true;}
  catch(e){if(generation.current===version){setError(e instanceof Error?e.message:'Unable to save.');setNotice('Save not confirmed. Reload saved data before retrying.');}return false;}
  finally{saving.current=false;if(generation.current===version)setBusy(false);}
 }
 const today=timezone?fovynDateKey(timezone):'';
 function edit(value:Edit){if(value.kind==='goal')openGoal(value.value?.id);else setEditing(value);}
 return <div className="page-wrap personal-plan"><header className="page-head"><div><p className="eyebrow">PERSONAL PLANNING</p><h1>Planning</h1><p>Plan your time, then record what you actually do.</p></div><button className="soft-button" disabled={busy||Boolean(editing)} onClick={()=>setReload(n=>n+1)}>Refresh</button></header>
 <div className="page-tabs" aria-label="Planning sections"><button aria-pressed={tab==='schedule'} onClick={()=>setTab('schedule')}>Schedule</button><button aria-pressed={tab==='plan'} onClick={()=>setTab('plan')}>Goals & tasks</button><button aria-pressed={tab==='programme'} onClick={()=>setTab('programme')}>Programme</button></div>
 {timezoneError&&<p className="goal-error" role="alert">{timezoneError} <button className="soft-button" onClick={()=>setReload(n=>n+1)}>Retry</button></p>}
 {tab==='schedule'?timezone?<PlanningSchedule ownerId={ownerId} isTest={isTest} timezone={timezone} initialDate={initialDate} initialCategoryKey={initialCategoryKey} tasks={plan?.tasks} openCapture={openCapture} openTraining={openTraining}/>:!timezoneError&&<p role="status">Loading schedule settings…</p>:<>{error&&<p className="goal-error" role="alert">{error}</p>}<p role="status">{notice||(!plan&&!error?'Loading your plan…':'')}</p>
 {plan&&timezone&&<><fieldset className="planning-save-boundary" disabled={busy}>{tab==='plan'?<PlanWorkspace plan={plan} today={today} apply={apply} edit={edit}/>:<ProgrammeSettings programmeOnly settings={plan.settings} save={value=>apply({type:'settings',value})}/>}</fieldset>
 {editing&&<PlanEditor edit={editing} plan={plan} scope={scope} today={today} save={apply} busy={busy} error={error} close={()=>{setEditing(undefined);setError('')}}/>}</>}
 </>}
 </div>;
}
