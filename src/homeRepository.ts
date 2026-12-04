import {supabase} from './supabase';
import {goalOwner,loadGoalPeriodSummaries,type GoalRow,type RuleRow} from './goalsRepository';
import{dateWeekday,fovynDateKey,fovynDateRange,shiftDateKey}from'./fovynDate';
import{loadRoutines,type Routine}from'./routinesRepository';
import{forestEnvironment,forestHealth,forestSpecies,nurseryProgress}from'./forestGoalState';
import {activePresentation} from './adam/presentation';
import {activityWindow} from './activityProjection';
import {loadActivityProjection} from './activityProjectionRepository';
import {loadWeek,loadWeeklyTimezone} from './weeklyRepository';
import {categoriesForWeek,monday,weeklyTotal} from './weeklyDomain';
import {combinedActivityEquivalent} from './healthDomain';

const fail=(label:string,error:{message:string}|null)=>{if(error)throw new Error(`${label}: ${error.message}`)};
export type HomeHabit={id:string;name:string;tracking_type?:'check'|'count'|'duration';target_value?:number;unit?:string|null;status:'complete'|'failed'|'skipped'|null;frequency_type:'daily'|'specific_days'|'times_per_week'|null;days_of_week:number[]};
export type HomeTracker={id:string;name:string;module:string;icon_key:string;daypart:'morning'|'day'|'evening'|null;specific_time:string|null;recorded:boolean};
export type HomeGoal={id:string;title:string;status:'active'|'dormant'|'completed'|'ended'|'archived';presentation_priority:'primary'|'secondary';area_key:string;created_at:string;starts_on:string|null;tree_stage:number;tree_species:string;tree_asset_key:string;forest_environment:string;growth_consistency:number;health_state:string;contribution_count:number;eligible_days:number;nursery_label:string;nursery_next:string;nursery_progress:number;periodProgress?:{actual:number;percent:number;hasData:boolean;unit:string;period:string;sourceLabel:string}};
export type HomeClearing={id:string;name:string;intention:string|null;starts_at:string;ends_at:string;focusedGoals:string[];focusedGoalIds:string[]};
export type HomeMoneyExpected={id:string;name:string;transaction_type:'income'|'expense';amount:number;currency:string;next_expected_date:string};
export type HomeData={profile:{first_name:string|null;display_name:string|null;current_climate:string;onboarding_completed_at:string|null;timezone:string};habits:HomeHabit[];trackers:HomeTracker[];routines:Routine[];moneyExpected:HomeMoneyExpected[];goals:HomeGoal[];recentCount:number;configuredCount:number;unresolvedRoundupDate:string|null;unresolvedHabits:HomeHabit[];currentClearing:HomeClearing|null;clearingReviewPending:{id:string;name:string}|null};
export type HabitResolution={habitId:string;status:'complete'|'failed'|'skipped';value:number|null};
export function expectedToday(habit:HomeHabit,date?:string|Date){
  if(habit.frequency_type==='daily')return true;
  const weekday=typeof date==='string'?dateWeekday(date):date instanceof Date?date.getDay():dateWeekday(fovynDateKey('UTC'));
  if(habit.frequency_type==='specific_days')return habit.days_of_week.includes(weekday);
  return false;
}

/** Compact dashboard reads are independent of legacy Today administration.
 * All figures come from the same bounded canonical projection as Weekly.
 * Missing measurements are null, not fabricated zeroes. */
