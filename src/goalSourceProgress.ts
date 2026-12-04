import type {ActivityFact,ActivityMeasure,ActivitySource} from './activityProjection';
import type {GoalRule,MeasurementType} from './goalsDomain';

type MetricDefinition={label:string;measure:ActivityMeasure;measurement:MeasurementType;sources:readonly ActivitySource[];unitAliases:readonly string[];category?:boolean;transactionType?:'income'|'expense'|'transfer'};
const countUnits=['count','number','session','sessions','occurrence','occurrences','step','steps','book','books','entry','entries'];
const durationUnits=['min','minute','minutes','h','hr','hour','hours','s','sec','second','seconds'];
const distanceUnits=['km','kilometer','kilometers','kilometre','kilometres','m','metre','metres','meter','meters','mi','mile','miles'];
const massUnits=['g','gram','grams','kg','kilogram','kilograms','mg','milligram','milligrams'];
const calorieUnits=['kcal','kilocalorie','kilocalories','calorie','calories','kj','kilojoule','kilojoules'];
const generalSources=['weekly_activity_entries','tracking_records','hobby_entries','cardio_entries','health_exercise_sessions','training_sessions'] as const;
export const goalSourceMetrics={
 trainingCount:{label:'Completed gym / training sessions',measure:'trainingCount',measurement:'count',sources:['training_sessions','weekly_activity_entries'],unitAliases:countUnits},
 trainingDurationMinutes:{label:'Training duration',measure:'trainingDurationMinutes',measurement:'duration',sources:['training_sessions'],unitAliases:durationUnits},
 rehabCount:{label:'Rehabilitation sessions',measure:'rehabCount',measurement:'count',sources:['training_sessions','weekly_activity_entries'],unitAliases:countUnits},
 rehabDurationMinutes:{label:'Rehabilitation duration',measure:'rehabDurationMinutes',measurement:'duration',sources:['training_sessions'],unitAliases:durationUnits},
 readingMinutes:{label:'Reading / audiobook duration',measure:'readingMinutes',measurement:'duration',sources:['weekly_activity_entries','tracking_records','hobby_entries'],unitAliases:durationUnits},
 booksCompleted:{label:'Books completed',measure:'booksCompleted',measurement:'count',sources:['reading_books'],unitAliases:countUnits},
 activityCount:{label:'General activity count',measure:'activityCount',measurement:'count',sources:generalSources,unitAliases:countUnits,category:true},
 durationMinutes:{label:'General activity duration',measure:'durationMinutes',measurement:'duration',sources:generalSources,unitAliases:durationUnits,category:true},
 distanceKm:{label:'Activity distance',measure:'distanceKm',measurement:'distance',sources:generalSources,unitAliases:distanceUnits,category:true},
 consumedCalories:{label:'Calories consumed',measure:'consumedCalories',measurement:'energy',sources:['nutrition_entries'],unitAliases:calorieUnits},
 proteinGrams:{label:'Protein consumed',measure:'proteinGrams',measurement:'mass',sources:['nutrition_entries'],unitAliases:massUnits},
 carbohydrateGrams:{label:'Carbohydrate consumed',measure:'carbohydrateGrams',measurement:'mass',sources:['nutrition_entries'],unitAliases:massUnits},
 fatGrams:{label:'Fat consumed',measure:'fatGrams',measurement:'mass',sources:['nutrition_entries'],unitAliases:massUnits},
 fibreGrams:{label:'Fibre consumed',measure:'fibreGrams',measurement:'mass',sources:['nutrition_entries'],unitAliases:massUnits},
 consumedEntries:{label:'Consumed diary entries',measure:'consumedEntries',measurement:'count',sources:['nutrition_entries'],unitAliases:countUnits},
 sleepMinutes:{label:'Recorded sleep duration',measure:'sleepMinutes',measurement:'duration',sources:['sleep_entries','health_sleep_sessions'],unitAliases:durationUnits},
 measuredSteps:{label:'Measured steps',measure:'measuredSteps',measurement:'count',sources:['health_daily_summaries'],unitAliases:countUnits},
 cyclingEquivalentSteps:{label:'Estimated cycling-equivalent steps',measure:'cyclingEquivalentSteps',measurement:'count',sources:['health_daily_summaries'],unitAliases:countUnits},
 moneyIncome:{label:'Recorded income',measure:'moneyAmount',measurement:'money',sources:['money_transactions'],unitAliases:[],transactionType:'income'},
 moneyExpense:{label:'Recorded spending',measure:'moneyAmount',measurement:'money',sources:['money_transactions'],unitAliases:[],transactionType:'expense'},
 moneyTransferIn:{label:'Money transferred in (destination currency)',measure:'moneyAmount',measurement:'money',sources:['money_transactions'],unitAliases:[],transactionType:'transfer'},
} as const satisfies Record<string,MetricDefinition>;

