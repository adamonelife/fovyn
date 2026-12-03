/** The unified Android WebView injects this only on the trusted Alpha origin.
 * Browser authentication is unchanged; no secret or password crosses the bridge. */
import {reportAuthDiagnostic,type AuthDiagnosticCode} from './authStartup';
type Reply={id:string;ok:boolean;value?:unknown;code?:string};
export type NativeAuthMessagePort={postMessage:(message:string)=>void;onmessage:((event:{data:string})=>void)|null};
export const nativeStorageKey='fovyn-unified-auth';
export const nativeUserAgentMarker=/\bFovynUnified\/2\.2\b/;
const trustedOrigin='https://fovyn-plum.vercel.app';
export const NATIVE_AUTH_REPLY_TIMEOUT_MS=15_000;

const nativeFailureCodes=new Set<AuthDiagnosticCode>(['lock_timeout','lease_unavailable','session_unavailable','storage_unavailable','invalid_session','unsupported_storage_key']);
const nativeError=(code:AuthDiagnosticCode,description:string)=>{reportAuthDiagnostic(code);return Object.assign(new Error(description),{code,isAcquireTimeout:code==='lock_timeout'})};

type SavedSessionState='unknown'|'missing'|'present'|'refresh_needed'|'invalid';
export function createNativeAuthOptions(port:NativeAuthMessagePort,replyTimeoutMs=NATIVE_AUTH_REPLY_TIMEOUT_MS,recover=false){
 let id=0,lease:string|null=null;
 let ignoreSavedSession=recover;
 let savedSessionState:SavedSessionState='unknown';
 const pending=new Map<string,{resolve:(value:unknown)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
 port.onmessage=event=>{
  let reply:Reply;try{reply=JSON.parse(event.data)}catch{return}
  const waiter=pending.get(reply.id);if(!waiter)return;
  pending.delete(reply.id);
  clearTimeout(waiter.timer);
  if(reply.ok)waiter.resolve(reply.value??null);
  else waiter.reject(nativeError(nativeFailureCodes.has(reply.code as AuthDiagnosticCode)?reply.code as AuthDiagnosticCode:'session_unavailable','Secure Fovyn authentication unavailable'));
 };
 const call=(operation:string,fields:Record<string,unknown>={}):Promise<unknown>=>new Promise((resolve,reject)=>{
  const requestId=String(++id);
  const timer=setTimeout(()=>{
   pending.delete(requestId);
   // Release only a lease obtained for this abandoned acquisition. Never
   // release a worker's lock or a subsequent request's lease.
   if(operation==='acquire')try{port.postMessage(JSON.stringify({id:String(++id),operation:'cancel',target:requestId}))}catch{/* bridge unavailable */}
   reject(nativeError('bridge_timeout','Secure Android authentication did not respond. Retry Fovyn.'));
  },replyTimeoutMs);
  pending.set(requestId,{resolve,reject,timer});
  // Android's org.json may coerce explicit JSON null into the literal "null";
  // omit absent leases and let the receiver validate nullable legacy messages.
  const request={id:requestId,operation,...(lease?{lease}:{}),...fields};
  if(request.lease===null)delete request.lease;
  try{port.postMessage(JSON.stringify(request))}catch{pending.delete(requestId);clearTimeout(timer);reject(nativeError('bridge_unavailable','Secure Android authentication bridge unavailable'))}
 });
 const storage={
  // A user explicitly selected Sign In after restore failed. Start this new
  // client without reading the old session; do not erase its encrypted data.
  // New authenticated data replaces it only after a successful secure write.
  getItem:async(key:string)=>{
   if(ignoreSavedSession)return null;
   const value=await call('get',{key});
   if(value!==null&&typeof value!=='string')throw nativeError('bridge_protocol','Invalid native authentication storage response');
   if(key===nativeStorageKey){
    if(value===null&&savedSessionState==='unknown')savedSessionState='missing';
    else if(typeof value==='string')try{
     const saved=JSON.parse(value) as {access_token?:unknown;refresh_token?:unknown;expires_at?:unknown};
     if(typeof saved?.access_token!=='string'||typeof saved?.refresh_token!=='string'||typeof saved?.expires_at!=='number')savedSessionState='invalid';
     else savedSessionState=saved.expires_at*1000<=Date.now()+90_000?'refresh_needed':'present';
    }catch{savedSessionState='invalid'}
   }
   return value;
  },
  setItem:async(key:string,value:string)=>{await call('set',{key,value});if(key===nativeStorageKey)ignoreSavedSession=false},
  removeItem:async(key:string)=>{if(!ignoreSavedSession)await call('remove',{key})},
 };
 const lock=async<R>(_name:string,acquireTimeout:number,fn:()=>Promise<R>):Promise<R>=>{
  const value=await call('acquire',{timeout:acquireTimeout,lease:null});
  if(typeof value!=='string'||!value)throw nativeError('bridge_protocol','Secure Fovyn authentication lock unavailable');
  lease=value;
  try{return await fn()}finally{lease=null;await call('release',{lease:value})}
 };
 return {storage,storageKey:nativeStorageKey,lock,getSavedSessionState:()=>savedSessionState};
}

/** Keep the app on a usable, explicit auth error screen on unsupported native
 * WebViews. Never fall back to unencrypted browser storage in a native app. */
export function unavailableNativeAuthOptions(){
 const unavailable=async()=>{throw nativeError('bridge_unavailable','Secure Android authentication bridge unavailable')};
 return {storage:{getItem:unavailable,setItem:unavailable,removeItem:unavailable},storageKey:nativeStorageKey,lock:async<R>(_name:string,_timeout:number,fn:()=>Promise<R>)=>fn(),getSavedSessionState:():SavedSessionState=>'unknown'};
}

export function getNativeAuthOptions(win:Pick<Window,'location'|'navigator'> & {FovynNativeAuth?:NativeAuthMessagePort}){
 const identified=nativeUserAgentMarker.test(win.navigator.userAgent);
 if(win.location.origin!==trustedOrigin){if(identified)throw new Error('Fovyn native authentication is available only on the trusted app origin.');return undefined}
 if(!identified&&!win.FovynNativeAuth)return undefined;
 if(!win.FovynNativeAuth||typeof win.FovynNativeAuth.postMessage!=='function')throw new Error('Secure Android authentication is unavailable. Update Android System WebView.');
 return createNativeAuthOptions(win.FovynNativeAuth,NATIVE_AUTH_REPLY_TIMEOUT_MS,win.location.pathname==='/'&&new URLSearchParams(win.location.search).get('auth-recovery')==='1');
}
