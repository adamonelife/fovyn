import {useEffect,useState} from 'react';
import './recovery-programmes.css';
import {Moon,RefreshCw} from 'lucide-react';
import {loadImportedSleepHistory,overlapsManualSleep,type ImportedSleepEntry,type SleepEntry} from './sleepRepository';
import {subscribeActivityChanges} from './activityInvalidation';

/** Read the same imported sources as Weekly, without creating a manual copy. */
export default function ImportedSleepPanel({limit=7,initialEntryId,manual=[]}:{limit?:number;initialEntryId?:string;manual?:SleepEntry[]}){
 const [entries,setEntries]=useState<ImportedSleepEntry[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0);
 useEffect(()=>subscribeActivityChanges(()=>setRevision(v=>v+1),['health_sleep_sessions']),[]);
 useEffect(()=>{let active=true;setLoading(true);setError('');loadImportedSleepHistory(limit,initialEntryId).then(rows=>{if(active)setEntries(rows)}).catch(e=>{if(active)setError((e as Error).message)}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[limit,initialEntryId,revision]);
 return <section className="recovery-history" aria-label="Imported sleep">
  <header><div><p className="eyebrow">HEALTH CONNECT</p><h3>Imported sleep</h3></div><button type="button" className="soft-button" disabled={loading} onClick={()=>setRevision(v=>v+1)}><RefreshCw size={15}/> Refresh</button></header>
  {loading?<p>Loading imported sleep…</p>:error?<p role="alert" className="goal-error">{error}</p>:entries.length?<div className="recovery-history-list">{entries.map(e=><article key={e.id} aria-current={e.id===initialEntryId?'true':undefined}><div><strong><Moon size={16}/> {(Number(e.duration_minutes)/60).toFixed(1)} h · {e.sleep_date}</strong><span>Health Connect</span></div><p>{new Date(e.started_at).toLocaleString()} → {new Date(e.ended_at).toLocaleString()}</p><small>{e.id===initialEntryId?'Selected from Log · ':''}Source: {e.data_origin}</small>{overlapsManualSleep(e,manual)&&<p>Also overlaps a manually logged sleep entry. Both originals remain intact; do not add their durations together.</p>}</article>)}</div>:<p>No imported sleep records yet. Sync the connected phone to update this view.</p>}
  <small>Imported records are read-only here; edits to your manual sleep log do not overwrite the Health Connect source.</small>
 </section>
}
