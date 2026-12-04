import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import QuickCapture,{captureOptionFingerprint,type QuickCaptureProps} from './QuickCapture';
import {quickCaptureDefaultOptions} from './quickCaptureRouting';
import {startCaptureTimer,writeCaptureTimer} from './quickCaptureTime';

vi.mock('./supabase',()=>({supabase:{}}));

const owner='synthetic-capture-owner';
const simpleStorage=()=>{const store=new Map<string,string>();return{getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>{store.set(key,value)},removeItem:(key:string)=>{store.delete(key)},clear:()=>store.clear()}};
const base:QuickCaptureProps={ownerId:owner,isTest:true,timezone:'Asia/Makassar',close:()=>{},openTraining:()=>{},openNutrition:()=>{}};
const render=(props:Partial<QuickCaptureProps>={})=>renderToStaticMarkup(<QuickCapture {...base} {...props}/>);

describe('Quick Capture presentation',()=>{
 beforeEach(()=>{vi.stubGlobal('localStorage',simpleStorage());vi.stubGlobal('sessionStorage',simpleStorage());vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-04T02:00:00Z'))});
 afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers()});

 it('opens one labelled compact dialog without fabricated recent history',()=>{
  const html=render();
  expect(html.match(/role="dialog"/g)).toHaveLength(1);
  expect(html).toContain('aria-label="Quick Capture"');
  expect(html).toContain('Workout');expect(html).toContain('Food');expect(html).toContain('Reading');expect(html).toContain('Piano');expect(html).toContain('Mobility');expect(html).toContain('Cycling');
  expect(html).not.toContain('Repeat last');expect(html).not.toContain('Frequently logged');
 });
 it('contextually opens reading with duration, current book option and accessible fixed save action',()=>{
  const html=render({initialCategoryKey:'reading',initialAmount:45});
  expect(html).toContain('15m');expect(html).toContain('30m');expect(html).toContain('45m');expect(html).toContain('60m');
  expect(html).toContain('Book (optional)');expect(html).toContain('No book');expect(html).toContain('Start timer');
  expect(html).toContain('id="quick-capture-form"');expect(html).toContain('form="quick-capture-form"');
  expect(html).toContain('Save 45 min'); // Metadata still loading; no write allowed.
  expect(html.match(/<button[^>]*form="quick-capture-form"[^>]*>/)?.[0]).toContain('disabled');
 });
 it('mobility is a single completion, not a duration or generic count form',()=>{
  const html=render({initialCategoryKey:'mobility',initialAmount:1});
  expect(html).toContain('One completed mobility session');expect(html).toContain('Save session');
  expect(html).not.toContain('Duration presets');expect(html).not.toContain('Start timer');expect(html).not.toContain('Minutes');
 });
 it('opens an explicit planned Reading occurrence while keeping actual save gated on configuration',()=>{
  const option=quickCaptureDefaultOptions.find(o=>o.key==='reading')!;
  const html=render({initialCategoryKey:'reading',initialAmount:45,initialDate:'2026-12-04',plannedOccurrence:{activity:{id:'plan',owner_id:owner,is_test:true,category_key:'reading',option_key:'reading',route_identity:captureOptionFingerprint(option),label:'Reading',amount:45,unit:'min',starts_on:'2026-12-04',start_time:'08:30',duration_minutes:45,recurrence:'none',weekdays:[],ends_on:null,created_at:'2026-12-04T00:00:00Z',updated_at:'2026-12-04T00:00:00Z'},occurrenceOn:'2026-12-04',date:'2026-12-04',startTime:'08:30',durationMinutes:45,status:'planned',actualSource:null,actualId:null,updatedAt:null,key:'plan:2026-12-04'}});
  expect(html).toContain('Completing planned Reading');expect(html).toContain('Log a different activity');expect(html).toContain('Save 45 min');expect(html.match(/<button[^>]*form="quick-capture-form"[^>]*>/)?.[0]).toContain('disabled');
 });
 it('uses historical date choice and yesterday in the configured zone',()=>{
  const yesterday=render({initialCategoryKey:'piano',initialDate:'2026-12-03'});
  expect(yesterday).toContain('Time (yesterday)');expect(yesterday).toContain('value="12:00"');
  const older=render({initialCategoryKey:'piano',initialDate:'2026-11-30'});
  expect(older).toContain('Date and time');expect(older).toContain('value="2026-11-30T12:00"');
 });
 it('recovers a pending identifier without offering a second save',()=>{
  const reading=quickCaptureDefaultOptions.find(o=>o.key==='reading')!;
  const pending={optionKey:reading.key,optionFingerprint:captureOptionFingerprint(reading),amount:30,occurredAt:'2026-12-03T02:00:00Z',clientId:'00000000-0000-4000-8000-000000000001',timeZone:'Asia/Makassar'};
  localStorage.setItem(`fovyn:quick-capture-pending:v1:${encodeURIComponent(owner)}:test`,JSON.stringify(pending));
  const html=render({initialCategoryKey:'piano'});
  expect(html).toContain('Confirming your entry');expect(html).toContain('Retry same entry');expect(html).toContain('2026-12-03');
  expect(html).not.toContain('form="quick-capture-form"');
  expect(render({ownerId:'another-owner'})).not.toContain('Retry same entry');
  expect(render({isTest:false})).not.toContain('Retry same entry');
 });
 it('fingerprints authoritative routes, not a display name or an identifier alone',()=>{
  const piano=quickCaptureDefaultOptions.find(o=>o.key==='piano')!;
  expect(captureOptionFingerprint({...piano,label:'Renamed'})).toBe(captureOptionFingerprint(piano));
  expect(captureOptionFingerprint({...piano,route:'hobby',source:'hobby_entries',sourceDefinitionId:'new-source'})).not.toBe(captureOptionFingerprint(piano));
 });
 it('recovers a timestamp-based timer on reopen and prevents a manual save until finished',()=>{
  writeCaptureTimer(owner,true,startCaptureTimer('piano',Date.now()-65*1000,'00000000-0000-4000-8000-000000000006'));
  const html=render();expect(html).toContain('00:01:05');expect(html).toContain('Pause');expect(html).toContain('Finish');
  expect(html.match(/<button[^>]*form="quick-capture-form"[^>]*>/)?.[0]).toContain('disabled');
 });
 it('offers an explicit recovery path for corrupt stored timers',()=>{
  localStorage.setItem(`fovyn:quick-capture-timer:v1:${encodeURIComponent(owner)}:test`,'invalid');
  const html=render();expect(html).toContain('Saved timer could not be recovered');expect(html).toContain('Discard saved timer');
 });
});
