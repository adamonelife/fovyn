export const AUTH_STARTUP_TIMEOUT_MS=18_000;

export type AuthDiagnosticCode='bridge_unavailable'|'bridge_timeout'|'bridge_protocol'|'lock_timeout'|'lease_unavailable'|'session_unavailable'|'storage_unavailable'|'invalid_session'|'unsupported_storage_key'|'auth_timeout'|'network_unavailable'|'credentials_expired'|'credentials_invalid'|'auth_service'|'unknown'|'session_missing'|'session_restored';
const nativeCodes=new Set<AuthDiagnosticCode>(['bridge_unavailable','bridge_timeout','bridge_protocol','lock_timeout','lease_unavailable','session_unavailable','storage_unavailable','invalid_session','unsupported_storage_key']);

/** Fixed, non-sensitive diagnostic codes only. Never send SDK errors, request
 * bodies, raw URLs, tokens, account identifiers or credentials to logcat. */
export function reportAuthDiagnostic(code:AuthDiagnosticCode):void{
 console.info(`FOVYN_AUTH_DIAGNOSTIC:${code}`);
}

export function authDiagnostic(error:unknown,depth=0):AuthDiagnosticCode{
 const e=error&&typeof error==='object'?error as {name?:string;code?:string;status?:number;message?:string;originalError?:unknown}:{};
 if(nativeCodes.has(e.code as AuthDiagnosticCode))return e.code as AuthDiagnosticCode;
 if(e.code==='auth_timeout')return 'auth_timeout';
 if(['refresh_token_not_found','refresh_token_already_used','session_not_found','session_expired','bad_jwt'].includes(e.code??'')||e.name==='AuthSessionMissingError')return 'credentials_expired';
 if(e.code==='invalid_credentials'||e.name==='AuthInvalidCredentialsError')return 'credentials_invalid';
 if(e.name==='AuthRetryableFetchError'||e.name==='AbortError'||(e.name==='TypeError'&&/failed to fetch|networkerror|network request failed|load failed/i.test(e.message??'')))return 'network_unavailable';
 if(depth<3&&e.originalError&&e.originalError!==error){const nested=authDiagnostic(e.originalError,depth+1);if(nested!=='unknown')return nested}
 if(e.status===401||e.status===403)return 'credentials_expired';
 if(e.name==='AuthApiError')return 'auth_service';
 return 'unknown';
}

const help:Record<AuthDiagnosticCode,string>={
 bridge_unavailable:'Secure Android sign-in is unavailable. Update Android System WebView, then try again.',
 bridge_timeout:'The Android secure sign-in service did not respond. Retry or sign in again.',
 bridge_protocol:'The Android secure sign-in service returned an unexpected reply. Retry or sign in again.',
 lock_timeout:'Secure session storage was busy. Retry or sign in again.',
 lease_unavailable:'The secure session lock could not be restored. Retry or sign in again.',
 session_unavailable:'Android could not access the saved session. Retry or sign in again.',
 storage_unavailable:'Android could not read the encrypted saved session. You can sign in again without clearing app data.',
 invalid_session:'The saved session could not be validated. Sign in again.',
 unsupported_storage_key:'The Android secure storage adapter needs an update. Retry or sign in again.',
 auth_timeout:'Session restoration took too long. Retry or sign in again.',
 network_unavailable:'Fovyn could not reach the sign-in service. Check your connection and retry or sign in again.',
 credentials_expired:'Your previous session is no longer valid. Please sign in again.',
 credentials_invalid:'Your email or password was not accepted. Please try again.',
 auth_service:'The sign-in service could not complete this request. Retry or sign in again.',
 unknown:'An unexpected sign-in error occurred. Retry or sign in again.',
 session_missing:'Sign in to continue.',session_restored:'Session restored.',
};
export const authDiagnosticMessage=(code:AuthDiagnosticCode)=>help[code];

/** Read the real SDK initialization result before registering an auth event
 * listener; INITIAL_SESSION may otherwise report null after a storage error. */
export async function restoreAuthSession<T>(auth:{initialize:()=>Promise<{error:unknown}>;getSession:()=>Promise<{data:{session:T|null};error:unknown}>}):Promise<T|null>{
 const initialized=await auth.initialize();
 if(initialized.error)throw initialized.error;
 const {data,error}=await auth.getSession();
 if(error)throw error;
 return data.session;
}

/** The auth adapter may be unavailable, a native frame may have changed, or
 * the network may stall. Never let a pending session keep the UI loading. */
export async function withAuthDeadline<T>(operation:Promise<T>,timeoutMs=AUTH_STARTUP_TIMEOUT_MS):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  return await Promise.race([operation,new Promise<never>((_,reject)=>{
   timer=setTimeout(()=>reject(Object.assign(new Error('Fovyn authentication did not respond.'),{code:'auth_timeout'})),timeoutMs);
  })]);
 }finally{if(timer!==undefined)clearTimeout(timer)}
}
