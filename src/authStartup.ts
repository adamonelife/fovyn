export const AUTH_STARTUP_TIMEOUT_MS=18_000;

/** The auth adapter may be unavailable, a native frame may have changed, or
 * the network may stall. Never let a pending session keep the UI loading. */
export async function withAuthDeadline<T>(operation:Promise<T>,timeoutMs=AUTH_STARTUP_TIMEOUT_MS):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  return await Promise.race([operation,new Promise<never>((_,reject)=>{
   timer=setTimeout(()=>reject(new Error('Fovyn authentication did not respond.')),timeoutMs);
  })]);
 }finally{if(timer!==undefined)clearTimeout(timer)}
}
