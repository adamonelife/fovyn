/** The unified Android WebView injects this only on the trusted Alpha origin.
 * Browser authentication is unchanged; no secret or password crosses the bridge. */
type Reply={id:string;ok:boolean;value?:unknown;code?:string};
export type NativeAuthMessagePort={postMessage:(message:string)=>void;onmessage:((event:{data:string})=>void)|null};
export const nativeStorageKey='fovyn-unified-auth';
export const nativeUserAgentMarker=/\bFovynUnified\/2\.2\b/;
const trustedOrigin='https://fovyn-plum.vercel.app';

export function createNativeAuthOptions(port:NativeAuthMessagePort){
 let id=0,lease:string|null=null;
 const pending=new Map<string,{resolve:(value:unknown)=>void;reject:(error:Error)=>void}>();
 port.onmessage=event=>{
  let reply:Reply;try{reply=JSON.parse(event.data)}catch{return}
  const waiter=pending.get(reply.id);if(!waiter)return;
  pending.delete(reply.id);
  if(reply.ok)waiter.resolve(reply.value??null);
  else {const error=Object.assign(new Error(reply.code==='lock_timeout'?'Fovyn authentication is busy. Please retry.':'Secure Fovyn authentication unavailable'),{isAcquireTimeout:reply.code==='lock_timeout'});waiter.reject(error)}
 };
 const call=(operation:string,fields:Record<string,unknown>={}):Promise<unknown>=>new Promise((resolve,reject)=>{
  const requestId=String(++id);pending.set(requestId,{resolve,reject});
  try{port.postMessage(JSON.stringify({id:requestId,operation,lease,...fields}))}catch(error){pending.delete(requestId);reject(error)}
 });
 const storage={
  getItem:async(key:string)=>{const value=await call('get',{key});if(value===null||typeof value==='string')return value;throw new Error('Invalid native authentication storage response')},
  setItem:async(key:string,value:string)=>{await call('set',{key,value})},
  removeItem:async(key:string)=>{await call('remove',{key})},
 };
 const lock=async<R>(_name:string,acquireTimeout:number,fn:()=>Promise<R>):Promise<R>=>{
  const value=await call('acquire',{timeout:acquireTimeout,lease:null});
  if(typeof value!=='string'||!value)throw new Error('Secure Fovyn authentication lock unavailable');
  lease=value;
  try{return await fn()}finally{lease=null;await call('release',{lease:value})}
 };
 return {storage,storageKey:nativeStorageKey,lock};
}

export function getNativeAuthOptions(win:Pick<Window,'location'|'navigator'> & {FovynNativeAuth?:NativeAuthMessagePort}){
 const identified=nativeUserAgentMarker.test(win.navigator.userAgent);
 if(win.location.origin!==trustedOrigin){if(identified)throw new Error('Fovyn native authentication is available only on the trusted app origin.');return undefined}
 if(!identified&&!win.FovynNativeAuth)return undefined;
 if(!win.FovynNativeAuth||typeof win.FovynNativeAuth.postMessage!=='function')throw new Error('Secure Android authentication is unavailable. Update Android System WebView.');
 return createNativeAuthOptions(win.FovynNativeAuth);
}
