import {supabase} from './supabase';
import type {Aggregation, GoalPeriod, MeasurementType, TargetOperator} from './goalsDomain';
import type {ModuleKey} from './modules';
import {fovynDateInstant} from './fovynDate';
import {forestSpecies} from './forestGoalState';
import {eligibleGoalRecords,goalPeriodDateBounds,goalProgress} from './goalsDomain';
import {activityWindow,categoryKeyForName,minutesFromAmount,type ActivitySource,type ActivityWindow} from './activityProjection';
import {loadActivityProjection,collectActivityPages} from './activityProjectionRepository';
import {goalSourceProgressRecords,manualGoalBinding,metricDefinition,validateGoalSource,compatibleSourceUnit,convertSourceValue,type GoalSourceBinding} from './goalSourceProgress';
import {notifyActivityChange} from './activityInvalidation';
import {fovynDateKey,shiftDateKey} from './fovynDate';
import {weeklyDefaults,weeklyCaptureCategories,type WeeklyCategory} from './weeklyDomain';
import {activePresentation} from './adam/presentation';

const fail = (label:string,error:{message:string}|null) => { if(error) throw new Error(`${label}: ${error.message}`); };
export async function goalOwner(){
  if(!supabase) throw new Error('Fovyn is not connected to Supabase.');
  const {data,error}=await supabase.auth.getUser();
  if(error||!data.user) throw new Error('Sign in to manage your Fovyn data.');
  return data.user;
}

export type AreaRow={key:string;name:string;position:number};
export type UnitRow={key:string;measurement_type:MeasurementType;symbol:string;name:string;system:string;position:number};
export type SubcategoryRow={id:string;area_key:string;name:string;archived_at:string|null};
export type GoalRow={id:string;title:string;description:string|null;area_key:string;subcategory_id:string|null;status:'active'|'dormant'|'completed'|'ended'|'archived';presentation_priority:'primary'|'secondary';goal_kind:'permanent'|'finite'|'maintenance';negotiability:'negotiable'|'non_negotiable';starts_on:string;ends_on:string|null;created_at:string;forest_stage:number}&GoalSourceBinding;
export type RuleRow={id:string;goal_id:string;measurement_type:MeasurementType;unit_key:string|null;custom_unit:string|null;target_operator:TargetOperator;target_min:number;target_max:number|null;period:GoalPeriod;aggregation:Aggregation;effective_from:string;effective_to:string|null};
export type RecordRow={id:string;canonical_record_id?:string|null;value:number;occurred_at:string;activity_date?:string;occurrence_status?:'complete'|'failed'|'skipped'|null;note:string|null;corrected_at:string|null;deleted_at:string|null;unit_key:string|null;custom_unit:string|null;source_type?:string;source_id?:string;source_module?:string;source_label?:string;derived?:boolean};
export type GoalEvent={id:string;event_type:'planted'|'pruned'|'dormant'|'awakened'|'completed'|'ended'|'tree_grew';occurred_at:string;details:Record<string,unknown>};
export type GoalTracker={id:string;name:string;module:ModuleKey;area_key:string;subcategory_id:string|null;measurement_type:MeasurementType;unit_key:string|null;custom_unit:string|null};
export type GoalBundle=GoalRow&{rule:RuleRow|null;ruleHistory:RuleRow[];records:RecordRow[];progressRecords:RecordRow[];progressWarning?:string;recordCurrency?:string|null;events:GoalEvent[];tracker_id:string|null;tracker:GoalTracker|null;tree_stage:number;tree_species:string;tree_asset_key:string;tree_health:string};
export function distinctGoalRecords(records:RecordRow[]){
 const identities=new Map<string,RecordRow>();
 for(const row of records){const table=row.source_type?.replace(/entry$/,'entries').replace(/(session|transaction|note)$/,'$1s'),key=row.source_id&&table?`${table}:${row.source_id}`:row.canonical_record_id??row.id,prior=identities.get(key);if(!prior||!row.canonical_record_id||row.id===key||prior.id!==key)identities.set(key,row);}
 return [...identities.values()];
}
export function legacyMoneyProgress(rule:RuleRow|null,records:RecordRow[]){
 if(rule?.measurement_type!=='money')return{records,currency:null,mixed:false};
 const currencyCode=(r:RecordRow)=>/^[A-Z]{3}$/.test(r.custom_unit??'')?r.custom_unit:null;
 const currencies=[...new Set(records.map(currencyCode).filter(Boolean))];
 if(currencies.length>1)return{records:[],currency:null,mixed:true};
 return{records,currency:currencies[0]??null,mixed:false};
}