export async function loadTodaySummary(ownerId:string,timezone?:string){
 const zone=timezone??await loadWeeklyTimezone(ownerId),date=fovynDateKey(zone),week=monday(date);
 const [weekly,health]=await Promise.all([
   loadWeek(ownerId,week,zone),
   loadActivityProjection(ownerId,activityWindow(date,shiftDateKey(date,1),zone),['health_daily_summaries','health_sleep_sessions','sleep_entries'])
 ]);
 const sum=(values:(number|undefined)[])=>{const known=values.filter((v):v is number=>typeof v==='number'&&Number.isFinite(v));return known.length?known.reduce((a,b)=>a+b,0):null};
 const nutrition=weekly.supplements.filter(f=>f.dateKey===date&&f.source==='nutrition_entries'),workouts=weekly.training.filter(t=>t.performed_on===date&&t.session_type!=='rehab');
 const steps=sum(health.map(f=>f.measurements.measuredSteps)),cyclingEquivalentSteps=sum(health.map(f=>f.measurements.cyclingEquivalentSteps));
 return {date,timezone:zone,steps,cyclingEquivalentSteps,activityEquivalentSteps:steps==null||cyclingEquivalentSteps==null?null:combinedActivityEquivalent(steps,cyclingEquivalentSteps),sleepMinutes:sum(health.map(f=>f.measurements.sleepMinutes)),calories:sum(nutrition.map(f=>f.measurements.consumedCalories)),proteinGrams:sum(nutrition.map(f=>f.measurements.proteinGrams)),nutritionEntries:nutrition.length,workouts:workouts.length,workoutMinutes:workouts.reduce((total,t)=>total+Number(t.duration_min??0),0),weekly:{week,categories:categoriesForWeek(weekly.versions,week).map(c=>({key:c.key,name:c.name,target:c.target,unit:c.unit,actual:weeklyTotal(c,weekly.entries,weekly.training,weekly.existing,zone)}))}};
}

