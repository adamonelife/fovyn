/** Invalidate derived activity views after an authoritative mutation completes.
 * Only a source name is shared, never an owner, record payload or credential. */
export const activityChangeEvent = 'fovyn:activity-changed';

export function notifyActivityChange(source:string):void {
  if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(activityChangeEvent,{detail:source}));
}

export function subscribeActivityChanges(listener:(source:string)=>void,sources?:readonly string[]):()=>void {
  if(typeof window==='undefined')return()=>{};
  const handle=(event:Event)=>{
    const source=(event as CustomEvent<unknown>).detail;
    if(typeof source==='string'&&(!sources||sources.includes(source)))listener(source);
  };
  window.addEventListener(activityChangeEvent,handle);
  return()=>window.removeEventListener(activityChangeEvent,handle);
}
