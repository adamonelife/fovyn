import {fovynDateInstant,fovynDateKey} from './fovynDate';
import {categoryForWeek,type GoalVersion} from './weeklyDomain';
import {categoryKeyForName,normaliseActivityName as normalized} from './activityCategory';
import {historicalWorkoutInstant} from './historicalWorkout';
export {categoryKeyForName} from './activityCategory';

/** A read-side fact only: no copied/independently editable activity is saved. */
export type ActivitySource='weekly_activity_entries'|'training_sessions'|'tracking_records'|'hobby_entries'|'cardio_entries'|'nutrition_entries'|'sleep_entries'|'health_exercise_sessions'|'health_sleep_sessions'|'health_daily_summaries'|'reading_books'|'money_transactions';
export type ActivityMeasure='trainingCount'|'trainingDurationMinutes'|'rehabCount'|'rehabDurationMinutes'|'readingMinutes'|'booksCompleted'|'activityCount'|'durationMinutes'|'distanceKm'|'consumedCalories'|'proteinGrams'|'carbohydrateGrams'|'fatGrams'|'fibreGrams'|'sleepMinutes'|'measuredSteps'|'cyclingEquivalentSteps'|'moneyAmount'|'consumedEntries';
export type ActivityFact={source:ActivitySource;sourceId:string;sourceDefinitionId?:string;identity:string;ownerId:string|null;module:string;occurredAt:string;dateKey:string;timeKnown:boolean;title:string;detail:string;categoryKey:string|null;weeklyCategoryKeys?:string[];quantity:number|null;unit:string|null;measurements:Partial<Record<ActivityMeasure,number>>;currency?:string;transactionType?:string;externalSourceId?:string;externalOrigin?:string;startAt?:string;endAt?:string;possibleDuplicate?:boolean;corrected?:boolean};
export type ActivityWindow={startDate:string;endDateExclusive:string;timeZone:string;startAt:string;endAt:string};
export type ProjectionRow=Record<string,unknown>;
export type ActivityProjectionRows=Partial<Record<ActivitySource|'trackers'|'hobbies'|'weekly_goal_versions',ProjectionRow[]>>;

export function sourceIdentity(source:string,id:string){return `${source}:${id}`}
function validDateKey(date:string){return /^\d{4}-\d{2}-\d{2}$/.test(date)&&!Number.isNaN(Date.parse(`${date}T12:00:00Z`))&&new Date(`${date}T12:00:00Z`).toISOString().slice(0,10)===date}
export function activityWindow(startDate:string,endDateExclusive:string,timeZone:string):ActivityWindow{
  if(!validDateKey(startDate)||!validDateKey(endDateExclusive)||startDate>=endDateExclusive)throw new Error('Choose a valid activity date range.');
  return{startDate,endDateExclusive,timeZone,startAt:fovynDateInstant(startDate,timeZone).toISOString(),endAt:fovynDateInstant(endDateExclusive,timeZone).toISOString()};
}

const text=(value:unknown)=>typeof value==='string'?value:'';
const number=(value:unknown)=>value==null||value===''||!Number.isFinite(Number(value))?null:Number(value);
export function minutesFromAmount(amount:unknown,unit:unknown):number|null{
  const n=number(amount);if(n===null||n<0)return null;
  switch(normalized(text(unit))){case'min':case'minute':case'minutes':return n;case'h':case'hr':case'hrs':case'hour':case'hours':return n*60;case's':case'sec':case'seconds':case'second':return n/60;default:return null;}
}
function distanceKm(amount:unknown,unit:unknown):number|null{
  const n=number(amount);if(n===null||n<0)return null;
  switch(normalized(text(unit))){case'km':case'kilometer':case'kilometers':case'kilometre':case'kilometres':return n;case'm':case'meter':case'meters':case'metre':case'metres':return n/1000;case'mi':case'mile':case'miles':return n*1.609344;default:return null;}
}

/** Date-only strength sessions cannot establish a true temporal match. Mark
 * a current possible overlap for display and exclude the imported activity
 * from additive activity measures; never rewrite either source row. */