export type GoalInput={
  title:string;description?:string;areaKey:string;subcategoryId?:string;
  goalKind:GoalRow['goal_kind'];priority:GoalRow['presentation_priority'];negotiability:GoalRow['negotiability'];startsOn:string;endsOn?:string;
  measurementType:MeasurementType;unitKey?:string;customUnit?:string;
  operator:TargetOperator;targetMin:number;targetMax?:number;period:GoalPeriod;aggregation:Aggregation;
  trackerId?:string;trackerModule?:ModuleKey;trackerName?:string;
  binding?:GoalSourceBinding;
};

export async function loadGoalOptions(){
  const owner=await goalOwner();
  const [areas,units,subcategories,trackers,profile,categories,hobbies]=await Promise.all([
    supabase!.from('areas').select('*').order('position'),
    supabase!.from('measurement_units').select('*').order('measurement_type').order('position'),
    supabase!.from('subcategories').select('id,area_key,name,archived_at').is('archived_at',null).order('name'),
    supabase!.from('trackers').select('id,name,module,area_key,subcategory_id,measurement_type,unit_key,custom_unit').neq('status','archived').order('name'),
    supabase!.from('profiles').select('timezone,week_starts_on,default_currency').eq('id',owner.id).single(),
    supabase!.from('weekly_goal_versions').select('categories').eq('owner_id',owner.id).order('effective_week',{ascending:false}).limit(1),
    supabase!.from('hobbies').select('id,name').eq('owner_id',owner.id).is('archived_at',null)
  ]);
  fail('Areas',areas.error);fail('Units',units.error);fail('Subcategories',subcategories.error);fail('Log items',trackers.error);fail('Profile timezone',profile.error);
  fail('Activity categories',categories.error);fail('Hobby categories',hobbies.error);
  const choices=new Map<string,string>([...weeklyDefaults,...weeklyCaptureCategories,...((categories.data?.[0]?.categories??[]) as WeeklyCategory[])].map(x=>[x.key,x.name]));
  for(const [key,label] of [['walking','Walking'],['running','Running'],['cycling','Cycling'],['exercise','General exercise']])if(!choices.has(key))choices.set(key,label);
  for(const h of hobbies.data??[])choices.set(categoryKeyForName(h.name)??`hobby:${h.id}`,h.name);
  for(const t of trackers.data??[])choices.set(categoryKeyForName(t.name)??`tracker:${t.id}`,t.name);
  return {areas:(areas.data??[]) as AreaRow[],units:(units.data??[]) as UnitRow[],subcategories:(subcategories.data??[]) as SubcategoryRow[],trackers:(trackers.data??[]) as GoalTracker[],timezone:profile.data?.timezone||'UTC',weekStartsOn:Number(profile.data?.week_starts_on??1),currency:profile.data?.default_currency||'USD',categories:[...choices].map(([key,name])=>({key,name}))};
}

