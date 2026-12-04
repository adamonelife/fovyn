import {afterEach,describe,expect,it,vi} from 'vitest';
import {notifyActivityChange,subscribeActivityChanges} from './activityInvalidation';

afterEach(()=>vi.unstubAllGlobals());
describe('source mutation invalidation',()=>{
 it('filters notifications and safely unsubscribes',()=>{
  vi.stubGlobal('window',new EventTarget());
  const listener=vi.fn(),dispose=subscribeActivityChanges(listener,['weekly_activity_entries']);
  notifyActivityChange('training_sessions');
  notifyActivityChange('weekly_activity_entries');
  expect(listener).toHaveBeenCalledExactlyOnceWith('weekly_activity_entries');
  dispose();notifyActivityChange('weekly_activity_entries');
  expect(listener).toHaveBeenCalledTimes(1);
 });
 it('works in server/test contexts without a window',()=>{
  vi.stubGlobal('window',undefined);
  expect(()=>notifyActivityChange('reading_books')).not.toThrow();
  expect(()=>subscribeActivityChanges(()=>{})()).not.toThrow();
 });
});
