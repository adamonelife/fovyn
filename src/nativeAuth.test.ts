import {describe,it,expect,vi} from 'vitest';
import {createNativeAuthOptions,getNativeAuthOptions,nativeStorageKey,type NativeAuthMessagePort} from './nativeAuth';

function fakePort(){
 const calls:any[]=[];const values=new Map<string,string>();let held=false;
 const port:NativeAuthMessagePort={onmessage:null,postMessage(raw){
  const request=JSON.parse(raw);calls.push(request);let result:unknown=null;let ok=true;let code:string|undefined;
  if(request.operation==='acquire'){if(held){ok=false;code='lock_timeout'}else{held=true;result='lease-id'}}
  else if(request.operation==='release'){held=false}
  else if(request.operation==='get')result=values.get(request.key)??null;
  else if(request.operation==='set')values.set(request.key,request.value);
  else if(request.operation==='remove')values.delete(request.key);
  queueMicrotask(()=>port.onmessage?.({data:JSON.stringify({id:request.id,ok,value:result,code})}));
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
});
