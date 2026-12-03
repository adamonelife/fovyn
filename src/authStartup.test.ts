import {describe,it,expect} from 'vitest';
import {withAuthDeadline} from './authStartup';

describe('startup authentication deadline',()=>{
 it('preserves successful session restoration or a signed-out result',async()=>{
  await expect(withAuthDeadline(Promise.resolve({session:null}),20)).resolves.toEqual({session:null});
  await expect(withAuthDeadline(Promise.resolve({session:'fixture'}),20)).resolves.toEqual({session:'fixture'});
 });
 it('surfaces rejected restoration instead of leaving the loading state',async()=>{
  await expect(withAuthDeadline(Promise.reject(new Error('bridge unavailable')),20)).rejects.toThrow('bridge unavailable');
 });
 it('bounds permanently pending restoration',async()=>{
  await expect(withAuthDeadline(new Promise(()=>{}),10)).rejects.toThrow('did not respond');
 });
});