export type GoalSourceMetric=keyof typeof goalSourceMetrics;
export type GoalSourceBinding={progress_metric:GoalSourceMetric|null;progress_category_key:string|null;progress_currency:string|null};
export const manualGoalBinding:GoalSourceBinding={progress_metric:null,progress_category_key:null,progress_currency:null};
export function metricDefinition(metric:GoalSourceMetric):MetricDefinition{return goalSourceMetrics[metric]}
export function isGoalSourceMetric(value:unknown):value is GoalSourceMetric{return typeof value==='string'&&Object.hasOwn(goalSourceMetrics,value)}
const normalUnit=(unit:string|null|undefined)=>(unit??'').trim().toLowerCase();
export function compatibleSourceUnit(metric:GoalSourceMetric,measurement:MeasurementType,unit:string|null){
 const def=metricDefinition(metric),u=normalUnit(unit);if(def.measurement!==measurement)return false;
 if(measurement==='money')return u==='currency'||/^[a-z]{3}$/.test(u);
 if(measurement==='count'){
  if(['count','number'].includes(u))return true;
  if(metric==='measuredSteps'||metric==='cyclingEquivalentSteps')return ['step','steps'].includes(u);
  if(metric==='booksCompleted')return ['book','books'].includes(u);
  if(metric==='consumedEntries')return ['entry','entries','occurrence','occurrences'].includes(u);
  return ['session','sessions','occurrence','occurrences'].includes(u);
 }
 return def.unitAliases.includes(u);
}
export function validateGoalSource(binding:GoalSourceBinding,rule:Pick<GoalRule,'measurement_type'|'unit_key'|'aggregation'>){
 if(!binding.progress_metric){if(binding.progress_category_key||binding.progress_currency)throw new Error('An activity source is required.');return;}
 if(!isGoalSourceMetric(binding.progress_metric))throw new Error('Choose a supported activity source.');
 const def=metricDefinition(binding.progress_metric);
 if(!compatibleSourceUnit(binding.progress_metric,rule.measurement_type,rule.unit_key))throw new Error('Choose a compatible measurement and unit for this activity source.');
 if(rule.aggregation==='count')throw new Error('Use Total, Average, or Latest rather than counting source records.');
 if(binding.progress_category_key&&!def.category)throw new Error('This activity source does not use a category.');
 if(def.measurement==='money'&&!/^[A-Z]{3}$/.test(binding.progress_currency??''))throw new Error('Choose the goal currency.');
 if(def.measurement!=='money'&&binding.progress_currency)throw new Error('Currencies apply only to financial goals.');
}

/** Canonical quantities are in minutes, km, grams, kcal or source currency. */
export function convertSourceValue(metric:GoalSourceMetric,value:number,unit:string|null){
 const measurement=metricDefinition(metric).measurement,u=normalUnit(unit);
 if(measurement==='duration')return ['h','hr','hour','hours'].includes(u)?value/60:['s','sec','second','seconds'].includes(u)?value*60:value;
 if(measurement==='distance')return ['m','metre','metres','meter','meters'].includes(u)?value*1000:['mi','mile','miles'].includes(u)?value/1.609344:value;
 if(measurement==='mass')return ['kg','kilogram','kilograms'].includes(u)?value/1000:['mg','milligram','milligrams'].includes(u)?value*1000:value;
 if(measurement==='energy')return ['kj','kilojoule','kilojoules'].includes(u)?value*4.184:value;
 return value;
}

export type DerivedGoalRecord={id:string;value:number;occurred_at:string;activity_date:string;note:string;corrected_at:null;deleted_at:null;unit_key:string|null;custom_unit:string|null;source_type:ActivitySource;source_id:string;source_module:string;source_label:string;derived:true};
export function goalSourceProgressRecords(binding:GoalSourceBinding,rule:GoalRule,facts:readonly ActivityFact[]):DerivedGoalRecord[]{
 if(!binding.progress_metric)return [];
 validateGoalSource(binding,rule);
 const metric=binding.progress_metric,def=metricDefinition(metric),seen=new Set<string>();
 return facts.flatMap(fact=>{
   if(!def.sources.includes(fact.source)||binding.progress_category_key&&fact.categoryKey!==binding.progress_category_key&&!fact.weeklyCategoryKeys?.includes(binding.progress_category_key))return[];
   if(def.transactionType&&(fact.transactionType!==def.transactionType||fact.currency!==binding.progress_currency))return[];
   const quantity=fact.measurements[def.measure];
   if(quantity==null||!Number.isFinite(quantity)||seen.has(fact.identity))return[];
   seen.add(fact.identity);
   return[{id:fact.identity,value:convertSourceValue(metric,quantity,rule.unit_key),occurred_at:fact.occurredAt,activity_date:fact.dateKey,note:fact.title+(fact.possibleDuplicate?' · possible overlap; review in source':''),corrected_at:null,deleted_at:null,unit_key:rule.unit_key,custom_unit:binding.progress_currency,source_type:fact.source,source_id:fact.sourceId,source_module:fact.module,source_label:fact.title,derived:true as const}];
 });
}