export async function deriveGoalRecords(owner:string,goals:readonly (GoalRow&{rule:RuleRow|null})[],timeZone:string,weekStartsOn=1){
 const bound=goals.filter(g=>g.progress_metric&&g.rule).flatMap(goal=>{const bounds=goalPeriodDateBounds(goal.rule!,new Date(),weekStartsOn,goal.starts_on,goal.ends_on,timeZone);return bounds.startDate<bounds.endDateExclusive?[{goal,...bounds}]:[];});
 if(!bound.length)return new Map<string,RecordRow[]>();
 const groups=new Map<string,typeof bound>();
 for(const item of bound){const key=`${item.startDate}:${item.endDateExclusive}`,group=groups.get(key)??[];group.push(item);groups.set(key,group);}
 const results=await Promise.all([...groups.values()].map(async group=>{
  const {startDate,endDateExclusive}=group[0],sources=[...new Set(group.flatMap(x=>metricDefinition(x.goal.progress_metric!).sources))] as ActivitySource[];
  const facts=await loadActivityProjection(owner,activityWindow(startDate,endDateExclusive,timeZone),sources);
  return group.map(({goal})=>[goal.id,goalSourceProgressRecords(goal,goal.rule!,facts)] as const);
 }));return new Map(results.flat());
}

/** Existing explicit source links need no new setup. Read original facts, not
 * a new tracking record; only use values that match the goal's measurement. */
async function loadExplicitDomainRecords(owner:string,goals:readonly (GoalRow&{rule:RuleRow|null})[],window?:ActivityWindow){
 const ids=goals.filter(x=>x.rule&&(!window||!x.progress_metric)).map(x=>x.id),out=new Map<string,RecordRow[]>();if(!ids.length)return out;
 const rules=new Map(goals.map(g=>[g.id,g.rule]));
 const specs=[
  {link:'hobby_entry_goals',source:'hobby_entries',foreign:'entry_id',date:'occurred_at',fields:'id,amount,unit,occurred_at,note,corrected_at,deleted_at',module:'hobbies'},
  {link:'cardio_entry_goals',source:'cardio_entries',foreign:'cardio_entry_id',date:'occurred_at',fields:'id,activity,duration_min,distance_km,occurred_at,performed_on,corrected_at,deleted_at',module:'activity'},
  {link:'sleep_entry_goals',source:'sleep_entries',foreign:'sleep_entry_id',date:'wake_time',fields:'id,bedtime,wake_time,notes,corrected_at,deleted_at',module:'sleep'},
  {link:'note_goals',source:'notes',foreign:'note_id',date:'occurred_at',fields:'id,title,occurred_at,corrected_at,deleted_at',module:'notes'}
 ];
 await Promise.all(specs.map(async spec=>{
  const rows=await collectActivityPages((from,to)=>{
   let q=supabase.from(spec.link).select(`goal_id,${spec.foreign},${spec.source}!inner(${spec.fields})`).eq('owner_id',owner).in('goal_id',ids).is(`${spec.source}.deleted_at`,null);
   if(window)q=q.gte(`${spec.source}.${spec.date}`,window.startAt).lt(`${spec.source}.${spec.date}`,window.endAt);
   return q.order('goal_id').order(spec.foreign).range(from,to);
  });
  for(const link of rows){
   const goalId=String(link.goal_id),rule=rules.get(goalId),row=link[spec.source] as Record<string,unknown>|null;if(!rule||!row)continue;
   const sourceId=String(row.id),date=String(row[spec.date]??''),type=rule.measurement_type,unit=rule.unit_key??'',amount=typeof row.amount==='number'?row.amount:row.amount==null?null:Number(row.amount);let value:number|null=null;
   if(type==='count'&&compatibleSourceUnit('activityCount','count',unit))value=1;
   if(type==='duration'&&compatibleSourceUnit('durationMinutes','duration',unit)){
    const minutes=spec.source==='hobby_entries'?minutesFromAmount(amount,row.unit):spec.source==='cardio_entries'?(row.duration_min==null?null:Number(row.duration_min)):spec.source==='sleep_entries'?(Date.parse(String(row.wake_time))-Date.parse(String(row.bedtime)))/60000:null;
    if(minutes!=null&&Number.isFinite(minutes)&&minutes>=0)value=convertSourceValue('durationMinutes',minutes,unit);
   }
   if(type==='distance'&&spec.source==='cardio_entries'&&row.distance_km!=null&&compatibleSourceUnit('distanceKm','distance',unit))value=convertSourceValue('distanceKm',Number(row.distance_km),unit);
   if(value==null||!Number.isFinite(value)||!date)continue;
   const list=out.get(goalId)??[];list.push({id:`${spec.source}:${sourceId}`,value,occurred_at:date,note:String(row.activity??row.title??row.note??row.notes??`${spec.module} record`),corrected_at:row.corrected_at?String(row.corrected_at):null,deleted_at:null,unit_key:unit,custom_unit:null,source_type:spec.source,source_module:spec.module,source_id:sourceId,derived:true});out.set(goalId,list);
  }
 }));return out;
}

