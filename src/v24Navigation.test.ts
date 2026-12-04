import{describe,expect,it}from'vitest';
import{backRequestEvent,bottomPages,defaultNavigationEntry,defaultShortcuts,initialLogView,mobileActivePage,navigationHistoryState,normalizeShortcuts,offerBackRequest,pageForLogView,readShortcuts,restoreNavigationHistory,shortcutStorageKey,updateShortcut,writeShortcuts}from'./v24Navigation';

describe('V2.4 module shortcuts',()=>{
 it('has exactly five positions with fixed endpoints',()=>{
  expect(bottomPages(defaultShortcuts)).toEqual(['Home','Training','Nutrition','Reading','More']);
  expect(bottomPages(['Weekly','Recovery','Finance'])).toEqual(['Home','Weekly','Recovery','Finance','More']);
 });
 it('validates malformed storage, uniqueness, unsupported pages and empty input',()=>{
  expect(normalizeShortcuts(['Home','More','Training','Training','Nonexistent','Weekly'])).toEqual(['Training','Weekly','Nutrition']);
  expect(normalizeShortcuts(null)).toEqual(defaultShortcuts);
  expect(normalizeShortcuts(['Recovery','Finance','Goals','Weekly'])).toEqual(['Recovery','Finance','Goals']);
 });
 it('swaps duplicate slot choices rather than losing another shortcut',()=>{
  expect(updateShortcut(defaultShortcuts,0,'Reading')).toEqual(['Reading','Nutrition','Training']);
  expect(updateShortcut(defaultShortcuts,1,'Weekly')).toEqual(['Training','Weekly','Reading']);
  expect(updateShortcut(defaultShortcuts,-1,'Weekly')).toEqual(defaultShortcuts);
 });
 it('scopes persisted choices to their owner and validates their version',()=>{
  const data=new Map<string,string>();
  const storage={getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value)}};
  expect(writeShortcuts('account-a',['Weekly','Goals','Finance'],storage)).toBe(true);
  expect(readShortcuts('account-a',storage)).toEqual(['Weekly','Goals','Finance']);
  expect(readShortcuts('account-b',storage)).toEqual(defaultShortcuts);
  storage.setItem(shortcutStorageKey('account-b'),'{invalid');
  expect(readShortcuts('account-b',storage)).toEqual(defaultShortcuts);
  storage.setItem(shortcutStorageKey('account-b'),JSON.stringify({version:2,shortcuts:['Weekly','Goals','Recovery']}));
  expect(readShortcuts('account-b',storage)).toEqual(defaultShortcuts);
  expect(writeShortcuts('',['Weekly','Goals','Finance'],storage)).toBe(false);
 });
 it('maps unpinned modules to the More active state',()=>{
  expect(mobileActivePage('Weekly',defaultShortcuts)).toBe('More');
  expect(mobileActivePage('Nutrition',defaultShortcuts)).toBe('Nutrition');
  expect(mobileActivePage('Home',defaultShortcuts)).toBe('Home');
 });
});

describe('account-scoped Back and exact source routes',()=>{
 it('restores exact canonical record destinations for the same owner and context',()=>{
  const entry={...defaultNavigationEntry(),page:'Nutrition' as const,logView:'nutrition' as const,logEditTarget:{view:'nutrition' as const,id:'entry-original',date:'2026-12-04'}};
  const state=navigationHistoryState('account-real',entry);
  expect(restoreNavigationHistory(state,'account-real')).toEqual(entry);
  const reading={...defaultNavigationEntry(),page:'Reading' as const,readingTarget:{id:'reading-entry',date:'2026-12-03'}};
  expect(restoreNavigationHistory(navigationHistoryState('account-real',reading),'account-real')).toEqual(reading);
 });
 it('rejects another owner/context and unknown destination without exposing previous record IDs',()=>{
  const state=navigationHistoryState('account-real',{...defaultNavigationEntry(),page:'Weekly',weeklyTarget:{id:'record-original',date:'2026-12-04'}});
  expect(restoreNavigationHistory(state,'account-test')).toEqual(defaultNavigationEntry());
  expect(restoreNavigationHistory(state,'other-real')).toEqual(defaultNavigationEntry());
  expect(restoreNavigationHistory({fovyn:{scope:'account-real',entry:{page:'Unknown'}}},'account-real')).toEqual(defaultNavigationEntry());
 });
 it('lets modal/active editor handlers consume Back before the route changes',()=>{
  const target=new EventTarget();expect(offerBackRequest(target)).toBe(false);
  target.addEventListener(backRequestEvent,e=>e.preventDefault());expect(offerBackRequest(target)).toBe(true);
 });
});

describe('existing module views remain accessible outside Log',()=>{
 it('maps canonical source views to independent module destinations',()=>{
  expect(pageForLogView('nutrition')).toBe('Nutrition');expect(pageForLogView('money')).toBe('Finance');
  expect(pageForLogView('sleep')).toBe('Recovery');expect(pageForLogView('recovery')).toBe('Recovery');
  for(const view of ['activity','habits','routines','metrics','hobbies','social','alcohol','notes','manage'] as const)expect(pageForLogView(view)).toBe('Activities');
  expect(pageForLogView('all')).toBe('Log');
 });
 it('opens every major module at a useful default view',()=>{
  expect(initialLogView('Nutrition')).toBe('nutrition');expect(initialLogView('Finance')).toBe('money');
  expect(initialLogView('Recovery')).toBe('recovery');expect(initialLogView('Activities')).toBe('activity');expect(initialLogView('Log')).toBe('all');
 });
});
