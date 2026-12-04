import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {ActivityFact} from './activityProjection';
import type {QuickCaptureOption} from './quickCaptureRouting';

type Row=Record<string,unknown>;
const db=vi.hoisted(()=>({rows:{} as Record<string,Row[]>,calls:[] as {table:string;filters:Record<string,unknown>;limit?:number}[],ignoreScope:false}));
vi.mock('./supabase',()=>({supabase:{from(table:string){
 let rows=[...(db.rows[table]??[])],limit:number|undefined;
 const filters:Record<string,unknown>={},sorts:{key:string;ascending:boolean}[]=[];
 const cmp=(a:unknown,b:unknown)=>String(a??'').localeCompare(String(b??''));
 const match=(key:string,value:unknown,compare:(a:unknown,b:unknown)=>boolean,operator:string)=>{filters[`${operator}:${key}`]=value;if(!db.ignoreScope||!['owner_id','is_test'].includes(key))rows=rows.filter(r=>compare(r[key],value));return query};
 const query={select:()=>query,eq:(key:string,value:unknown)=>match(key,value,(a,b)=>a===b,'eq'),is:(key:string,value:unknown)=>match(key,value,(a,b)=>(a??null)===(b??null),'is'),in:(key:string,values:unknown[])=>match(key,values,a=>values.includes(a),'in'),gte:(key:string,value:unknown)=>match(key,value,(a,b)=>cmp(a,b)>=0,'gte'),gt:(key:string,value:unknown)=>match(key,value,(a,b)=>cmp(a,b)>0,'gt'),lte:(key:string,value:unknown)=>match(key,value,(a,b)=>cmp(a,b)<=0,'lte'),or:()=>query,order:(key:string,options?:{ascending?:boolean})=>{sorts.push({key,ascending:options?.ascending!==false});return query},limit:(num:number)=>{limit=num;return query},then(resolve:(result:unknown)=>void){
  rows.sort((a,b)=>{for(const s of sorts){const n=cmp(a[s.key],b[s.key]);if(n)return s.ascending?n:-n}return 0});db.calls.push({table,filters,limit});resolve({data:rows.slice(0,limit??rows.length),error:null});
 }};return query;
}}}));

import {deriveQuickCaptureRecents,frequentQuickCaptureRecents,loadQuickCaptureRecents,matchQuickCaptureRecent,readQuickCaptureFavourites,recentAmountForOption,toggleQuickCaptureFavourite,QUICK_CAPTURE_HISTORY_LIMIT} from './quickCaptureRecents';
const time=new Date('2026-12-04T04:00:00Z'),old='2026-12-03T01:00:00Z',latest='2026-12-04T02:00:00Z';
const source=(id:string,extra:Partial<ActivityFact>={}):ActivityFact=>({source:'weekly_activity_entries',sourceId:id,ownerId:'owner',identity:'weekly_activity_entries:'+id,categoryKey:'reading',module:'reading',quantity:30,unit:'min',timeKnown:true,dateKey:'2026-12-04',occurredAt:latest,title:'Reading',detail:'30 min',measurements:{readingMinutes:30,durationMinutes:30},...extra});
const option=(extras:Partial<QuickCaptureOption>={}):QuickCaptureOption=>({key:'reading',label:'Reading',route:'weekly',source:'weekly_activity_entries',categoryKey:'reading',measurement:'duration',unit:'min',defaultAmount:30,healthRelevant:false,...extras});
const scopedRow=(id:string,extra:Row={})=>({id,owner_id:'owner',is_test:false,deleted_at:null,...extra});
const storage=()=>{const values=new Map<string,string>();return {getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v)}}};