/** Load only the current period and requested sources for Home's primary goals. */
export async function loadGoalPeriodSummaries(owner:string,goals:readonly (GoalRow&{rule:RuleRow|null})[],timeZone:string,weekStartsOn=1){
 const active=goals.filter(g=>g.rule).flatMap(goal=>{const bounds=goalPeriodDateBounds(goal.rule!,new Date(),weekStartsOn,goal.starts_on,goal.ends_on,timeZone);return bounds.startDate<bounds.endDateExclusive?[{goal,...bounds}]:[];});
 const derived=await deriveGoalRecords(owner,active.map(x=>x.goal),timeZone,weekStartsOn);
 const legacy=active.filter(x=>!x.goal.progress_metric),legacyRecords=new Map<string,RecordRow[]>();
 if(legacy.length){
  const start=legacy.map(x=>x.startDate).sort()[0],end=legacy.map(x=>x.endDateExclusive).sort().at(-1)!,window=activityWindow(start,end,timeZone),ids=legacy.map(x=>x.goal.id);
  const [tracking,source,money,explicit]=await Promise.all([
   collectActivityPages((from,to)=>supabase.from('goal_contributions').select('goal_id,record_id,tracking_records!inner(id,canonical_record_id,value,occurred_at,deleted_at,occurrence_status,currency)').eq('owner_id',owner).in('goal_id',ids).gte('tracking_records.occurred_at',window.startAt).lt('tracking_records.occurred_at',window.endAt).is('tracking_records.deleted_at',null).order('goal_id').order('record_id').range(from,to)),
   collectActivityPages((from,to)=>supabase.from('goal_source_contributions').select('goal_id,id,value,occurred_at,source_record_type,source_record_id').eq('owner_id',owner).in('goal_id',ids).gte('occurred_at',window.startAt).lt('occurred_at',window.endAt).order('id').range(from,to)),
   collectActivityPages((from,to)=>supabase.from('money_transaction_goals').select('goal_id,transaction_id,money_transactions!inner(id,amount,currency,destination_amount,destination_currency,transaction_type,occurred_at,deleted_at)').eq('owner_id',owner).in('goal_id',ids).gte('money_transactions.occurred_at',window.startAt).lt('money_transactions.occurred_at',window.endAt).is('money_transactions.deleted_at',null).order('goal_id').order('transaction_id').range(from,to)),
   loadExplicitDomainRecords(owner,legacy.map(x=>x.goal),window)
  ]);
  const add=(id:unknown,row:RecordRow)=>{if(typeof id!=='string')return;const rows=legacyRecords.get(id)??[];rows.push(row);legacyRecords.set(id,rows)};
  for(const x of tracking){const row=x.tracking_records as (RecordRow&{currency?:string})|null;if(row)add(x.goal_id,{...row,custom_unit:row.currency??null})}
  for(const x of source){if(x.value!=null)add(x.goal_id,{id:String(x.id),value:Number(x.value),occurred_at:String(x.occurred_at),note:null,corrected_at:null,deleted_at:null,unit_key:null,custom_unit:null,source_type:String(x.source_record_type),source_id:String(x.source_record_id)})}
  for(const x of money){const tx=x.money_transactions as {id:string;transaction_type:string;amount:number;currency:string;destination_currency:string|null;destination_amount:number|null;occurred_at:string;deleted_at:string|null}|null;if(tx){const transfer=tx.transaction_type==='transfer'&&tx.destination_amount!=null;add(x.goal_id,{id:tx.id,value:Number(transfer?tx.destination_amount:tx.amount),occurred_at:tx.occurred_at,note:null,corrected_at:null,deleted_at:tx.deleted_at,unit_key:null,custom_unit:transfer?tx.destination_currency:tx.currency,source_type:'money_transactions',source_id:tx.id});}}
  for(const [id,records] of explicit)for(const record of records)add(id,record);
 }
 return new Map(goals.flatMap(goal=>{
  if(!goal.rule)return[];const rows=distinctGoalRecords(legacyRecords.get(goal.id)??[]),eligible=eligibleGoalRecords(goal.rule,rows,new Date(),weekStartsOn,goal.starts_on,goal.ends_on,timeZone) as RecordRow[],legacy=legacyMoneyProgress(goal.rule,eligible);
  return [[goal.id,{...goalProgress(goal.rule,goal.progress_metric?derived.get(goal.id)??[]:legacy.records,new Date(),weekStartsOn,goal.starts_on,goal.ends_on,timeZone),unit:goal.progress_currency??legacy.currency??goal.rule.unit_key??goal.rule.custom_unit??'',period:goal.rule.period,sourceLabel:goal.progress_metric?metricDefinition(goal.progress_metric).label:legacy.mixed?'Mixed currencies – select one source currency':'Linked contributions'}] as const];
 }));
}

