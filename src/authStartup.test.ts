import {describe,it,expect,vi} from 'vitest';
import {authDiagnostic,reportAuthDiagnostic,restoreAuthSession,withAuthDeadline} from './authStartup';

describe('startup authentication deadline',()=>{
 it('preserves successful session restoration or a signed-out result',async()=>{
  await expect(withAuthDeadline(Promise.resolve({session:null}),20)).resolves.toEqual({session:null});
  await expect(withAuthDeadline(Promise.resolve({session:'fixture'}),20)).resolves.toEqual({session:'fixture'});
 });
 it('surfaces rejected restoration instead of leaving the loading state',async()=>{
  await expect(withAuthDeadline(Promise.reject(new Error('bridge unavailable')),20)).rejects.toThrow('bridge unavailable');
 });
 it('bounds permanently pending restoration',async()=>{
  await expect(withAuthDeadline(new Promise(()=>{}),10)).rejects.toMatchObject({code:'auth_timeout'});
 });
 it('distinguishes a valid null session from initialization failures and never re-enters a failed client',async()=>{
  const getSession=vi.fn(async()=>({data:{session:null},error:null}));
  await expect(restoreAuthSession({initialize:async()=>({error:null}),getSession})).resolves.toBeNull();
  getSession.mockClear();
  const error=Object.assign(new Error('fixture'),{code:'lease_unavailable'});
  await expect(restoreAuthSession({initialize:async()=>({error}),getSession})).rejects.toBe(error);
  expect(getSession).not.toHaveBeenCalled();
 });
 it('does not misclassify native errors, expired credentials or arbitrary JS exceptions as network failures',()=>{
  expect(authDiagnostic({code:'storage_unavailable'})).toBe('storage_unavailable');
  expect(authDiagnostic({code:'bridge_timeout'})).toBe('bridge_timeout');
  expect(authDiagnostic({name:'AuthUnknownError',originalError:{code:'lease_unavailable'}})).toBe('lease_unavailable');
  expect(authDiagnostic({code:'refresh_token_not_found',status:400})).toBe('credentials_expired');
  expect(authDiagnostic({code:'invalid_credentials',status:400})).toBe('credentials_invalid');
  expect(authDiagnostic({name:'AuthRetryableFetchError'})).toBe('network_unavailable');
  expect(authDiagnostic(new TypeError('Failed to fetch'))).toBe('network_unavailable');
  expect(authDiagnostic(new TypeError('Cannot read properties of undefined'))).toBe('unknown');
 });
 it('emits a fixed diagnostic marker without the underlying exception message',()=>{
  const log=vi.spyOn(console,'info').mockImplementation(()=>{});
  reportAuthDiagnostic(authDiagnostic({code:'bridge_timeout',message:'secret-not-for-logs'}));
  expect(log).toHaveBeenCalledWith('FOVYN_AUTH_DIAGNOSTIC:bridge_timeout');
  expect(JSON.stringify(log.mock.calls)).not.toContain('secret-not-for-logs');log.mockRestore();
 });
});