describe('Quick Capture recent and repeat metadata',()=>{
 beforeEach(()=>{db.rows={};db.calls=[];db.ignoreScope=false});
 it('groups actual completed activities by identity, using newest amount and reading medium without original activity ID',()=>{
  const first=source('old',{occurredAt:old,quantity:15,dateKey:'2026-12-03'}),newest=source('new',{quantity:45});
  const recents=deriveQuickCaptureRecents([first,newest,newest,source('potential-overlap',{possibleDuplicate:true}),source('invalid',{quantity:0}),source('future',{occurredAt:'2026-12-05T01:00:00Z'})],[{id:'new',book_id:'book-1',medium:'audiobook'}],time);
  expect(recents).toHaveLength(1);expect(recents[0]).toMatchObject({label:'Reading',amount:45,unit:'min',uses:2,bookId:'book-1',medium:'audiobook',occurredAt:latest});expect(recents[0]).not.toHaveProperty('id');expect(recents[0]).not.toHaveProperty('sourceId');
 });
 it('does not present imports or speculative defaults as recent activity; orders frequencies deterministically',()=>{
  const facts=[source('r1'),source('r2',{occurredAt:old}),source('p1',{categoryKey:'piano',title:'Piano'}),source('p2',{categoryKey:'piano',title:'Piano',occurredAt:old}),source('p3',{categoryKey:'piano',title:'Piano',occurredAt:'2026-12-02T01:00:00Z'}),source('import',{source:'health_exercise_sessions'})];
  expect(deriveQuickCaptureRecents([],[],time)).toEqual([]);
  expect(frequentQuickCaptureRecents(deriveQuickCaptureRecents(facts,[],time)).map(r=>[r.categoryKey,r.uses])).toEqual([['piano',3],['reading',2]]);
 });
 it('uses exact source bindings; does not silently repeat a replaced tracker or choose ambiguous routes',()=>{
  const tracker=deriveQuickCaptureRecents([source('a',{categoryKey:'piano',source:'tracking_records',sourceDefinitionId:'tracker-1'})],[],time)[0];
  const exact=option({key:'piano-tracker-1',categoryKey:'piano',source:'tracking_records',sourceDefinitionId:'tracker-1',route:'tracker'}),other=option({key:'piano-tracker-2',categoryKey:'piano',source:'tracking_records',sourceDefinitionId:'tracker-2',route:'tracker'});
  expect(matchQuickCaptureRecent(tracker,[other,exact])).toBe(exact);expect(matchQuickCaptureRecent(tracker,[other])).toBeUndefined();
  const oldWeekly=deriveQuickCaptureRecents([source('b',{categoryKey:'piano'})],[],time)[0];expect(matchQuickCaptureRecent(oldWeekly,[exact,other])).toBeUndefined();expect(matchQuickCaptureRecent(oldWeekly,[exact])).toBe(exact);
 });
 it('returns compatible converted amounts only; measurement changes need manual input',()=>{
  const recent=deriveQuickCaptureRecents([source('a',{quantity:1.5,unit:'hours'})],[],time)[0];
  expect(recentAmountForOption(recent,option())).toBe(90);expect(recentAmountForOption(recent,option({measurement:'count',unit:'sessions'}))).toBeUndefined();
  const metres={...recent,amount:1500,unit:'m',distanceKm:1.5};expect(recentAmountForOption(metres,option({measurement:'distance',unit:'km'}))).toBe(1.5);
  expect(recentAmountForOption(recent,option({measurement:'specialized'}))).toBeUndefined();
 });
 it('recognises a count completion without turning an unmeasured duration into one minute',()=>{
  const done=source('completed',{source:'hobby_entries',categoryKey:'social',quantity:null,unit:'occasions',measurements:{activityCount:1}}),unknown=source('unknown',{source:'hobby_entries',categoryKey:'piano',quantity:null,unit:'minutes',measurements:{activityCount:1}});
  expect(deriveQuickCaptureRecents([done,unknown],[],time)).toMatchObject([{categoryKey:'social',amount:1,unit:'occasions'}]);
 });
 it('stores favourites only for the selected owner and active context and tolerates unavailable storage',()=>{
  const s=storage();expect(toggleQuickCaptureFavourite('owner',false,'reading',s)).toEqual(['reading']);expect(toggleQuickCaptureFavourite('owner',true,'piano',s)).toEqual(['piano']);expect(readQuickCaptureFavourites('different',false,s)).toEqual([]);
  expect(readQuickCaptureFavourites('owner',false,s)).toEqual(['reading']);expect(readQuickCaptureFavourites('owner',true,s)).toEqual(['piano']);expect(toggleQuickCaptureFavourite('owner',false,'reading',s)).toEqual([]);
  expect(toggleQuickCaptureFavourite('',false,'piano',s)).toEqual([]);expect(toggleQuickCaptureFavourite('owner',false,'piano',{getItem:()=>null,setItem:()=>{throw new Error('unavailable')}})).toEqual([]);
 });
 it('bounds reads per authoritative table and excludes non-owned/test/deleted/future data; does not fetch whole libraries',async()=>{
  db.rows.weekly_activity_entries=[...Array.from({length:100},(_,n)=>scopedRow(`read-${n}`,{category_key:'reading',amount:15,occurred_at:latest})),scopedRow('test',{is_test:true,category_key:'piano',amount:30,occurred_at:latest}),scopedRow('foreign',{owner_id:'another',category_key:'piano',amount:30,occurred_at:latest}),scopedRow('deleted',{deleted_at:latest,category_key:'piano',amount:30,occurred_at:latest}),scopedRow('future',{category_key:'piano',amount:30,occurred_at:'2026-12-04T08:00:00Z'})];
  db.rows.hobby_entries=[scopedRow('h1',{hobby_id:'piano',amount:0.75,unit:'hours',occurred_at:latest})];db.rows.hobbies=[scopedRow('piano',{name:'Piano',unit:'hours',measure_type:'duration'}),scopedRow('unneeded',{name:'Unused',unit:'minutes',measure_type:'duration'})];
  const recents=await loadQuickCaptureRecents('owner',false,'Asia/Makassar',time);
  expect(recents.map(r=>[r.categoryKey,r.amount,r.uses])).toEqual(expect.arrayContaining([['reading',15,QUICK_CAPTURE_HISTORY_LIMIT],['piano',45,1]]));expect(recents).toHaveLength(2);
  expect(db.calls).toHaveLength(8);expect(db.calls.every(call=>call.filters['eq:owner_id']==='owner'&&call.filters['eq:is_test']===false&&call.limit!==undefined&&call.limit<=60)).toBe(true);
  expect(db.calls.find(c=>c.table==='hobbies')?.filters['in:id']).toEqual(['piano']);expect(db.calls.some(c=>c.table==='reading_books'||c.table==='nutrition_entries'||c.table==='health_daily_summaries')).toBe(false);
  const test=await loadQuickCaptureRecents('owner',true,'Asia/Makassar',time);expect(test.map(x=>x.categoryKey)).toEqual(['piano']);
 });
 it('rejects wrong-owner/context responses rather than suggesting them, even when the query appears scoped',async()=>{
  db.ignoreScope=true;db.rows.weekly_activity_entries=[scopedRow('bad',{owner_id:'another',category_key:'reading',amount:15,occurred_at:latest})];await expect(loadQuickCaptureRecents('owner',false,'Asia/Makassar',time)).rejects.toThrow('ownership');
  db.rows.weekly_activity_entries=[scopedRow('bad',{is_test:true,category_key:'reading',amount:15,occurred_at:latest})];await expect(loadQuickCaptureRecents('owner',false,'Asia/Makassar',time)).rejects.toThrow('ownership');
 });
});