export async function listGoals():Promise<GoalBundle[]>{
  const owner=await goalOwner();
  const goals=await supabase!.from('goals').select('*').eq('owner_id',owner.id).order('created_at',{ascending:false});
  fail('Goals',goals.error);
  const ids=(goals.data??[]).map(x=>x.id);
  if(!ids.length)return[];
  let eventQuery=supabase!.from('goal_events').select('id,goal_id,event_type,occurred_at,details').in('goal_id',ids).order('occurred_at',{ascending:false});
  if(!activePresentation.forest)eventQuery=eventQuery.neq('event_type','tree_grew');
  const [rules,links,contributions,sourceContributions,moneyContributions,events,trackers,forestOverrides,profile]=await Promise.all([
    supabase!.from('goal_rules').select('*').in('goal_id',ids).order('effective_from',{ascending:false}),
    supabase!.from('goal_trackers').select('goal_id,tracker_id').in('goal_id',ids),
    supabase!.from('goal_contributions').select('goal_id,tracking_records(id,canonical_record_id,value,occurred_at,occurrence_status,note,corrected_at,deleted_at,unit_key,custom_unit,currency)').in('goal_id',ids),
    supabase!.from('goal_source_contributions').select('id,goal_id,source_record_type,source_record_id,value,unit_key,occurred_at,updated_at').in('goal_id',ids),
    supabase!.from('money_transaction_goals').select('goal_id,money_transactions(id,transaction_type,amount,currency,destination_amount,destination_currency,occurred_at,note,corrected_at,deleted_at)').in('goal_id',ids),
    eventQuery,
    supabase!.from('trackers').select('id,name,module,area_key,subcategory_id,measurement_type,unit_key,custom_unit').eq('owner_id',owner.id),
    activePresentation.forest?supabase!.from('forest_test_overrides').select('goal_id,tree_stage,health_state').in('goal_id',ids):Promise.resolve({data:[],error:null}),
    supabase!.from('profiles').select('timezone,week_starts_on').eq('id',owner.id).single()
  ]);
  fail('Goal rules',rules.error);fail('Goal trackers',links.error);fail('Goal records',contributions.error);fail('Source Goal records',sourceContributions.error);fail('Money Goal records',moneyContributions.error);fail('Goal Growth Rings',events.error);fail('Goal Log items',trackers.error);fail('Goal Tree QA state',forestOverrides.error);
  fail('Goal calendar',profile.error);
  const bundles=(goals.data??[]).map(goal=>{const override=(forestOverrides.data??[]).find(row=>row.goal_id===goal.id),stage=Math.max(1,Math.min(27,Number(override?.tree_stage??goal.forest_stage??1)));return({
    ...(goal as GoalRow),tree_stage:stage,tree_species:forestSpecies(stage),tree_asset_key:`forest.tree.stage${String(stage).padStart(2,'0')}`,tree_health:(override?.health_state??'healthy').replaceAll('_',' '),
    rule:((rules.data??[]).find(x=>x.goal_id===goal.id&&x.effective_to===null)??null) as RuleRow|null,
    ruleHistory:(rules.data??[]).filter(x=>x.goal_id===goal.id) as RuleRow[],
    tracker_id:(links.data??[]).find(x=>x.goal_id===goal.id)?.tracker_id??null,
    tracker:((trackers.data??[]).find(x=>x.id===(links.data??[]).find(link=>link.goal_id===goal.id)?.tracker_id)??null) as GoalTracker|null,
    records:[
      ...(contributions.data??[]).filter(x=>x.goal_id===goal.id).flatMap(x=>{const r=x.tracking_records as unknown as (RecordRow&{currency?:string})|null;return r?[{...r,custom_unit:r.currency??r.custom_unit}]:[]}),
      ...(sourceContributions.data??[]).filter(x=>x.goal_id===goal.id&&x.value!=null).map(source=>({id:source.id,value:Number(source.value),occurred_at:source.occurred_at,note:null,corrected_at:source.updated_at,deleted_at:null,unit_key:source.unit_key,custom_unit:null,source_type:source.source_record_type,source_id:source.source_record_id,source_module:'nutrition',derived:true} satisfies RecordRow)),
      ...(moneyContributions.data??[]).filter(x=>x.goal_id===goal.id).flatMap(x=>{const transaction=x.money_transactions as unknown as {id:string;transaction_type:string;amount:number;currency:string;destination_amount:number|null;destination_currency:string|null;occurred_at:string;note:string|null;corrected_at:string|null;deleted_at:string|null}|null;if(!transaction)return[];const transfer=transaction.transaction_type==='transfer'&&transaction.destination_amount!=null;return[{id:transaction.id,value:Number(transfer?transaction.destination_amount:transaction.amount),occurred_at:transaction.occurred_at,note:transaction.note,corrected_at:transaction.corrected_at,deleted_at:transaction.deleted_at,unit_key:null,custom_unit:transfer?transaction.destination_currency:transaction.currency,source_type:'money_transactions',source_id:transaction.id,source_module:'money',derived:true} satisfies RecordRow]}),
    ].filter(record=>!record.deleted_at),
    progressRecords:[] as RecordRow[],events:(events.data??[]).filter(x=>x.goal_id===goal.id) as GoalEvent[]
  })});
  const [derived,explicit]=await Promise.all([deriveGoalRecords(owner.id,bundles,profile.data?.timezone||'UTC',Number(profile.data?.week_starts_on??1)),loadExplicitDomainRecords(owner.id,bundles)]);
  return bundles.map(goal=>{const records=distinctGoalRecords([...goal.records,...(explicit.get(goal.id)??[])]),eligible=goal.rule?eligibleGoalRecords(goal.rule,records,new Date(),Number(profile.data?.week_starts_on??1),goal.starts_on,goal.ends_on,profile.data?.timezone||'UTC') as RecordRow[]:[],legacy=legacyMoneyProgress(goal.rule,eligible);return{...goal,records,recordCurrency:legacy.currency,progressWarning:!goal.progress_metric&&legacy.mixed?'Linked records use different currencies. Choose a single currency progress source to calculate progress.':undefined,progressRecords:goal.progress_metric?(derived.get(goal.id)??[]):legacy.mixed?[]:records}});
}

