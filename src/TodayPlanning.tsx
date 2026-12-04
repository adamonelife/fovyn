import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { planRepository } from './adam/planRepository';
import type { Plan, Scope, Task } from './adam/planning';
import type {PlannedOccurrence} from './plannedActivityDomain';
import {shiftDateKey} from './fovynDate';
import {subscribeActivityChanges} from './activityInvalidation';

// A projection of canonical tasks, not another schedule or persistence engine.
export function dailyPlanTasks(tasks: Task[], today: string) {
  return tasks.filter(task => !['done', 'cancelled'].includes(task.status) &&
    (task.focus_on === today || task.scheduled_on === today || Boolean(task.due_on && task.due_on <= today)))
    .sort((a, b) => Number(b.focus_on === today) - Number(a.focus_on === today) ||
      (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') || a.title.localeCompare(b.title));
}

export default function TodayPlanning({ ownerId, isTest, today, openPlan }: Scope & { today: string; openPlan: () => void }) {
  const [plan, setPlan] = useState<Plan>();
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [schedule,setSchedule]=useState<PlannedOccurrence[]>();
  const [scheduleError,setScheduleError]=useState(false);
  const [scheduleRevision,setScheduleRevision]=useState(0);
  useEffect(()=>{let active=true;setSchedule(undefined);setScheduleError(false);void import('./plannedActivityRepository').then(module=>module.loadPlannedActivities(ownerId,isTest,today,shiftDateKey(today,1))).then(rows=>{if(active)setSchedule(rows)}).catch(()=>{if(active)setScheduleError(true)});const unsub=subscribeActivityChanges(()=>setScheduleRevision(n=>n+1),['planned_activities','planned_activity_occurrences','weekly_activity_entries','training_sessions','hobby_entries','tracking_records','cardio_entries']);return()=>{active=false;unsub()}},[ownerId,isTest,today,scheduleRevision]);
  useEffect(() => {
    let active = true;
    setPlan(undefined); setError('');
    planRepository(supabase, { ownerId, isTest }).load()
      .then(value => { if (active) setPlan(value); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Unable to load planning tasks.'); });
    return () => { active = false; };
  }, [ownerId, isTest, today, reload]);
  const tasks = plan ? dailyPlanTasks(plan.tasks, today) : [];
  return <section className="home-section" aria-label="Today’s planning tasks">
    <div className="section-title"><div><p className="eyebrow">{plan?.settings.programme_name ?? 'MY PLAN'}</p><h2>Today’s plan</h2></div><button className="soft-button" onClick={openPlan}>Open Plan</button></div>
    {scheduleError?<p>Activity schedule unavailable. <button className="soft-button" onClick={()=>setScheduleRevision(n=>n+1)}>Retry schedule</button></p>:schedule?<><p>{schedule.filter(o=>o.status==='planned'||o.status==='in_progress').length} planned activities today.</p><div className="home-routines home-plan-tasks">{schedule.filter(o=>o.status==='planned'||o.status==='in_progress').slice(0,3).map(o=><button key={o.key} onClick={openPlan}><span>{o.startTime?o.startTime.slice(0,5):'NO FIXED TIME'}</span><b>{o.activity.label}</b><small>{o.status==='in_progress'?'In progress':'Planned'} · {o.activity.amount} {o.activity.unit}</small></button>)}</div></>:<p role="status">Loading activity schedule…</p>}
    {error ? <p role="alert">Planning tasks unavailable: {error} <button className="soft-button" onClick={() => setReload(n => n + 1)}>Retry planning</button></p> : !plan ? <p role="status">Loading planning tasks…</p> : <>
      <p>{tasks.length} open task{tasks.length === 1 ? '' : 's'} prioritised, scheduled or due today.</p>
      <div className="home-routines home-plan-tasks">{tasks.slice(0, 5).map(task => <button key={task.id} onClick={openPlan}>
        <span>{task.status === 'blocked' ? 'BLOCKED' : task.due_on && task.due_on < today ? 'OVERDUE' : task.focus_on === today ? 'PRIORITY' : 'TODAY'}</span><b>{task.title}</b>
        <small>{plan.goals.find(goal => goal.id === task.goal_id)?.title}{task.due_on ? ` · Due ${task.due_on}` : ''}{task.scheduled_on === today && task.scheduled_time ? ` · ${task.scheduled_time}` : ''}{task.status === 'blocked' ? ` · ${task.blocked_reason}` : ''}</small>
      </button>)}</div>
      {!tasks.length && <p>No open planning tasks for today. Your goals, milestones and other tasks are in Plan.</p>}
      {tasks.length > 5 && <p>Showing 5 of {tasks.length}. Open Plan to view and edit all tasks.</p>}
    </>}
  </section>;
}
