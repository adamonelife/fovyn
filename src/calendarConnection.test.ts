import {describe,it,expect,vi} from 'vitest';
vi.mock('./supabase',()=>({supabase:{}}));
import {calendarAvailability,type CalendarEvent} from './calendarConnection';
const event=(startAt:string,endAt:string,busy=true):CalendarEvent=>({id:startAt,calendarId:'fixture',title:'Commitment',startAt,endAt,busy,allDay:false});
const start='2026-12-04T08:00:00Z',end='2026-12-04T14:00:00Z';
describe('calendar availability',()=>{
 it('merges overlapping busy commitments and excludes transparent events from blocking',()=>{
  const result=calendarAvailability([event('2026-12-04T07:00:00Z','2026-12-04T09:00:00Z'),event('2026-12-04T10:00:00Z','2026-12-04T11:00:00Z'),event('2026-12-04T10:30:00Z','2026-12-04T12:00:00Z'),event('2026-12-04T13:00:00Z','2026-12-04T14:00:00Z',false)],start,end,true);
  expect(result.busyMinutes).toBe(180);expect(result.known).toBe(true);expect(result.slots).toEqual([{startAt:'2026-12-04T09:00:00.000Z',endAt:'2026-12-04T10:00:00.000Z'},{startAt:'2026-12-04T12:00:00.000Z',endAt:'2026-12-04T14:00:00.000Z'}]);
 });
 it('does not equate incomplete or unconnected calendars with free time',()=>{expect(calendarAvailability([],start,end,false)).toEqual({known:false,busyMinutes:0,slots:[]});expect(calendarAvailability([event('bad',end)],start,end,true).known).toBe(false);});
 it('blocks an entire day for a busy all-day event',()=>{expect(calendarAvailability([{...event('2026-12-04T00:00:00Z','2026-12-05T00:00:00Z'),allDay:true}],start,end,true)).toEqual({known:true,busyMinutes:360,slots:[]});});
});