export type GoalMetadataInput={title:string;description:string;areaKey:string;subcategoryId?:string;priority:GoalRow['presentation_priority']};
export async function updateGoalMetadata(goal:GoalBundle,input:GoalMetadataInput){const owner=await goalOwner();fail('Edit Goal',(await supabase.from('goals').update({title:input.title.trim(),description:input.description.trim()||null,area_key:input.areaKey,subcategory_id:input.subcategoryId||null,presentation_priority:input.priority,updated_at:new Date().toISOString()}).eq('id',goal.id).eq('owner_id',owner.id)).error)}

export type GoalPruneInput={operator:TargetOperator;targetMin:number;targetMax?:number;period:GoalPeriod;aggregation:Aggregation};
export async function pruneGoal(goal:GoalBundle,input:GoalPruneInput){
 const owner=await goalOwner();if(!goal.rule)throw new Error('This Goal has no current rule to Prune.');
 const profile=await supabase.from('profiles').select('timezone').eq('id',owner.id).single();fail('Goal calendar',profile.error);
 const effective=fovynDateKey(profile.data?.timezone||'UTC'),next={target_operator:input.operator,target_min:input.targetMin,target_max:input.operator==='range'?input.targetMax:null,period:input.period,aggregation:input.aggregation};
 validateGoalSource({progress_metric:goal.progress_metric,progress_category_key:goal.progress_category_key,progress_currency:goal.progress_currency},{...goal.rule,...next});
 if(Object.entries(next).every(([key,value])=>String(goal.rule?.[key as keyof RuleRow])===String(value)))return;
 if(goal.rule.effective_from>=effective)fail('Update same-day Goal rule',(await supabase.from('goal_rules').update(next).eq('id',goal.rule.id).eq('owner_id',owner.id)).error);
 else{
  fail('Close prior Goal rule',(await supabase.from('goal_rules').update({effective_to:shiftDateKey(effective,-1)}).eq('id',goal.rule.id).eq('owner_id',owner.id)).error);
  fail('Create prospective Goal rule',(await supabase.from('goal_rules').insert({goal_id:goal.id,owner_id:owner.id,measurement_type:goal.rule.measurement_type,unit_key:goal.rule.unit_key,custom_unit:goal.rule.custom_unit,...next,effective_from:effective})).error);
 }
 notifyActivityChange('goals');
}

