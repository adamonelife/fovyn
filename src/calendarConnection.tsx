import {useEffect,useMemo,useRef,useState} from 'react';
import {CalendarDays,RefreshCw} from 'lucide-react';
import {supabase} from './supabase';
import {fovynDateInstant} from './fovynDate';

export type CalendarSelection={id:string;title:string;primary:boolean;timezone:string|null;accessRole:string};
export type CalendarEvent={id:string;calendarId:string;title:string;startAt:string;endAt:string;allDay:boolean;startDate?:string;endDateExclusive?:string;busy:boolean};
export type CalendarStatus='loading'|'unconfigured'|'disconnected'|'connected'|'revoked'|'unavailable'|'test-disabled';
type Snapshot={status:CalendarStatus;calendars:CalendarSelection[];selectedIds:string[];events:CalendarEvent[];complete:boolean;refreshedAt?:string;error?:string;authorizationUrl?:string};
type Response=Partial<Snapshot>&{authorizationUrl?:string};
const snapshot=(status:CalendarStatus,error?:string):Snapshot=>({status,calendars:[],selectedIds:[],events:[],complete:false,error});
const statuses=new Set<CalendarStatus>(['loading','unconfigured','disconnected','connected','revoked','unavailable','test-disabled']);
function normalizeSnapshot(value:Response):Snapshot {
 const status=value.status&&statuses.has(value.status)?value.status:'unavailable';
 return {...snapshot(status),calendars:Array.isArray(value.calendars)?value.calendars:[],selectedIds:Array.isArray(value.selectedIds)?value.selectedIds:[],events:Array.isArray(value.events)?value.events:[],complete:status==='connected'&&value.complete===true,refreshedAt:value.refreshedAt,error:value.error};
}
export type CalendarConnection=Snapshot&{busy:boolean;refresh:()=>void;connect:()=>Promise<void>;disconnect:()=>Promise<void>;select:(ids:string[])=>Promise<void>};

/** No selected-customer events or calendar tokens are stored in localStorage.
 * Changing owner, Test Mode or date range immediately invalidates old events. */
