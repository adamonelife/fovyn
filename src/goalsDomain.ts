import {dateWeekday, fovynDateKey, fovynDateInstant, shiftDateKey} from './fovynDate';

export type MeasurementType =
  | 'weight' | 'distance' | 'duration' | 'money' | 'energy' | 'mass'
  | 'percentage' | 'volume' | 'count' | 'time' | 'rating' | 'custom';
export type TargetOperator = 'minimum' | 'maximum' | 'exact' | 'range';
export type GoalPeriod = 'day' | 'week' | 'month' | 'total';
export type Aggregation = 'sum' | 'count' | 'latest' | 'average';

export type GoalRule = {
  id: string;
  measurement_type: MeasurementType;
  unit_key: string | null;
  custom_unit: string | null;
  target_operator: TargetOperator;
  target_min: number;
  target_max: number | null;
  period: GoalPeriod;
  aggregation: Aggregation;
  effective_from: string;
  effective_to: string | null;
};

export type GoalRecord = { value: number; occurred_at: string; activity_date?:string; deleted_at?: string | null; occurrence_status?:'complete'|'failed'|'skipped'|null };

export type ConversionUnit={measurement_type:MeasurementType;to_base_factor:number};
export function convertValue(value:number,from:ConversionUnit,to:ConversionUnit){
  if(from.measurement_type!==to.measurement_type)throw new Error('Units must measure the same thing.');
  if(from.to_base_factor<=0||to.to_base_factor<=0)throw new Error('Unit conversion factors must be positive.');
  return value*from.to_base_factor/to.to_base_factor;
}

export function periodStart(period: GoalPeriod, now = new Date(), weekStartsOn = 1, timezone='UTC') {
  if (period === 'total') return null;
  const day=fovynDateKey(timezone,now);
  const date=period==='day'?day:period==='month'?`${day.slice(0,7)}-01`:shiftDateKey(day,-((dateWeekday(day)-weekStartsOn+7)%7));
  return fovynDateInstant(date,timezone);
}

/** Calendar boundaries must match Weekly; date-only source records retain their authoritative activity date. */
export function goalPeriodDateBounds(rule:GoalRule,now=new Date(),weekStartsOn=1,startsOn?:string,endsOn?:string|null,timezone='UTC'){
  const today=fovynDateKey(timezone,now),start=periodStart(rule.period,now,weekStartsOn,timezone);
  const startDate=[start?fovynDateKey(timezone,start):rule.effective_from,rule.effective_from,startsOn].filter((x):x is string=>Boolean(x)).sort().at(-1)!;
  const endDate=[today,endsOn,rule.effective_to].filter((x):x is string=>Boolean(x)).sort()[0];
  return {startDate,endDate,endDateExclusive:shiftDateKey(endDate,1)};
}

export function eligibleGoalRecords(rule:GoalRule,records:GoalRecord[],now=new Date(),weekStartsOn=1,startsOn?:string,endsOn?:string|null,timezone='UTC'){
  const {startDate,endDate}=goalPeriodDateBounds(rule,now,weekStartsOn,startsOn,endsOn,timezone);
  return records
    .filter(record => !record.deleted_at)
    .filter(record=>!record.occurrence_status||record.occurrence_status==='complete')
    .filter(record=>record.value!=null&&Number.isFinite(Number(record.value)))
    .filter(record=>{const instant=new Date(record.occurred_at);if(!record.activity_date&&!Number.isFinite(instant.getTime()))return false;const day=record.activity_date??fovynDateKey(timezone,instant);return day>=startDate&&day<=endDate;})
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
}

export function aggregateRecords(rule: GoalRule, records: GoalRecord[], now = new Date(), weekStartsOn = 1, startsOn?:string, endsOn?:string|null,timezone='UTC') {
  return aggregateEligible(rule,eligibleGoalRecords(rule,records,now,weekStartsOn,startsOn,endsOn,timezone));
}

function aggregateEligible(rule:GoalRule,eligible:GoalRecord[]){
  if (!eligible.length) return 0;
  if (rule.aggregation === 'count') return eligible.length;
  if (rule.aggregation === 'latest') return Number(eligible[0].value);
  const total = eligible.reduce((sum, record) => sum + Number(record.value), 0);
  return rule.aggregation === 'average' ? total / eligible.length : total;
}

export function progressFor(rule: GoalRule, actual: number) {
  const min = Number(rule.target_min);
  const max = rule.target_max === null ? null : Number(rule.target_max);
  if (rule.target_operator === 'minimum') return min <= 0 ? 100 : Math.max(0, Math.min(100, actual / min * 100));
  if (rule.target_operator === 'maximum') return actual <= min ? 100 : Math.max(0, Math.min(100, min / actual * 100));
  if (rule.target_operator === 'range' && max !== null) {
    if (actual >= min && actual <= max) return 100;
    if (actual < min) return min <= 0 ? 0 : Math.max(0, Math.min(100, actual / min * 100));
    return Math.max(0, Math.min(100, max / actual * 100));
  }
  if (min === 0) return actual === 0 ? 100 : 0;
  return Math.max(0, Math.min(100, (1 - Math.abs(actual - min) / Math.abs(min)) * 100));
}

export function goalProgress(rule: GoalRule, records: GoalRecord[], now = new Date(), weekStartsOn = 1, startsOn?:string, endsOn?:string|null,timezone='UTC') {
  const eligible=eligibleGoalRecords(rule,records,now,weekStartsOn,startsOn,endsOn,timezone);
  const actual=aggregateEligible(rule,eligible);
  return { actual, percent: eligible.length?progressFor(rule, actual):0, hasData:eligible.length>0 };
}

export function targetLabel(rule: GoalRule, symbol: string) {
  const suffix = symbol ? ` ${symbol}` : '';
  if (rule.target_operator === 'range') return `${rule.target_min}–${rule.target_max}${suffix} / ${rule.period}`;
  const prefix = rule.target_operator === 'minimum' ? 'At least ' : rule.target_operator === 'maximum' ? 'At most ' : 'Exactly ';
  return `${prefix}${rule.target_min}${suffix} / ${rule.period}`;
}