export async function createGoal(input:GoalInput){
  await goalOwner();
  const binding=input.binding??manualGoalBinding;
  validateGoalSource(binding,{measurement_type:input.measurementType,unit_key:input.unitKey??null,aggregation:input.aggregation});
  const created=await supabase!.rpc('create_goal_bundle_v23',{p_input:{title:input.title,description:input.description??'',area_key:input.areaKey,subcategory_id:input.subcategoryId??'',goal_kind:input.goalKind,presentation_priority:input.priority,negotiability:input.negotiability,starts_on:input.startsOn,ends_on:input.endsOn??'',measurement_type:input.measurementType,unit_key:input.unitKey??'',custom_unit:input.customUnit??'',target_operator:input.operator,target_min:input.targetMin,target_max:input.targetMax??'',period:input.period,aggregation:input.aggregation,tracker_id:binding.progress_metric?'':input.trackerId??'',tracker_module:input.trackerModule??'metrics',tracker_name:input.trackerName??input.title,...binding}});
  fail('Create Goal',created.error);
  if(!created.data)throw new Error('Create Goal returned no record.');
  notifyActivityChange('goals');return created.data as string;
}

export async function updateGoal(goal:GoalBundle,input:GoalInput){
  const owner=await goalOwner();
  const binding=input.binding??{progress_metric:goal.progress_metric??null,progress_category_key:goal.progress_category_key??null,progress_currency:goal.progress_currency??null};
  validateGoalSource(binding,{measurement_type:input.measurementType,unit_key:input.unitKey??null,aggregation:input.aggregation});
  const next={measurement_type:input.measurementType,unit_key:input.measurementType==='custom'?null:input.unitKey??null,custom_unit:input.measurementType==='custom'?input.customUnit??null:null,target_operator:input.operator,target_min:input.targetMin,target_max:input.operator==='range'?input.targetMax??null:null,period:input.period,aggregation:input.aggregation};
  const profile=await supabase.from('profiles').select('timezone').eq('id',owner.id).single();fail('Goal calendar',profile.error);
  const effective=fovynDateKey(profile.data?.timezone||'UTC');
  if(goal.rule&&Object.entries(next).some(([k,v])=>String(goal.rule?.[k as keyof RuleRow])!==String(v))){
    if(goal.rule.effective_from>=effective){
      fail('Update Goal rule',(await supabase!.from('goal_rules').update(next).eq('id',goal.rule.id).eq('owner_id',owner.id)).error);
    }else{
      fail('Close Goal rule',(await supabase!.from('goal_rules').update({effective_to:shiftDateKey(effective,-1)}).eq('id',goal.rule.id).eq('owner_id',owner.id)).error);
      fail('Create Goal rule',(await supabase!.from('goal_rules').insert({goal_id:goal.id,owner_id:owner.id,...next,effective_from:effective})).error);
    }
  }
  fail('Update Goal',(await supabase!.from('goals').update({title:input.title,description:input.description||null,area_key:input.areaKey,subcategory_id:input.subcategoryId||null,goal_kind:input.goalKind,presentation_priority:input.priority,negotiability:input.negotiability,starts_on:input.startsOn,ends_on:input.endsOn||null,...binding,updated_at:new Date().toISOString()}).eq('id',goal.id).eq('owner_id',owner.id)).error);
  if(!binding.progress_metric&&(input.startsOn!==goal.starts_on||(input.endsOn||null)!==goal.ends_on))fail('Recalculate Goal history',(await supabase!.rpc('relink_goal_tracker_records',{p_goal_id:goal.id})).error);
  notifyActivityChange('goals');
}