export function reconcileHealthWorkout(training:{id:string;performed_on:string;duration_min?:number|null;session_type?:string|null}[],health:{id:string;local_date:string;possible_training_overlap?:boolean;exercise_type?:number;exercise_label?:string}[]):Map<string,'possible_duplicate'|'distinct'>{
  const days=new Set(training.map(row=>row.performed_on));
  return new Map(health.map(row=>[row.id,days.has(row.local_date)&&(row.possible_training_overlap||row.exercise_type===70||/strength|weightlift/i.test(row.exercise_label??''))?'possible_duplicate':'distinct']));
}

export const activitySources:ActivitySource[]=['weekly_activity_entries','training_sessions','tracking_records','hobby_entries','cardio_entries','nutrition_entries','sleep_entries','health_exercise_sessions','health_sleep_sessions','health_daily_summaries','reading_books','money_transactions'];

/** Legacy cross-module rows have no shared UUID. Even an exact time/amount
 * match is only a review signal, never authority to erase or suppress a fact. */
export function flagPotentialDuplicateActivities(facts:readonly ActivityFact[]):ActivityFact[]{
  const sources=new Set<ActivitySource>(['weekly_activity_entries','tracking_records','hobby_entries','cardio_entries']);
  const groups=new Map<string,Set<ActivitySource>>();
  const keys=new Map<string,string>();
  for(const fact of facts){
    if(!sources.has(fact.source)||!fact.timeKnown||!fact.categoryKey)continue;
    const measure=fact.measurements.durationMinutes!=null?'durationMinutes':fact.measurements.activityCount!=null?'activityCount':null;
    if(!measure)continue;
    const key=JSON.stringify([fact.categoryKey,fact.occurredAt,measure,fact.measurements[measure]]);
    keys.set(fact.identity,key);
    if(!groups.has(key))groups.set(key,new Set());
    groups.get(key)!.add(fact.source);
  }
  return facts.map(fact=>{
    const key=keys.get(fact.identity),suspected=key!=null&&(groups.get(key)?.size??0)>1;
    return suspected&&!fact.possibleDuplicate?{...fact,possibleDuplicate:true,detail:`${fact.detail} · possible overlap; review source entries`}:fact;
  });
}

