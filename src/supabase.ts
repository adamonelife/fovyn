import {createClient} from '@supabase/supabase-js';
import {appConfig} from './appConfig';
import {getNativeAuthOptions,unavailableNativeAuthOptions,type NativeAuthMessagePort} from './nativeAuth';

// Missing configuration must stop the application. Never silently route a
// Development deployment to Alpha infrastructure.
const {supabaseUrl:url,supabasePublishableKey:key,environment:appEnvironment}=appConfig;
export {appEnvironment};
const nativeAuth=(()=>{if(typeof window==='undefined')return undefined;try{return getNativeAuthOptions(window as Window&{FovynNativeAuth?:NativeAuthMessagePort})}catch{return unavailableNativeAuthOptions()}})();
export const nativeAuthActive=!!nativeAuth;
export const getNativeSavedSessionState=()=>nativeAuth?.getSavedSessionState()??'unknown';
export const authRecoveryRequested=typeof window!=='undefined'&&location.pathname==='/'&&new URLSearchParams(location.search).get('auth-recovery')==='1';
const contextualFetch:typeof fetch=async(input,init={})=>{
 const headers=new Headers(init.headers);headers.set('x-fovyn-environment',appEnvironment);
 if(typeof sessionStorage!=='undefined'&&sessionStorage.getItem('fovyn-data-context')==='test')headers.set('x-fovyn-data-context','test');
 // Bound the underlying native auth HTTP request, not only the UI's wait.
 // A stalled fetch must not indefinitely hold the native refresh lock.
 const target=typeof input==='string'?input:input instanceof URL?input.href:input.url;
 if(!nativeAuthActive||!target.startsWith(`${url.replace(/\/$/,'')}/auth/v1/`))return fetch(input,{...init,headers});
 const controller=new AbortController(),upstream=init.signal??(input instanceof Request?input.signal:undefined);
 const cancel=()=>controller.abort();
 if(upstream?.aborted)cancel();else upstream?.addEventListener('abort',cancel,{once:true});
 const timer=setTimeout(cancel,8_000);
 try{return await fetch(input,{...init,headers,signal:controller.signal})}finally{clearTimeout(timer);upstream?.removeEventListener('abort',cancel)}
};
export const supabase=createClient(url,key,{
  global:{fetch:contextualFetch},
  // Production keeps normal token rotation. Local QA can open several preview
  // ports/tabs; disabling background rotation there prevents those previews
  // racing the same one-time refresh token and revoking the session family.
  auth:{autoRefreshToken:!import.meta.env.DEV,persistSession:true,detectSessionInUrl:true,...nativeAuth},
});