export function useCalendar(ownerId:string,isTest:boolean,startDate:string,endDateExclusive:string,timezone:string):CalendarConnection {
 const key=JSON.stringify([ownerId,isTest,startDate,endDateExclusive,timezone]);
 const [state,setState]=useState<{key:string;value:Snapshot}>(()=>({key,value:snapshot(isTest?'test-disabled':'loading')}));
 const [busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const requestGeneration=useRef(0),actionLock=useRef(false),scopeKey=useRef(key);scopeKey.current=key;
 const refresh=()=>setRevision(n=>n+1);
 async function api(action:string,extra:Record<string,unknown>={},signal?:AbortSignal):Promise<Response>{
  if(isTest||!ownerId)return {status:isTest?'test-disabled':'disconnected',complete:false};
  const {data,error}=await supabase.auth.getSession();if(error||!data.session||data.session.user.id!==ownerId||scopeKey.current!==key)throw new Error('Sign in again to view your calendar.');
  const res=await fetch('/api/calendar',{method:'POST',headers:{Authorization:`Bearer ${data.session.access_token}`,'Content-Type':'application/json','x-fovyn-data-context':'real'},body:JSON.stringify({action,...extra}),credentials:'same-origin',signal,cache:'no-store'});
  let value:Response;try{value=await res.json()}catch{throw new Error('Calendar unavailable. Your availability is unknown.');}
  if(!res.ok){if(value.status==='revoked')return value;throw new Error(value.error||'Calendar unavailable. Your availability is unknown.');}return value;
 }
 const visible=state.key===key?state.value:snapshot(isTest?'test-disabled':'loading');
 useEffect(()=>{const generation=++requestGeneration.current;const controller=new AbortController();
  if(!ownerId||isTest){setState({key,value:snapshot(isTest?'test-disabled':'disconnected')});return ()=>controller.abort();}
  setState({key,value:snapshot('loading')});
  async function load(){try{const startAt=fovynDateInstant(startDate,timezone).toISOString(),endAt=fovynDateInstant(endDateExclusive,timezone).toISOString();const value=await api('events',{startAt,endAt,timezone},controller.signal);if(generation===requestGeneration.current&&!controller.signal.aborted)setState({key,value:normalizeSnapshot(value)});}catch(error){if(generation===requestGeneration.current&&!controller.signal.aborted)setState({key,value:snapshot('unavailable',error instanceof Error?error.message:'Calendar unavailable. Your availability is unknown.')});}}
  void load();return ()=>controller.abort();
 },[key,revision]);
 // Returning from Google's external browser (including the existing Android
 // HTTPS handoff) refreshes one current range. No background service/polling.
 useEffect(()=>{const update=()=>{if(document.visibilityState==='visible'&&!actionLock.current)refresh()};document.addEventListener('visibilitychange',update);return ()=>document.removeEventListener('visibilitychange',update);},[]);
 async function mutate(action:'connect'|'disconnect'|'select',extra:Record<string,unknown>={}){
  if(actionLock.current||isTest||!ownerId)return;actionLock.current=true;setBusy(true);
  const capturedKey=key;requestGeneration.current++;
  try{const value=await api(action,extra);if(scopeKey.current!==capturedKey)return;
   if(action==='connect'){
    if(typeof value.authorizationUrl!=='string')throw new Error('Google Calendar connection is not configured.');const target=new URL(value.authorizationUrl);if(target.origin!=='https://accounts.google.com'||target.pathname!=='/o/oauth2/v2/auth')throw new Error('Invalid Google sign-in link.');
    // Explicit second tap preserves the Android WebView's user-gesture gate;
    // it opens HTTPS links in the system browser, never embedded Google OAuth.
    setState({key,value:{...visible,authorizationUrl:target.toString(),error:undefined}});return;
   }
   setState({key,value:normalizeSnapshot(value)});if(action==='select')refresh();
  }catch(error){if(scopeKey.current===capturedKey)setState({key,value:{...visible,events:[],complete:false,error:error instanceof Error?error.message:'Calendar operation failed.'}});}
  finally{actionLock.current=false;setBusy(false);}
 }
 return {...visible,busy,refresh,connect:()=>mutate('connect'),disconnect:()=>mutate('disconnect'),select:ids=>mutate('select',{ids})};
}

/** Merge overlapping busy commitments; transparent events remain visible but
 * don't block time. Incomplete data cannot produce "free" suggestions. */
export function calendarAvailability(events:readonly CalendarEvent[],startAt:string,endAt:string,complete:boolean){
 const start=Date.parse(startAt),end=Date.parse(endAt);if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return {known:false,busyMinutes:0,slots:[] as {startAt:string;endAt:string}[]};
 if(events.some(e=>!Number.isFinite(Date.parse(e.startAt))||!Number.isFinite(Date.parse(e.endAt))||Date.parse(e.endAt)<=Date.parse(e.startAt)))complete=false;
 const busy=events.filter(e=>e.busy).map(e=>({start:Math.max(start,Date.parse(e.startAt)),end:Math.min(end,Date.parse(e.endAt))})).filter(e=>e.end>e.start).sort((a,b)=>a.start-b.start),merged:{start:number;end:number}[]=[];
 for(const interval of busy){const last=merged[merged.length-1];if(last&&interval.start<=last.end)last.end=Math.max(last.end,interval.end);else merged.push({...interval});}
 const busyMinutes=merged.reduce((n,e)=>n+(e.end-e.start)/60000,0),slots:{startAt:string;endAt:string}[]=[];
 if(complete){let cursor=start;for(const interval of merged){if(interval.start>cursor)slots.push({startAt:new Date(cursor).toISOString(),endAt:new Date(interval.start).toISOString()});cursor=interval.end;}if(cursor<end)slots.push({startAt:new Date(cursor).toISOString(),endAt:new Date(end).toISOString()});}
 return {known:complete,busyMinutes,slots};
}

/** Small read-only integration panel inside the Planning experience. */
export function CalendarConnectionPanel({calendar}:{calendar:CalendarConnection}){
 const [show,setShow]=useState(false),[selection,setSelection]=useState<string[]>(calendar.selectedIds);
 const selectedKey=calendar.selectedIds.join('\u0000');useEffect(()=>setSelection(calendar.selectedIds),[selectedKey]);
 const changed=useMemo(()=>selection.length!==calendar.selectedIds.length||selection.some(id=>!calendar.selectedIds.includes(id)),[selection,selectedKey]);
 return <section className="v26-calendar-connection" aria-label="Google Calendar connection">
   <button className="soft-button" type="button" aria-expanded={show} onClick={()=>setShow(v=>!v)}><CalendarDays size={16}/> Google Calendar · {calendar.status==='connected'?'Connected':calendar.status==='unconfigured'?'Not configured':calendar.status==='test-disabled'?'Test Mode':calendar.status==='loading'?'Loading':calendar.status==='revoked'?'Reconnect needed':calendar.status==='unavailable'?'Unavailable':'Not connected'}</button>
   {show&&<div className="ui-card">
    <p>Read-only commitments. Fovyn cannot edit Google Calendar events.</p>
    {calendar.status==='unconfigured'&&<small>Google Calendar has not been enabled for this deployment. Your schedule remains usable; availability is unknown.</small>}
    {calendar.status==='test-disabled'&&<small>Google Calendar is disabled in Test Mode.</small>}
    {(['disconnected','revoked'] as CalendarStatus[]).includes(calendar.status)&&<>{calendar.authorizationUrl?<a href={calendar.authorizationUrl} className="soft-button" referrerPolicy="no-referrer" rel="noreferrer">Continue in Google</a>:<button type="button" className="soft-button" disabled={calendar.busy} onClick={()=>void calendar.connect()}>Connect Google Calendar</button>}<small>Authorise in Google's browser screen using the Google account you choose, then return to Fovyn and refresh.</small></>}
    {calendar.status==='connected'&&<><p>Choose up to eight calendars to display and use when suggesting available time.</p>{calendar.calendars.map(c=><label key={c.id} style={{display:'flex',gap:10,alignItems:'center',minHeight:40}}><input type="checkbox" checked={selection.includes(c.id)} disabled={calendar.busy||(!selection.includes(c.id)&&selection.length>=8)} onChange={e=>setSelection(ids=>e.target.checked?[...ids,c.id]:ids.filter(id=>id!==c.id))}/><span>{c.title}{c.primary?' · Primary':''}</span></label>)}{!calendar.selectedIds.length&&<p>No calendars selected; availability unknown.</p>}{changed&&<button type="button" className="soft-button" disabled={calendar.busy} onClick={()=>void calendar.select(selection)}>Save calendar selection</button>}
    {calendar.refreshedAt&&<small>Refreshed {new Date(calendar.refreshedAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</small>}</>}
    {calendar.error&&<p role="alert">{calendar.error}</p>}
    {!['unconfigured','test-disabled'].includes(calendar.status)&&<button type="button" className="soft-button" disabled={calendar.busy||calendar.status==='loading'} onClick={calendar.refresh}><RefreshCw size={15}/> Refresh</button>}
    {['connected','revoked','unavailable'].includes(calendar.status)&&<button type="button" className="soft-button" disabled={calendar.busy} onClick={()=>void calendar.disconnect()}>Disconnect</button>}
   </div>}
   {calendar.status!=='connected'&&<small>Calendar availability is unknown.</small>}
   {calendar.status==='connected'&&!calendar.complete&&<small>Availability is unknown until selected calendars are fully read.</small>}
  </section>;
}