export async function loadHome():Promise<HomeData>{
  const user=await goalOwner(),profile=await supabase.from('profiles').select('first_name,display_name,current_climate,onboarding_completed_at,timezone,week_starts_on').eq('id',user.id).single();
  fail('Home profile',profile.error);if(!profile.data)throw new Error('Home profile was not found.');
  const day=fovynDateKey(profile.data.timezone||'UTC'),yesterday=shiftDateKey(day,-1),since=new Date(Date.now()-86400000).toISOString();
  const timezone=profile.data.timezone||'UTC',yesterdayRange=fovynDateRange(yesterday,timezone);
  // Clearing's active review features stay available, but its write/read chain
  // does not need to block independent Today reads or routine preparation.
  const clearingPromise=(async()=>{fail('Synchronise Current Clearing',(await supabase.rpc('sync_current_clearing')).error);return Promise.all([
   supabase.from('current_clearings').select('id,name,intention,starts_at,ends_at').eq('owner_id',user.id).eq('status','current').maybeSingle(),
   supabase.from('current_clearings').select('id,name').eq('owner_id',user.id).eq('status','review_pending').order('ends_at',{ascending:false}).limit(1).maybeSingle()
  ])})();
  const routinePromise=loadRoutines(day,{ownerId:user.id,timezone});
  const[goals,habits,trackers,moneyExpected,recent,configured,yesterdayRecords,yesterdayRoundup,[currentClearing,clearingReview],routineData]=await Promise.all([
    supabase.from('goals').select('id,title,status,presentation_priority,area_key,created_at,starts_on,ends_on,forest_stage,progress_metric,progress_category_key,progress_currency').eq('owner_id',user.id).order('created_at'),
    supabase.from('habits').select('id,name,tracking_type,target_value,unit').eq('owner_id',user.id).eq('active',true).is('archived_at',null).lte('start_date',day).or(`ends_on.is.null,ends_on.gte.${yesterday}`),
    supabase.from('trackers').select('id,name,module,icon_key').eq('owner_id',user.id).eq('status','active').neq('module','routines'),
    supabase.from('money_recurring_items').select('id,name,transaction_type,amount,currency,next_expected_date').eq('owner_id',user.id).eq('status','active').lte('next_expected_date',day).order('next_expected_date'),
    supabase.from('tracking_records').select('id',{count:'exact',head:true}).eq('owner_id',user.id).is('deleted_at',null).gte('occurred_at',since),
    supabase.from('trackers').select('id',{count:'exact',head:true}).eq('owner_id',user.id).neq('status','archived'),
    supabase.from('tracking_records').select('id',{count:'exact',head:true}).eq('owner_id',user.id).is('deleted_at',null).gte('occurred_at',yesterdayRange.start.toISOString()).lt('occurred_at',yesterdayRange.end.toISOString()),
    supabase.from('daily_roundups').select('id').eq('owner_id',user.id).eq('roundup_date',yesterday).maybeSingle(),
    clearingPromise,routinePromise
  ]);
  fail('Home Goals',goals.error);fail('Home habits',habits.error);fail('Home trackers',trackers.error);fail('Expected Money',moneyExpected.error);fail('Recent activity',recent.error);fail('Configured items',configured.error);fail('Yesterday records',yesterdayRecords.error);fail('Yesterday Round-Up',yesterdayRoundup.error);fail('Current Clearing',currentClearing.error);fail('Clearing review',clearingReview.error);
  let focusedGoals:string[]=[],focusedGoalIds:string[]=[];
  if(currentClearing.data){
    const focused=await supabase.from('clearing_goal_treatments').select('goal_id,goals(title)').eq('clearing_id',currentClearing.data.id).eq('is_focused',true);
    fail('Clearing focus',focused.error);
    focusedGoals=(focused.data??[]).map(row=>(row.goals as unknown as {title:string}|null)?.title).filter((title):title is string=>Boolean(title));
    focusedGoalIds=(focused.data??[]).map(row=>row.goal_id);
  }
  const goalIds=(goals.data??[]).map(x=>x.id);
  // Forest remains fully available behind its existing presentation flag.
  // Archived Forest history must not delay ordinary Today or be modified.
  const showForest=activePresentation.forest;
  const empty=Promise.resolve({data:[],error:null});
  const[goalContributions,goalRules,dormancy,forestOverrides,goalEvaluations]=goalIds.length?await Promise.all([
    showForest?supabase.from('goal_contributions').select('goal_id,record_id,created_at').in('goal_id',goalIds):empty,
    supabase.from('goal_rules').select('*').in('goal_id',goalIds).or(`effective_to.is.null,effective_to.gte.${day}`),
    showForest?supabase.from('goal_dormancy_periods').select('goal_id,dormant_from,awakened_at').in('goal_id',goalIds):empty,
    showForest?supabase.from('forest_test_overrides').select('goal_id,area_key,tree_stage,eligible_days,growth_consistency,health_state,lifecycle_state,presentation_priority').in('goal_id',goalIds):empty,
    showForest?supabase.from('goal_evaluation_periods').select('goal_id,status').in('goal_id',goalIds):empty,
  ]):[{data:[],error:null},{data:[],error:null},{data:[],error:null},{data:[],error:null},{data:[],error:null}];
  fail('Forest contributions',goalContributions.error);fail('Forest Goal rules',goalRules.error);fail('Forest dormancy',dormancy.error);fail('Forest QA overrides',forestOverrides.error);fail('Forest Goal evaluations',goalEvaluations.error);
  const recordIds=(goalContributions.data??[]).map(row=>row.record_id),goalRecords=recordIds.length?await supabase.from('tracking_records').select('id,occurred_at,value,deleted_at').in('id',recordIds).is('deleted_at',null):{data:[],error:null};fail('Forest contribution records',goalRecords.error);
  const recordById=new Map((goalRecords.data??[]).map(row=>[row.id,row])),dayMs=86400000;
  const forestGoals=(goals.data??[]).map(goal=>{const start=goal.starts_on??goal.created_at.slice(0,10),elapsed=Math.max(1,Math.floor((new Date(`${day}T12:00:00Z`).getTime()-new Date(`${start}T12:00:00Z`).getTime())/dayMs)+1),periods=(dormancy.data??[]).filter(row=>row.goal_id===goal.id),dormantDays=periods.reduce((sum,row)=>{const from=row.dormant_from.slice(0,10),to=(row.awakened_at??`${day}T23:59:59Z`).slice(0,10),a=Math.max(new Date(`${start}T12:00:00Z`).getTime(),new Date(`${from}T12:00:00Z`).getTime()),b=Math.min(new Date(`${day}T12:00:00Z`).getTime(),new Date(`${to}T12:00:00Z`).getTime());return sum+Math.max(0,Math.floor((b-a)/dayMs)+1)},0),eligibleDays=Math.max(0,elapsed-dormantDays),contributions=(goalContributions.data??[]).filter(row=>row.goal_id===goal.id).map(row=>recordById.get(row.record_id)).filter(Boolean),rule=(goalRules.data??[]).find(row=>row.goal_id===goal.id),target=Math.max(1,Number(rule?.target_min??1)),periodDays=rule?.period==='week'?7:rule?.period==='month'?30:rule?.period==='year'?365:1,expected=target*Math.max(1,eligibleDays/periodDays),actual=contributions.reduce((sum,row)=>sum+Number(row?.value??1),0),evaluations=(goalEvaluations.data??[]).filter(row=>row.goal_id===goal.id&&row.status!=='open'),growthConsistency=evaluations.length?100*evaluations.filter(row=>row.status==='success').length/evaluations.length:Math.min(100,actual/expected*100),facts={contributionCount:contributions.length,eligibleDays,growthConsistency},stage=Number(goal.forest_stage??1),nursery=nurseryProgress(facts);return{...goal,tree_stage:stage,tree_species:forestSpecies(stage),tree_asset_key:`forest.tree.stage${String(stage).padStart(2,'0')}`,forest_environment:forestEnvironment(goal.status,stage,goal.area_key),growth_consistency:growthConsistency,health_state:forestHealth(growthConsistency,goal.status),contribution_count:contributions.length,eligible_days:eligibleDays,nursery_label:nursery.label,nursery_next:nursery.next,nursery_progress:nursery.progress} as HomeGoal});
  for(const goal of forestGoals){const override=(forestOverrides.data??[]).find(row=>row.goal_id===goal.id);if(!override){goal.health_state=forestHealth(goal.growth_consistency,goal.status,goal.eligible_days);continue}const stage=Number(override.tree_stage??goal.tree_stage),status=override.lifecycle_state==='dormant'?'dormant':override.lifecycle_state==='completed'?'completed':'active';goal.tree_stage=stage;goal.tree_species=forestSpecies(stage);goal.tree_asset_key=`forest.tree.stage${String(stage).padStart(2,'0')}`;goal.status=status;goal.area_key=override.area_key??goal.area_key;goal.presentation_priority=override.presentation_priority??goal.presentation_priority;goal.eligible_days=Number(override.eligible_days??goal.eligible_days);goal.growth_consistency=Number(override.growth_consistency??goal.growth_consistency);goal.health_state=override.health_state?override.health_state.replaceAll('_',' ').replace(/\b\w/g,(letter:string)=>letter.toUpperCase()):forestHealth(goal.growth_consistency,status,goal.eligible_days);goal.forest_environment=forestEnvironment(status,stage,goal.area_key)}
  const primary=(goals.data??[]).filter(g=>g.status==='active'&&g.presentation_priority==='primary').map(goal=>({...goal,rule:(goalRules.data??[]).find(r=>r.goal_id===goal.id&&r.effective_to===null)??null}) as GoalRow&{rule:RuleRow|null});
  const periods=await loadGoalPeriodSummaries(user.id,primary,profile.data.timezone||'UTC',Number(profile.data.week_starts_on??1));
  for(const g of forestGoals)g.periodProgress=periods.get(g.id);
  const ids=(habits.data??[]).map(x=>x.id);
  const[schedules,entries]=ids.length?await Promise.all([
    supabase.from('habit_schedules').select('id,habit_id,frequency_type,days_of_week,effective_from,effective_to').in('habit_id',ids).lte('effective_from',day).or(`effective_to.is.null,effective_to.gte.${yesterday}`),
    supabase.from('habit_entries').select('habit_id,status,entry_date').in('habit_id',ids).in('entry_date',[day,yesterday])
  ]):[{data:[],error:null},{data:[],error:null}];
  fail('Home schedules',schedules.error);fail('Home habit entries',entries.error);
  const makeHabit=(h:{id:string;name:string;tracking_type:'check'|'count'|'duration';target_value:number;unit:string|null},date:string):HomeHabit=>{const s=(schedules.data??[]).find(x=>x.habit_id===h.id&&x.effective_from<=date&&(!x.effective_to||x.effective_to>=date)),e=(entries.data??[]).find(x=>x.habit_id===h.id&&x.entry_date===date);return{id:h.id,name:h.name,tracking_type:h.tracking_type,target_value:Number(h.target_value),unit:h.unit,status:(e?.status??null) as HomeHabit['status'],frequency_type:(s?.frequency_type??null) as HomeHabit['frequency_type'],days_of_week:s?.days_of_week??[]}};
  const todayHabits=(habits.data??[]).map(h=>makeHabit(h,day)),yesterdayHabits=(habits.data??[]).map(h=>makeHabit(h,yesterday)),unresolvedHabits=yesterdayHabits.filter(h=>expectedToday(h,yesterday)&&!h.status),hadYesterdayActivity=(yesterdayRecords.count??0)>0||(entries.data??[]).some(x=>x.entry_date===yesterday);
  const trackerIds=(trackers.data??[]).map(x=>x.id),todayRange=fovynDateRange(day,profile.data.timezone||'UTC');
  const[trackerSchedules,trackerRecords]=trackerIds.length?await Promise.all([
    supabase.from('tracker_schedules').select('tracker_id,frequency_type,days_of_week,daypart,specific_time').in('tracker_id',trackerIds).lte('effective_from',day).or(`effective_to.is.null,effective_to.gte.${day}`),
    supabase.from('tracking_records').select('tracker_id').in('tracker_id',trackerIds).is('deleted_at',null).gte('occurred_at',todayRange.start.toISOString()).lt('occurred_at',todayRange.end.toISOString())
  ]):[{data:[],error:null},{data:[],error:null}];
  fail('Home tracker schedules',trackerSchedules.error);fail('Home tracker records',trackerRecords.error);
  const expectedTrackers=(trackers.data??[]).flatMap(tracker=>{const schedule=(trackerSchedules.data??[]).find(x=>x.tracker_id===tracker.id);if(!schedule||!(schedule.frequency_type==='daily'||(schedule.frequency_type==='specific_days'&&schedule.days_of_week.includes(dateWeekday(day)))))return[];return[{...tracker,daypart:schedule.daypart??null,specific_time:schedule.specific_time??null,recorded:(trackerRecords.data??[]).some(x=>x.tracker_id===tracker.id)} as HomeTracker]});
  const routines=routineData.routines.filter(r=>r.status==='active'&&(r.schedule.frequency_type==='daily'||r.schedule.frequency_type==='times_per_week'||(r.schedule.frequency_type==='specific_days'&&r.schedule.days_of_week.includes(dateWeekday(day)))));
  return{profile:profile.data,goals:forestGoals,recentCount:recent.count??0,configuredCount:configured.count??0,unresolvedRoundupDate:(hadYesterdayActivity||unresolvedHabits.length)&&!yesterdayRoundup.data?yesterday:null,unresolvedHabits,habits:todayHabits,trackers:expectedTrackers,routines,moneyExpected:(moneyExpected.data??[]).map(item=>({...item,amount:Number(item.amount)})) as HomeMoneyExpected[],currentClearing:currentClearing.data?{...currentClearing.data,focusedGoals,focusedGoalIds}:null,clearingReviewPending:clearingReview.data};
}

export async function completeOnboarding(){const user=await goalOwner();fail('Complete onboarding',(await supabase.from('profiles').update({onboarding_completed_at:new Date().toISOString()}).eq('id',user.id)).error)}
export async function saveRoundup(date:string,mood:'bad'|'ok'|'great',note:string,resolutions:HabitResolution[]){await goalOwner();fail('Save Round-Up',(await supabase.rpc('save_daily_roundup',{p_roundup_date:date,p_mood:mood,p_note:note,p_resolutions:resolutions.map(item=>({habit_id:item.habitId,status:item.status,value:item.value}))})).error)}