export function projectActivities(rows:ActivityProjectionRows,window:ActivityWindow):ActivityFact[]{
  const projected:ActivityFact[]=[];
  const active=(key:keyof ActivityProjectionRows)=>(rows[key]??[]).filter(row=>!row.deleted_at);
  const named=(key:'hobbies'|'trackers')=>new Map(active(key).map(row=>[text(row.id),row]));
  const trackers=named('trackers'),hobbies=named('hobbies');
  const training=active('training_sessions');
  const gymDays=new Set(training.filter(row=>row.session_type!=='rehab').map(row=>text(row.performed_on))),rehabDays=new Set(training.filter(row=>row.session_type==='rehab').map(row=>text(row.performed_on)));
  const healthOverlap=reconcileHealthWorkout(training.map(row=>({id:text(row.id),performed_on:text(row.performed_on)})),active('health_exercise_sessions').map(row=>({id:text(row.id),local_date:text(row.started_at)&&!Number.isNaN(Date.parse(text(row.started_at)))?fovynDateKey(window.timeZone,new Date(text(row.started_at))):text(row.local_date),possible_training_overlap:row.possible_training_overlap===true,exercise_type:number(row.exercise_type)??undefined,exercise_label:text(row.exercise_label)})));
  const versions=active('weekly_goal_versions').filter(row=>Array.isArray(row.categories)) as unknown as GoalVersion[];
  const categoryAt=(key:string,date:string)=>categoryForWeek(versions,date,key);
  function fact(source:ActivitySource,row:ProjectionRow,properties:Pick<ActivityFact,'module'|'title'|'detail'|'categoryKey'|'quantity'|'unit'|'measurements'> & Partial<ActivityFact>,instant?:unknown,date?:unknown){
    const sourceId=text(row.id),dateKey=text(date)||(text(instant)&&!Number.isNaN(Date.parse(text(instant)))?fovynDateKey(window.timeZone,new Date(text(instant))):'');
    if(!sourceId||!validDateKey(dateKey)||dateKey<window.startDate||dateKey>=window.endDateExclusive)return;
    const timeKnown=Boolean(text(instant)&&!Number.isNaN(Date.parse(text(instant))));
    const occurredAt=timeKnown?new Date(text(instant)).toISOString():fovynDateInstant(dateKey,window.timeZone,12).toISOString();
    // A user-defined historical binding may use a category ID different
    // from the source's display-name alias. Preserve one fact and expose
    // only explicitly configured aliases (never infer a goal from its name).
    const weeklyCategoryKeys=properties.sourceDefinitionId?versions.filter(v=>v.effective_week<=dateKey).sort((a,b)=>b.effective_week.localeCompare(a.effective_week))[0]?.categories.filter(c=>c.sourceBinding?.source===source&&c.sourceBinding.id===properties.sourceDefinitionId).map(c=>c.key):undefined;
    projected.push({source,sourceId,identity:sourceIdentity(source,sourceId),ownerId:text(row.owner_id)||null,occurredAt,dateKey,timeKnown,corrected:Boolean(row.corrected_at),...properties,...(weeklyCategoryKeys?.length?{weeklyCategoryKeys}:{})});
  }
  const measureDuration=(value:number|null,measurements:ActivityFact['measurements'])=>{if(value!=null)measurements.durationMinutes=value;};
  const measureDistance=(value:number|null,measurements:ActivityFact['measurements'])=>{if(value!=null)measurements.distanceKm=value;};
  for(const row of active('training_sessions')){
    const rehab=row.session_type==='rehab',duration=number(row.duration_min),measurements:ActivityFact['measurements']=rehab?{rehabCount:1,activityCount:1}:{trainingCount:1,activityCount:1};
    if(duration!=null){measurements[rehab?'rehabDurationMinutes':'trainingDurationMinutes']=duration;measurements.durationMinutes=duration;}
    fact('training_sessions',row,{module:rehab?'recovery':'training',title:text(row.workout_type)||(rehab?'Rehab session':'Workout'),detail:duration==null?'Saved session':`${duration} min · saved session`,categoryKey:rehab?'mobility':'gym',quantity:1,unit:'sessions',measurements,corrected:Boolean((row.source_payload as ProjectionRow|null)?.corrected_at)},historicalWorkoutInstant(text(row.performed_on),row.source_payload),row.performed_on);
  }
  for(const row of active('weekly_activity_entries')){
    const key=text(row.category_key),amount=number(row.amount);if(amount==null||amount<=0)continue;
    const instant=text(row.occurred_at);if(!instant||Number.isNaN(Date.parse(instant)))continue;
    const date=fovynDateKey(window.timeZone,new Date(instant)),category=categoryAt(key,date),reading=key==='reading',duration=reading||category?.kind==='time';
    const overlap=key==='gym'&&gymDays.has(date)||key==='mobility'&&rehabDays.has(date),measurements:ActivityFact['measurements']={};
    if(!overlap){if(duration){measurements.durationMinutes=amount;if(reading)measurements.readingMinutes=amount;}else if(category?.kind==='count'){measurements.activityCount=amount;if(key==='gym')measurements.trainingCount=amount;if(key==='mobility')measurements.rehabCount=amount;}}
    fact('weekly_activity_entries',row,{module:reading?'reading':'weekly',title:category?.name??key,detail:`${amount}${duration?' min':category?.unit?` ${category.unit}`:''}${overlap?' · possible overlap with saved workout':''}`,categoryKey:key,quantity:amount,unit:duration?'min':category?.unit??null,measurements,possibleDuplicate:overlap},instant);
  }
  // The existing canonical tracking identity deduplicates historical derived
  // representations; prefer the original row when it is present in the window.
  const canonical = new Map<string,ProjectionRow>();
  for(const row of active('tracking_records').filter(r=>!r.occurrence_status||r.occurrence_status==='complete')){
    const id=text(row.id),key=text(row.canonical_record_id)||id;if(!id)continue;
    const prior=canonical.get(key);if(!prior||id===key||text(prior.id)!==key&&text(row.id)<text(prior.id))canonical.set(key,row);
  }
  for(const [id,row] of canonical){
    const tracker=trackers.get(text(row.tracker_id)),name=text(tracker?.name)||'Recorded item',module=text(tracker?.module)||'metrics',key=categoryKeyForName(name)??(tracker?`tracker:${text(tracker.id)}`:null);
    const unit=text(row.unit_key)||text(tracker?.unit_key)||text(row.custom_unit)||text(tracker?.custom_unit),amount=number(row.value),minutes=minutesFromAmount(amount,unit),distance=distanceKm(amount,unit),measurements:ActivityFact['measurements']={};
    if(minutes!=null&&(tracker?.measurement_type==='duration'||categoryKeyForName(name)!=null)){measureDuration(minutes,measurements);if(key==='reading')measurements.readingMinutes=minutes;}
    if(tracker?.measurement_type==='distance')measureDistance(distance,measurements);
    if(tracker?.measurement_type==='count'&&amount!=null)measurements.activityCount=amount;
    fact('tracking_records',row,{identity:sourceIdentity('tracking_records',id),sourceDefinitionId:text(row.tracker_id)||undefined,module,title:name,detail:`${amount??''}${unit?` ${unit}`:''}`,categoryKey:key,quantity:minutes!=null?minutes:amount,unit:minutes!=null?'min':unit||null,measurements},row.occurred_at);
  }
  for(const row of active('hobby_entries')){
    const hobby=hobbies.get(text(row.hobby_id)),name=text(hobby?.name)||'Hobby',key=categoryKeyForName(name)??`hobby:${text(row.hobby_id)}`,amount=number(row.amount),unit=text(row.unit)||text(hobby?.unit),minutes=minutesFromAmount(amount,unit),distance=distanceKm(amount,unit),measurements:ActivityFact['measurements']={activityCount:hobby?.measure_type==='count'&&amount!=null?amount:1};
    if(hobby?.measure_type==='duration'){measureDuration(minutes,measurements);if(key==='reading'&&minutes!=null)measurements.readingMinutes=minutes;}
    if(hobby?.measure_type==='distance')measureDistance(distance,measurements);
    fact('hobby_entries',row,{sourceDefinitionId:text(row.hobby_id)||undefined,module:'hobbies',title:name,detail:amount==null?'Completed':`${amount} ${unit}`,categoryKey:key,quantity:minutes!=null&&hobby?.measure_type==='duration'?minutes:amount,unit:minutes!=null&&hobby?.measure_type==='duration'?'min':unit||null,measurements},row.occurred_at);
  }
  const cardio=active('cardio_entries');
  for(const row of cardio){
    const title=text(row.activity)||'Activity',social=row.is_social===true,key=social?'social':categoryKeyForName(title)??(row.tracker_id?`tracker:${text(row.tracker_id)}`:null),duration=number(row.duration_min),distance=number(row.distance_km),measurements:ActivityFact['measurements']={activityCount:1};measureDuration(duration,measurements);measureDistance(distance,measurements);
    fact('cardio_entries',row,{sourceDefinitionId:text(row.tracker_id)||undefined,module:social?'social':'activity',title,detail:`${duration??''} min${distance!=null?` · ${distance} km`:''}`,categoryKey:key,quantity:social?1:duration,unit:social?'occasions':'min',measurements},row.occurred_at,row.occurred_at?undefined:row.performed_on);
  }
  for(const row of active('nutrition_entries')){
    const measurements:ActivityFact['measurements']={consumedEntries:1};
    for(const [column,measure] of [['calories','consumedCalories'],['protein_g','proteinGrams'],['carbs_g','carbohydrateGrams'],['fat_g','fatGrams'],['fibre_g','fibreGrams']] as const){const n=number(row[column]);if(n!=null)measurements[measure]=n;}
    fact('nutrition_entries',row,{module:'nutrition',title:text(row.name)||'Nutrition',detail:`${text(row.meal_type)||'Consumed'} · ${measurements.consumedCalories??0} kcal`,categoryKey:'nutrition',quantity:measurements.consumedCalories??null,unit:'kcal',measurements},row.occurred_at);
  }
  function intervalMinutes(start:unknown,end:unknown){const ms=Date.parse(text(end))-Date.parse(text(start));return Number.isFinite(ms)&&ms>=0?ms/60_000:null;}
  function overlaps(a:unknown,b:unknown,c:unknown,d:unknown){return Date.parse(text(a))<Date.parse(text(d))&&Date.parse(text(c))<Date.parse(text(b));}
  const manualSleep=active('sleep_entries');
  for(const row of manualSleep){
    const duration=intervalMinutes(row.bedtime,row.wake_time);
    fact('sleep_entries',row,{module:'sleep',title:'Sleep',detail:duration==null?'Manual sleep':`${Math.round(duration)} min · manual sleep`,categoryKey:'sleep',quantity:duration,unit:'min',measurements:duration==null?{}:{sleepMinutes:duration},startAt:text(row.bedtime),endAt:text(row.wake_time)},row.wake_time);
  }
  for(const row of active('health_exercise_sessions')){
    const label=text(row.exercise_label),title=text(row.title)||label||'Imported exercise',key=categoryKeyForName(title)??categoryKeyForName(label),duration=number(row.active_duration_minutes)??number(row.duration_minutes),distance=number(row.distance_km);
    const manualOverlap=cardio.some(c=>{const category=categoryKeyForName(text(c.activity));const start=Date.parse(text(c.occurred_at)),mins=number(c.duration_min);return key&&category===key&&Number.isFinite(start)&&mins!=null&&overlaps(row.started_at,row.ended_at,c.occurred_at,new Date(start+mins*60_000).toISOString());});
    const duplicate=healthOverlap.get(text(row.id))==='possible_duplicate'||manualOverlap,measurements:ActivityFact['measurements']={};
    if(!duplicate){measurements.activityCount=1;measureDuration(duration,measurements);measureDistance(distance,measurements);}
    fact('health_exercise_sessions',row,{module:'health',title,detail:`${duration??''} min · Health Connect${duplicate?' · possible overlap with logged activity':''}`,categoryKey:key,quantity:duration,unit:'min',measurements,possibleDuplicate:duplicate,externalSourceId:text(row.source_record_id),externalOrigin:text(row.data_origin),startAt:text(row.started_at),endAt:text(row.ended_at),corrected:row.active_duration_source==='manual'||row.distance_source==='manual'},row.started_at);
  }
  for(const row of active('health_sleep_sessions')){
    const duration=number(row.duration_minutes),duplicate=manualSleep.some(s=>overlaps(row.started_at,row.ended_at,s.bedtime,s.wake_time));
    fact('health_sleep_sessions',row,{module:'health',title:'Sleep',detail:`${duration??''} min · Health Connect${duplicate?' · possible overlap with manual sleep':''}`,categoryKey:'sleep',quantity:duration,unit:'min',measurements:duplicate||duration==null?{}:{sleepMinutes:duration},possibleDuplicate:duplicate,startAt:text(row.started_at),endAt:text(row.ended_at),externalSourceId:text(row.source_record_id),externalOrigin:text(row.data_origin)},row.ended_at,row.sleep_date);
  }
  for(const row of active('health_daily_summaries')){
    const steps=number(row.actual_steps),equivalent=number(row.cycling_equivalent_steps),measurements:ActivityFact['measurements']={};if(steps!=null)measurements.measuredSteps=steps;if(equivalent!=null)measurements.cyclingEquivalentSteps=equivalent;
    fact('health_daily_summaries',row,{module:'health',title:'Daily health summary',detail:`${steps??'Unknown'} measured steps · ${equivalent??'unknown'} cycling-equivalent steps`,categoryKey:'steps',quantity:steps,unit:'steps',measurements},undefined,row.local_date);
  }
  for(const row of active('reading_books').filter(row=>row.status==='completed'&&row.completion_date&&(row.record_kind==null||row.record_kind==='book'))){
    fact('reading_books',row,{module:'reading',title:text(row.title)||'Book',detail:'Book completed',categoryKey:'book_completion',quantity:1,unit:'books',measurements:{booksCompleted:1}},undefined,row.completion_date);
  }
  for(const row of active('money_transactions')){
    const transfer=row.transaction_type==='transfer'&&row.destination_amount!=null,amount=number(transfer?row.destination_amount:row.amount),currency=text(transfer?row.destination_currency:row.currency);
    fact('money_transactions',row,{module:'money',title:text(row.title)||'Transaction',detail:`${amount??''} ${currency}`,categoryKey:null,quantity:amount,unit:currency||null,currency,transactionType:text(row.transaction_type),measurements:amount!=null&&currency?{moneyAmount:amount}:{}},row.occurred_at);
  }
  return flagPotentialDuplicateActivities([...new Map(projected.map(row=>[row.identity,row])).values()]).sort((a,b)=>b.occurredAt.localeCompare(a.occurredAt)||a.identity.localeCompare(b.identity));
}