export async function setGoalStatus(goal:GoalBundle,status:GoalRow['status']){
  await goalOwner();
  fail('Update Goal status',(await supabase!.rpc('set_goal_lifecycle',{p_goal_id:goal.id,p_status:status})).error);notifyActivityChange('goals');
}

export async function deleteEmptyGoal(goal:GoalBundle){
  if(goal.records.length||goal.progress_metric)throw new Error('Goals with history must be archived, not deleted.');
  fail('Delete Goal',(await supabase!.from('goals').delete().eq('id',goal.id)).error);notifyActivityChange('goals');
}

export async function addGoalRecord(goal:GoalBundle,value:number,occurrenceDate:string,timezone:string,note='',requestId=crypto.randomUUID()){
  await goalOwner();
  if(goal.progress_metric)throw new Error('Log this activity in its source module; Goal progress updates automatically.');
  if(!goal.tracker_id||!goal.rule)throw new Error('This Goal has no contributing tracker.');
  const occurredAt=fovynDateInstant(occurrenceDate,timezone,12).toISOString();
  const result=await supabase!.rpc('add_goal_contribution',{p_goal_id:goal.id,p_value:value,p_note:note||null,p_occurred_at:occurredAt,p_request_id:requestId});
  if(result.error){console.error('Goal contribution write failed',result.error);throw new Error("We couldn't log that contribution. Please try again.")}notifyActivityChange('tracking_records');
}

export async function updateGoalRecord(goal:GoalBundle,record:RecordRow,value:number,occurrenceDate:string,timezone:string,note=''){
  await goalOwner();
  if(record.derived)throw new Error('Correct this record in its source module.');
  const occurredAt=fovynDateInstant(occurrenceDate,timezone,12).toISOString();
  const result=await supabase!.rpc('correct_goal_contribution',{p_goal_id:goal.id,p_record_id:record.id,p_value:value,p_note:note||null,p_occurred_at:occurredAt});
  if(result.error){console.error('Goal contribution correction failed',result.error);throw new Error("We couldn't correct that contribution. Please try again.")}
}

export async function deleteGoalRecord(record:RecordRow){
  const owner=await goalOwner();
  if(record.derived)throw new Error('Remove this record in its source module.');
  fail('Remove contribution',(await supabase!.from('tracking_records').update({deleted_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',record.id).eq('owner_id',owner.id).is('deleted_at',null)).error);
  notifyActivityChange('tracking_records');
}
