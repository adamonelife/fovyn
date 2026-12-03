import {describe,it,expect,vi} from 'vitest';
import {createClient} from '@supabase/supabase-js';
import {createNativeAuthOptions,getNativeAuthOptions,nativeStorageKey,type NativeAuthMessagePort} from './nativeAuth';

function fakePort(){
 const calls:any[]=[];const values=new Map<string,string>();let held=false;const waiting:any[]=[];
 const reply=(request:any,ok:boolean,value:unknown,code?:string)=>queueMicrotask(()=>port.onmessage?.({data:JSON.stringify({id:request.id,ok,value,code})}));
 const port:NativeAuthMessagePort={onmessage:null,postMessage(raw){
  const request=JSON.parse(raw);calls.push(request);let result:unknown=null;let ok=true;let code:string|undefined;
  if(request.operation==='acquire'){if(held){if(request.timeout!==0){waiting.push(request);return}ok=false;code='lock_timeout'}else{held=true;result='lease-id'}}
  else if(request.operation==='release'){held=false;const next=waiting.shift();if(next){held=true;reply(next,true,'lease-id')}}
  else if(request.operation==='get')result=values.get(request.key)??null;
  else if(request.operation==='set')values.set(request.key,request.value);
  else if(request.operation==='remove')values.delete(request.key);
  reply(request,ok,result,code);
 }};
 return {port,calls,values,hold:()=>{held=true}};
}

describe('unified native authentication adapter',()=>{
 it('keeps a normal browser on existing auth storage',()=>expect(getNativeAuthOptions({location:{origin:'https://fovyn-plum.vercel.app'},navigator:{userAgent:'browser'}} as never)).toBeUndefined());
 it('fails closed if native origin or bridge is unavailable',()=>{
  expect(()=>getNativeAuthOptions({location:{origin:'https://evil.example'},navigator:{userAgent:'FovynUnified/2.2'}} as never)).toThrow();
  expect(()=>getNativeAuthOptions({location:{origin:'https://fovyn-plum.vercel.app'},navigator:{userAgent:'FovynUnified/2.2'}} as never)).toThrow();
 });
 it('uses native storage without duplicating web local storage',async()=>{
  const f=fakePort(),a=createNativeAuthOptions(f.port);
  await a.storage.setItem(nativeStorageKey,'session');expect(await a.storage.getItem(nativeStorageKey)).toBe('session');
  await a.storage.removeItem(nativeStorageKey);expect(await a.storage.getItem(nativeStorageKey)).toBeNull();
 });
 it('holds the same native lock through reads and refresh writes',async()=>{
  const f=fakePort(),a=createNativeAuthOptions(f.port);
  await a.lock('key',100,async()=>{await a.storage.getItem(nativeStorageKey);await a.storage.setItem(nativeStorageKey,'rotated')});
  expect(f.calls.map(x=>x.operation)).toEqual(['acquire','get','set','release']);
  expect(f.calls.slice(1).every(x=>x.lease==='lease-id')).toBe(true);
 });
 it('releases the lease when a client operation fails or is cancelled',async()=>{
  const f=fakePort(),a=createNativeAuthOptions(f.port);
  await expect(a.lock('key',-1,async()=>{throw new Error('cancelled')})).rejects.toThrow('cancelled');
  expect(f.calls.at(-1)?.operation).toBe('release');
 });
 it('does not run auth operations if another refresh holds the lock',async()=>{
  const f=fakePort(),a=createNativeAuthOptions(f.port);f.hold();const fn=vi.fn(async()=>1);
  await expect(a.lock('key',0,fn)).rejects.toMatchObject({isAcquireTimeout:true});expect(fn).not.toHaveBeenCalled();
 });
 it('omits absent leases so Android JSON cannot interpret null as a real token',async()=>{
  const f=fakePort(),a=createNativeAuthOptions(f.port);
  await a.storage.getItem(nativeStorageKey);
  await a.lock('key',100,async()=>{});
  expect(f.calls[0]).not.toHaveProperty('lease');
  expect(f.calls[1]).not.toHaveProperty('lease');
 });
 it('times out a dropped native response instead of leaving launch pending forever',async()=>{
  const calls:any[]=[];
  const port:NativeAuthMessagePort={onmessage:null,postMessage(raw){calls.push(JSON.parse(raw))}};
  const a=createNativeAuthOptions(port,10);
  await expect(a.storage.getItem(nativeStorageKey)).rejects.toThrow('did not respond');
  await expect(a.lock('key',-1,async()=>{})).rejects.toThrow('did not respond');
  expect(calls.at(-1)).toMatchObject({operation:'cancel',target:calls[1].id});
 });
 it('ignores a late timed-out reply and resolves a subsequent read',async()=>{
  const calls:any[]=[];
  const port:NativeAuthMessagePort={onmessage:null,postMessage(raw){calls.push(JSON.parse(raw))}};
  const a=createNativeAuthOptions(port,10);
  await expect(a.storage.getItem(nativeStorageKey)).rejects.toThrow('did not respond');
  const next=a.storage.getItem(nativeStorageKey);
  port.onmessage?.({data:JSON.stringify({id:calls[0].id,ok:true,value:'stale'})});
  port.onmessage?.({data:JSON.stringify({id:calls[1].id,ok:true,value:null})});
  await expect(next).resolves.toBeNull();
 });
 it('integrates password sign-in, rotating refresh and local logout with actual Supabase client',async()=>{
  const f=fakePort(),a=createNativeAuthOptions(f.port);
  const user={id:'00000000-0000-4000-8000-000000000001',aud:'authenticated',role:'authenticated',email:'test@example.invalid',app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
  const now=Math.floor(Date.now()/1000);
  const session=(refresh:string)=>({access_token:'fixture.'+Buffer.from(JSON.stringify({sub:user.id,session_id:'00000000-0000-4000-8000-000000000002',exp:now+3600})).toString('base64url')+'.signature',refresh_token:refresh,expires_in:3600,expires_at:now+3600,token_type:'bearer',user});
  const request=vi.fn(async(input:RequestInfo|URL)=>{
   const url=String(input);
   if(url.includes('grant_type=password'))return Response.json(session('old-fixture'));
   if(url.includes('grant_type=refresh_token'))return Response.json(session('rotated-fixture'));
   if(url.includes('/logout'))return new Response(null,{status:204});
   if(url.includes('/user'))return Response.json(user);
   throw new Error('Unexpected synthetic request');
  });
  const client=createClient('https://synthetic.example.invalid','publishable-fixture',{auth:{...a,persistSession:true,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:request}});
  await client.auth.getSession();
  expect((await client.auth.signInWithPassword({email:user.email,password:'fixture-password'})).error).toBeNull();
  expect(JSON.parse(f.values.get(nativeStorageKey)!).refresh_token).toBe('old-fixture');
  expect((await client.auth.refreshSession()).error).toBeNull();
  expect(JSON.parse(f.values.get(nativeStorageKey)!).refresh_token).toBe('rotated-fixture');
  expect((await client.auth.signOut({scope:'local'})).error).toBeNull();
  expect(f.values.has(nativeStorageKey)).toBe(false);
  expect(request.mock.calls.some(([input])=>String(input).includes('/logout?scope=local'))).toBe(true);
 });
});
