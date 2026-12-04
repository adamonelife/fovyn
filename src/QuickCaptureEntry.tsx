import {useEffect,useState} from 'react';
import QuickCapture,{type QuickCaptureProps} from './QuickCapture';
import {loadWeeklyTimezone} from './weeklyRepository';
import {DialogLayer} from './ui';

/** Resolve the account's configured timezone before showing date defaults or
 * enabling writes. Never silently substitute Bali while a profile read fails. */
export default function QuickCaptureEntry(props:QuickCaptureProps){
 const [timezone,setTimezone]=useState<string>(),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 useEffect(()=>{let active=true;setTimezone(undefined);setError('');void loadWeeklyTimezone(props.ownerId).then(zone=>{if(active){new Intl.DateTimeFormat('en',{timeZone:zone});setTimezone(zone)}}).catch(()=>{if(active)setError('Could not read your activity timezone. Retry before recording an activity.')});return()=>{active=false}},[props.ownerId,props.isTest,revision]);
 if(timezone)return <QuickCapture {...props} timezone={timezone}/>;
 return <DialogLayer title="Quick Capture" close={props.close} className="sheet-shade" dismissOnBackdrop><section className="goal-sheet weekly-form"><button type="button" className="sheet-close" aria-label="Close Quick Capture" onClick={props.close}>×</button><h2>Quick Capture</h2>{error?<><p role="alert">{error}</p><button type="button" className="save-record" onClick={()=>setRevision(n=>n+1)}>Retry</button></>:<p role="status">Getting your activity settings…</p>}</section></DialogLayer>;
}
