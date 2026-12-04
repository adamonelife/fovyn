import {useEffect,useState} from 'react';
import {CalendarDays} from 'lucide-react';
import {subscribeActivityChanges} from './activityInvalidation';
import {loadPlannedActivities} from './plannedActivityRepository';
import type {PlannedOccurrence} from './plannedActivityDomain';
import {scheduleTargets} from './planningScheduleDomain';
import {displayAmount,shiftDate,type WeeklyCategory,type WeeklyEntry,type TrainingWeekEntry} from './weeklyDomain';
import {fovynDateKey} from './fovynDate';

export default function WeeklyPlanningTargets({ownerId,isTest,week,timezone,categories,entries,training,existing,openPlan}:{ownerId:string;isTest:boolean;week:string;timezone:string;categories:WeeklyCategory[];entries:WeeklyEntry[];training:TrainingWeekEntry[];existing:WeeklyEntry[];openPlan:(categoryKey?:string,date?:string)=>void}){
 const [occurrences,setOccurrences]=useState<PlannedOccurrence[]>(),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 useEffect(()=>{let active=true;setOccurrences(undefined);setError('');void loadPlannedActivities(ownerId,isTest,week,shiftDate(week,7)).then(rows=>{if(active)setOccurrences(rows)}).catch(()=>{if(active)setError('Scheduled activities could not be loaded.')});const unsubscribe=subscribeActivityChanges(()=>setRevision(n=>n+1),['planned_activities','planned_activity_occurrences','weekly_activity_entries','training_sessions','hobby_entries','tracking_records','cardio_entries']);return()=>{active=false;unsubscribe()}},[ownerId,isTest,week,revision]);
 const targets=occurrences?scheduleTargets(categories,entries,training,existing,occurrences,week,shiftDate(week,7),timezone):[];
 const today=fovynDateKey(timezone),targetDate=today>=week&&today<shiftDate(week,7)?today:week;
 return <details className="v24-weekly-details"><summary><CalendarDays size={16}/> Plan remaining targets <small>{occurrences?`${targets.filter(t=>t.unscheduled>0).length} unscheduled targets`:'Schedule'}</small></summary>
 {error?<p role="alert">{error} <button className="soft-button" onClick={()=>setRevision(n=>n+1)}>Retry</button></p>:!occurrences?<p role="status">Loading scheduled amounts…</p>:<div className="weekly-cards">{targets.map(t=><div className="weekly-record" key={t.category.key}><span><b>{t.category.name}</b><small>Completed {displayAmount(t.completed)} / {t.category.target} {t.category.unit} · Scheduled {displayAmount(t.scheduled)} · Still to schedule {displayAmount(t.unscheduled)}</small></span><button className="soft-button" onClick={()=>openPlan(t.category.key,targetDate)} aria-label={`Plan ${t.category.name}`}>Plan</button></div>)}</div>}
 <button className="soft-button" onClick={()=>openPlan(undefined,week)}>Open weekly schedule</button><p><small>Scheduled amounts are not completed progress.</small></p></details>;
}
