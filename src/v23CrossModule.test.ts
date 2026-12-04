import { describe, expect, it, vi } from 'vitest';
import { weeklyDefaults, chooseWeeklyDestination, weeklyAmountForUnit } from './weeklyDomain';
import { notifyActivityChange, subscribeActivityChanges } from './activityInvalidation';
import { readingTimestamp, readingWeekRange } from './readingSessionsRepository';
import { activityWindow, projectActivities, type ActivityProjectionRows, type ActivityFact, type ActivityMeasure } from './activityProjection';
import { goalSourceProgressRecords, type GoalSourceMetric } from './goalSourceProgress';
import { goalProgress, type GoalRule } from './goalsDomain';

describe('V2.3 capture and refresh contract', () => {
  it('routes one piano quick entry to a single known authoritative source with unit conversion', () => {
    const piano=weeklyDefaults.find(category=>category.key==='piano')!;
    const existing={source:'hobby_entries' as const,id:'existing-piano',name:'Piano',unit:'hours'};
    expect(chooseWeeklyDestination(piano,[existing])).toEqual(existing);
    expect(weeklyAmountForUnit(45,piano.kind,existing.unit)).toBe(.75);
    expect(weeklyAmountForUnit(45,piano.kind,'repetitions')).toBeNull();
    expect(chooseWeeklyDestination(piano,[])).toBeNull();
    expect(()=>chooseWeeklyDestination(piano,[existing,{...existing,id:'second-piano',source:'tracking_records'}])).toThrow(/more than one/i);
  });
  it('does not route Reading or gym through an incidental same-named metric',()=>{
    for (const key of ['reading','gym','mobility']) {
      const category=weeklyDefaults.find(c=>c.key===key)!;
      expect(chooseWeeklyDestination(category,[{source:'tracking_records',id:'tracker',name:category.key,unit:category.kind==='time'?'minutes':'count'}])).toBeNull();
    }
  });
  it('interprets backdated occurrence time in the configured timezone rather than the device',()=>{
    expect(readingTimestamp('2026-11-30T00:00','Asia/Makassar')).toBe('2026-11-29T16:00:00.000Z');
    expect(readingTimestamp('2026-11-30T00:00','Europe/London')).toBe('2026-11-30T00:00:00.000Z');
    expect(readingWeekRange('Asia/Makassar',new Date('2026-11-29T16:00:00.000Z')))
      .toEqual({start:'2026-11-29T16:00:00.000Z',end:'2026-12-06T16:00:00.000Z'});
    expect(readingWeekRange('Europe/London',new Date('2026-11-29T16:00:00.000Z')))
      .toEqual({start:'2026-11-23T00:00:00.000Z',end:'2026-11-30T00:00:00.000Z'});
  });
  it('refreshes relevant derived views on authoritative mutations, with a payload-free invalidation event',()=>{
    vi.stubGlobal('window',new EventTarget());
    try {
      const all=vi.fn(), reading=vi.fn();
      const unsubscribeAll=subscribeActivityChanges(all), unsubscribeReading=subscribeActivityChanges(reading,['reading']);
      notifyActivityChange('reading'); notifyActivityChange('nutrition');
      expect(all.mock.calls).toEqual([['reading'],['nutrition']]);
      expect(reading.mock.calls).toEqual([['reading']]);
      unsubscribeReading();unsubscribeAll();
      notifyActivityChange('reading');
      expect(all).toHaveBeenCalledTimes(2);
      expect(reading).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('V2.3 cross-domain project and goal identity',()=>{
  const window=activityWindow('2026-11-30','2026-12-07','Asia/Makassar');
  const measure=(rows:ActivityFact[],key:ActivityMeasure)=>rows.reduce((sum,fact)=>sum+(fact.measurements[key]??0),0);
  const actual=(rows:ActivityFact[],metric:GoalSourceMetric,measurement:GoalRule['measurement_type'],unit:string,currency:string|null=null,category:string|null=null)=>{
    const rule:GoalRule={id:'fixture-rule',measurement_type:measurement,unit_key:unit,custom_unit:null,target_operator:'minimum',target_min:4,target_max:null,period:'week',aggregation:'sum',effective_from:'2026-11-01',effective_to:null};
    const records=goalSourceProgressRecords({progress_metric:metric,progress_category_key:category,progress_currency:currency},rule,rows);
    return goalProgress(rule,records,new Date('2026-12-04T09:00:00Z'),1,'2026-11-01',null,window.timeZone).actual;
  };
  it('counts saved training once; flags Health Connect ambiguity and preserves distinct cycling and manual corrections',()=>{
    const rows:ActivityProjectionRows={
      training_sessions:[{id:'workout1',performed_on:'2026-12-01',session_type:'normal',duration_min:50,workout_type:'Push'}, {id:'rehab1',performed_on:'2026-12-02',session_type:'rehab',duration_min:20}],
      weekly_activity_entries:[{id:'legacy-gym',category_key:'gym',amount:1,occurred_at:'2026-12-01T00:00:00Z'}],
      health_exercise_sessions:[
        {id:'import1',source_record_id:'hc-strength',exercise_label:'Strength training',exercise_type:70,local_date:'2026-12-01',started_at:'2026-12-01T00:00:00Z',ended_at:'2026-12-01T00:50:00Z',duration_minutes:50,possible_training_overlap:true},
        {id:'import2',source_record_id:'hc-cycling',data_origin:'fixture.health',exercise_label:'Stationary cycling',local_date:'2026-12-01',started_at:'2026-12-01T01:00:00Z',ended_at:'2026-12-01T01:30:00Z',duration_minutes:30,active_duration_minutes:13.08,active_duration_source:'manual',distance_km:5.67,distance_source:'manual'},
      ],
      health_daily_summaries:[{id:'summary1',local_date:'2026-12-01',actual_steps:1234,cycling_equivalent_steps:4725}],
    };
    const snapshot=JSON.stringify(rows),facts=projectActivities(rows,window);
    expect(JSON.stringify(rows)).toBe(snapshot);
    expect(actual(facts,'trainingCount','count','count')).toBe(1);
    expect(actual(facts,'trainingDurationMinutes','duration','min')).toBe(50);
    expect(actual(facts,'rehabCount','count','count')).toBe(1);
    expect(facts.find(f=>f.sourceId==='import1')).toMatchObject({possibleDuplicate:true,measurements:{}});
    expect(facts.find(f=>f.sourceId==='legacy-gym')).toMatchObject({possibleDuplicate:true,measurements:{}});
    expect(facts.find(f=>f.sourceId==='import2')).toMatchObject({possibleDuplicate:false,corrected:true,externalSourceId:'hc-cycling',externalOrigin:'fixture.health',measurements:{distanceKm:5.67,durationMinutes:13.08}});
    expect(measure(facts,'measuredSteps')).toBe(1234);
    expect(measure(facts,'cyclingEquivalentSteps')).toBe(4725);
    expect(actual(facts,'distanceKm','distance','km',null,'cycling')).toBe(5.67);
    // Moving the source workout (not a copied counter) changes the original week.
    const corrected=projectActivities({...rows,training_sessions:[{...rows.training_sessions![0],performed_on:'2026-11-29'},rows.training_sessions![1]]},window);
    expect(actual(corrected,'trainingDurationMinutes','duration','min')).toBe(0);
    expect(corrected.find(f=>f.sourceId==='workout1')).toBeUndefined();
  });
  it('keeps imported sleep and manual sleep distinct with explicit overlap, using only one duration for numerical progress',()=>{
    const imported={id:'sleep-hc',source_record_id:'sleep-id',data_origin:'fixture.health',started_at:'2026-11-30T14:00:00Z',ended_at:'2026-11-30T22:00:00Z',duration_minutes:480,sleep_date:'2026-12-01'};
    const manual={id:'sleep-manual',bedtime:'2026-11-30T14:00:00Z',wake_time:'2026-11-30T21:30:00Z'};
    const facts=projectActivities({sleep_entries:[manual],health_sleep_sessions:[imported]},window);
    expect(facts).toHaveLength(2);
    expect(facts.find(f=>f.source==='health_sleep_sessions')).toMatchObject({possibleDuplicate:true,externalSourceId:'sleep-id'});
    expect(actual(facts,'sleepMinutes','duration','hours')).toBe(7.5);
    const importedOnly=projectActivities({health_sleep_sessions:[imported]},window);
    expect(actual(importedOnly,'sleepMinutes','duration','hours')).toBe(8);
  });
  it('does not combine currencies or transaction types, while edit and deletion recalculate the same financial facts',()=>{
    const date='2026-12-02T04:00:00Z';
    const rows:ActivityProjectionRows={money_transactions:[
      {id:'income-idr',title:'Income',transaction_type:'income',amount:200000,currency:'IDR',occurred_at:date},
      {id:'income-gbp',title:'Income',transaction_type:'income',amount:100,currency:'GBP',occurred_at:date},
      {id:'expense-gbp',title:'Expense',transaction_type:'expense',amount:70,currency:'GBP',occurred_at:date},
      {id:'transfer-gbp',title:'Transfer',transaction_type:'transfer',amount:200000,currency:'IDR',destination_amount:10,destination_currency:'GBP',occurred_at:date},
    ]};
    const facts=projectActivities(rows,window);
    expect(actual(facts,'moneyIncome','money','GBP','GBP')).toBe(100);
    expect(actual(facts,'moneyIncome','money','IDR','IDR')).toBe(200000);
    expect(actual(facts,'moneyExpense','money','GBP','GBP')).toBe(70);
    expect(actual(facts,'moneyTransferIn','money','GBP','GBP')).toBe(10);
    const changed=projectActivities({money_transactions:rows.money_transactions!.map(r=>r.id==='income-gbp'?{...r,amount:120}:r.id==='expense-gbp'?{...r,deleted_at:date}:r)},window);
    expect(actual(changed,'moneyIncome','money','GBP','GBP')).toBe(120);
    expect(actual(changed,'moneyExpense','money','GBP','GBP')).toBe(0);
    expect(changed.find(f=>f.sourceId==='income-gbp')?.identity).toBe(facts.find(f=>f.sourceId==='income-gbp')?.identity);
  });
});
