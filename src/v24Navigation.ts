import type{LogView}from'./LogShell';

/** UI routes are independent of authoritative module record identities. */
export const modulePages=['Home','Training','Nutrition','Reading','Weekly','Recovery','Finance','Goals','Plan','Activities','Log','History','Account','More'] as const;
export type ModulePage=typeof modulePages[number];
export const shortcutPages=['Training','Nutrition','Reading','Weekly','Recovery','Finance','Goals','Plan','Activities'] as const;
export type ShortcutPage=typeof shortcutPages[number];
export type Shortcuts=[ShortcutPage,ShortcutPage,ShortcutPage];
export const defaultShortcuts:Shortcuts=['Training','Nutrition','Reading'];
export function normalizeShortcuts(value:unknown):Shortcuts{
 const valid=Array.isArray(value)?value.filter((item):item is ShortcutPage=>shortcutPages.includes(item as ShortcutPage)):[];
 return [...new Set([...valid,...defaultShortcuts,...shortcutPages])].slice(0,3) as Shortcuts;
}
export function updateShortcut(current:Shortcuts,index:number,page:ShortcutPage):Shortcuts{
 if(index<0||index>2||!shortcutPages.includes(page))return [...current];
 const result=[...current] as Shortcuts,old=result[index],existing=result.indexOf(page);
 if(existing>=0)result[existing]=old;
 result[index]=page;
 return result;
}
export const shortcutStorageKey=(owner:string)=>`fovyn.v24.shortcuts:${owner}`;
export function readShortcuts(owner:string,storage:Pick<Storage,'getItem'>):Shortcuts{
 if(!owner)return [...defaultShortcuts];
 try{const item=JSON.parse(storage.getItem(shortcutStorageKey(owner))??'null');return normalizeShortcuts(item?.version===1?item.shortcuts:null)}catch{return [...defaultShortcuts]}
}
export function writeShortcuts(owner:string,shortcuts:Shortcuts,storage:Pick<Storage,'setItem'>){
 if(!owner)return false;
 try{storage.setItem(shortcutStorageKey(owner),JSON.stringify({version:1,shortcuts:normalizeShortcuts(shortcuts)}));return true}catch{return false}
}
export const pageLabel=(page:ModulePage)=>page==='Home'?'Today':page==='Plan'?'Planning':page==='Account'?'Settings':page;
export const bottomPages=(shortcuts:Shortcuts):ModulePage[]=>['Home',...normalizeShortcuts(shortcuts),'More'];
export function mobileActivePage(page:ModulePage,shortcuts:Shortcuts):ModulePage{
 return bottomPages(shortcuts).includes(page)?page:'More';
}
export function pageForLogView(view:LogView):ModulePage{
 if(view==='nutrition')return 'Nutrition';if(view==='money')return 'Finance';if(view==='recovery'||view==='sleep')return 'Recovery';
 if(['habits','routines','metrics','activity','hobbies','social','alcohol','notes','manage'].includes(view))return 'Activities';
 return 'Log';
}
export function initialLogView(page:ModulePage):LogView{return page==='Nutrition'?'nutrition':page==='Finance'?'money':page==='Recovery'?'recovery':page==='Activities'?'activity':'all'}
export type ModuleTarget={id?:string;date?:string};
export type NavigationEntry={page:ModulePage;logView:LogView;logQuery:string;logHabitId:string;logEditTarget?:{view:LogView;id:string;date:string};weeklyTarget?:ModuleTarget;readingTarget?:ModuleTarget};
const knownLogViews=['all','habits','routines','metrics','activity','nutrition','money','hobbies','social','alcohol','sleep','recovery','notes','manage'] as const;
export const defaultNavigationEntry=():NavigationEntry=>({page:'Home',logView:'all',logQuery:'',logHabitId:''});
export const navigationHistoryState=(scope:string,entry:NavigationEntry)=>({fovyn:{scope,entry}});
export function restoreNavigationHistory(state:unknown,scope:string):NavigationEntry{
 if(!scope||state===null||typeof state!=='object'||!('fovyn' in state))return defaultNavigationEntry();
 const candidate=state.fovyn as {scope?:unknown;entry?:unknown}|undefined;
 if(candidate?.scope!==scope||candidate.entry===null||typeof candidate.entry!=='object')return defaultNavigationEntry();
 const e=candidate.entry as Partial<NavigationEntry>;
 if(!modulePages.includes(e.page as ModulePage))return defaultNavigationEntry();
 const page=e.page!,logView=knownLogViews.includes(e.logView as LogView)?e.logView!:initialLogView(page),text=(value:unknown)=>typeof value==='string'?value:'';
 const result:NavigationEntry={page,logView,logQuery:text(e.logQuery),logHabitId:text(e.logHabitId)};
 const isTarget=(target:unknown):target is ModuleTarget=>Boolean(target&&typeof target==='object'&&(('id' in target&&typeof target.id==='string')||('date' in target&&typeof target.date==='string')));
 if(page==='Weekly'&&isTarget(e.weeklyTarget))result.weeklyTarget=e.weeklyTarget;
 if(page==='Reading'&&isTarget(e.readingTarget))result.readingTarget=e.readingTarget;
 if(e.logEditTarget&&typeof e.logEditTarget.id==='string'&&typeof e.logEditTarget.date==='string'&&knownLogViews.includes(e.logEditTarget.view)&&pageForLogView(e.logEditTarget.view)===page)result.logEditTarget=e.logEditTarget;
 return result;
}

export const backRequestEvent='fovyn:ui-back';
/** Give a live sheet or workout the first opportunity to consume system Back. */
export function offerBackRequest(target:Pick<EventTarget,'dispatchEvent'>=window){return !target.dispatchEvent(new Event(backRequestEvent,{cancelable:true}))}
