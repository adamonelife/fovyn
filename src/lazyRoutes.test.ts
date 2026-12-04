import {describe,expect,it,vi} from 'vitest';
import {retryableImport} from './lazyRoutes';

describe('route code cache (no owner or data state)',()=>{
 it('coalesces concurrent preloads and navigation to a single import',async()=>{
  const importModule=vi.fn(async()=>({default:'module'}));
  const request=retryableImport(importModule);
  const first=request.load(),second=request.load();
  expect(first).toBe(second);
  expect(await first).toEqual({default:'module'});
  expect(await request.load()).toEqual({default:'module'});
  expect(importModule).toHaveBeenCalledTimes(1);
 });
 it('does not poison a later route after a failed speculative import',async()=>{
  const importModule=vi.fn<()=>Promise<{default:string}>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({default:'ready'});
  const request=retryableImport(importModule);
  await expect(request.load()).rejects.toThrow('offline');
  expect(request.resolved).toBeUndefined();
  await expect(request.load()).resolves.toEqual({default:'ready'});
  expect(importModule).toHaveBeenCalledTimes(2);
 });
 it('also retries if the first factory throws synchronously',async()=>{
  let first=true;const request=retryableImport(()=>{if(first){first=false;throw new Error('blocked')}return Promise.resolve('ready')});
  await expect(request.load()).rejects.toThrow('blocked');
  await expect(request.load()).resolves.toBe('ready');
 });
});
