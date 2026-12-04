import {describe,expect,it} from 'vitest';
import {canReplaceHealthTargetDraft,healthDeviceActions,healthRefreshEligible} from './healthPresentation';

describe('Health Connect device presentation',()=>{
 it('distinguishes a read-only check from an upload on unified Android',()=>{
  const copy=healthDeviceActions(true);
  expect(copy.primaryLabel).toBe('Check data on this device');
  expect(copy.description).toContain('read-only');
  expect(copy.description).toContain('whether this installation can upload');
  expect(copy.description).not.toContain('uploads are disabled');
 });
 it('retains the existing companion flow for browser users',()=>{
  const copy=healthDeviceActions(false);
  expect(copy.primaryLabel).toContain('sync');
  expect(copy.description).toContain('existing Fovyn Health companion');
  expect(copy.description).toContain('records already imported');
 });
 it('coalesces simultaneous native focus and visibility refresh events',()=>{
  expect(healthRefreshEligible(true,true,100,5_000)).toBe(false);
  expect(healthRefreshEligible(false,false,100,101)).toBe(false);
  expect(healthRefreshEligible(false,true,100,101)).toBe(true);
  expect(healthRefreshEligible(false,false,100,2_100)).toBe(true);
 });
 it('keeps unsaved or more recent target revisions during status refresh',()=>{
  expect(canReplaceHealthTargetDraft(true,1,1)).toBe(false);
  expect(canReplaceHealthTargetDraft(false,1,2)).toBe(false);
  expect(canReplaceHealthTargetDraft(false,2,2)).toBe(true);
 });
});
