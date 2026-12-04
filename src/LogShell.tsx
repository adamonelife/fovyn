import type{ReactNode}from'react';
import{Plus}from'lucide-react';
import{PageContainer,PageHeader,LogSearch}from'./ui';
import type{ModulePage}from'./v24Navigation';

export type LogView='all'|'habits'|'routines'|'metrics'|'activity'|'nutrition'|'money'|'hobbies'|'social'|'alcohol'|'sleep'|'recovery'|'notes'|'manage';
const activities:{key:LogView;label:string}[]=[{key:'activity',label:'Activity'},{key:'habits',label:'Habits'},{key:'routines',label:'Routines'},{key:'metrics',label:'Metrics'},{key:'hobbies',label:'Hobbies'},{key:'social',label:'Social'},{key:'alcohol',label:'Alcohol'},{key:'notes',label:'Notes'},{key:'manage',label:'Add & Manage'}];
const recovery:{key:LogView;label:string}[]=[{key:'recovery',label:'Recovery'},{key:'sleep',label:'Sleep'}];
export default function LogShell({view,section='Log',select,openPicker,query,setQuery,children}:{view:LogView;section?:ModulePage;select:(view:LogView)=>void;openPicker:()=>void;query:string;setQuery:(value:string)=>void;children:ReactNode}){
 if(view==='all')return <PageContainer className="log-shell v24-log-shell"><PageHeader eyebrow="" title="Log" supporting="Your activities, in one place." action={<button type="button" className="soft-button v24-log-action" onClick={openPicker}><Plus size={18}/> Log activity</button>}/><div className="v24-log-controls"><LogSearch value={query} onChange={setQuery} placeholder="Find an activity"/></div><div className="log-shell-content">{children}</div></PageContainer>;
 const options=section==='Recovery'?recovery:section==='Activities'||view==='manage'?activities:[];
 return <>{options.length>0&&<div className="v24-activities-selector"><label htmlFor="v24-category-select">{section==='Recovery'?'Recovery':'Activities'}</label><select id="v24-category-select" value={view} onChange={e=>select(e.target.value as LogView)}>{options.map(item=><option key={item.key} value={item.key}>{item.label}</option>)}</select></div>}{query&&<div className="v24-active-filter"><span>Showing {query}</span><button type="button" onClick={()=>setQuery('')}>Clear filter</button></div>}{children}</>;
}
