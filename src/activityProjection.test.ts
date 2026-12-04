import {describe,expect,it} from 'vitest';
import {activityWindow,categoryKeyForName,minutesFromAmount,projectActivities,sourceIdentity} from './activityProjection';

const bali=activityWindow('2026-12-07','2026-12-14','Asia/Makassar');
describe('authoritative activity projection',()=>{
  it('handles Monday-local boundaries and date-only facts without using database creation dates',()=>{
    expect(bali.startAt).toBe('2026-12-06T16:00:00.000Z');
    const rows=projectActivities({weekly_activity_entries:[
      {id:'before',category_key:'reading',amount:5,occurred_at:'2026-12-06T15:59:59Z'},
      {id:'start',category_key:'reading',amount:30,occurred_at:'2026-12-06T16:00:00Z'},
      {id:'end',category_key:'reading',amount:60,occurred_at:'2026-12-13T16:00:00Z'}],training_sessions:[{id:'train',performed_on:'2026-12-08',created_at:'2026-12-17T00:00:00Z',duration_min:45}]},bali);
    expect(rows.map(row=>row.sourceId)).toEqual(['train','start']);
    expect(rows[0]).toMatchObject({dateKey:'2026-12-08',timeKnown:false,measurements:{trainingCount:1,trainingDurationMinutes:45}});
    expect(rows[1]).toMatchObject({identity:sourceIdentity('weekly_activity_entries','start'),dateKey:'2026-12-07',measurements:{readingMinutes:30}});
  });
  it('converts only supported units and keeps stable custom categories',()=>{
    expect(minutesFromAmount(2,'hours')).toBe(120);expect(minutesFromAmount(30,'seconds')).toBe(.5);expect(minutesFromAmount(1,'days')).toBeNull();
    expect(categoryKeyForName('constructor')).toBeNull();
    const rows=projectActivities({hobbies:[{id:'h',name:'My hobby',measure_type:'duration',unit:'hr'}],hobby_entries:[{id:'e',hobby_id:'h',amount:'1.5',occurred_at:'2026-12-08T12:00:00Z'}],weekly_goal_versions:[{effective_week:'2026-12-07',categories:[{key:'custom',name:'Custom',kind:'time',unit:'hours',target:2,maximum:7}]}],weekly_activity_entries:[{id:'w',category_key:'custom',amount:45,occurred_at:'2026-12-08T05:00:00Z'}]},bali);
    expect(rows.find(r=>r.sourceId==='e')).toMatchObject({categoryKey:'hobby:h',unit:'min',quantity:90,measurements:{durationMinutes:90}});
    expect(rows.find(r=>r.sourceId==='w')).toMatchObject({categoryKey:'custom',measurements:{durationMinutes:45}});
  });
  it('retains overlapping sources for review but avoids additive duplicate measures',()=>{
    const training={id:'t',performed_on:'2026-12-08',duration_min:60};
    const health={id:'h',source_record_id:'health-source',exercise_type:70,local_date:'2026-12-08',started_at:'2026-12-08T00:00:00Z',ended_at:'2026-12-08T01:00:00Z',duration_minutes:60,active_duration_minutes:48,active_duration_source:'manual',distance_source:'manual',distance_km:3};
    const manual={id:'w',category_key:'gym',amount:1,occurred_at:'2026-12-08T00:00:00Z'};
    const rows=projectActivities({training_sessions:[training],health_exercise_sessions:[health],weekly_activity_entries:[manual]},bali);
    expect(rows).toHaveLength(3);expect(rows.find(r=>r.sourceId==='t')?.measurements.trainingCount).toBe(1);
    expect(rows.find(r=>r.sourceId==='w')).toMatchObject({possibleDuplicate:true,measurements:{}});
    expect(rows.find(r=>r.sourceId==='h')).toMatchObject({possibleDuplicate:true,measurements:{},corrected:true,quantity:48,externalSourceId:'health-source'});
    const moved=projectActivities({training_sessions:[{...training,performed_on:'2026-12-09'}],health_exercise_sessions:[{...health,possible_training_overlap:true}],weekly_activity_entries:[manual]},bali);
    expect(moved.find(r=>r.sourceId==='h')).toMatchObject({possibleDuplicate:false,measurements:{durationMinutes:48,distanceKm:3}});
    expect(moved.find(r=>r.sourceId==='w')?.measurements.trainingCount).toBe(1);
  });
  it('uses existing canonical tracker identity, not labels or insertion timestamps',()=>{
    const a={id:'root',canonical_record_id:'root',tracker_id:'read',value:30,unit_key:'min',occurred_at:'2026-12-08T00:00:00Z'},b={...a,id:'copy'},c={...a,id:'legitimate',canonical_record_id:'legitimate'};
    const rows=projectActivities({trackers:[{id:'read',name:'Reading',measurement_type:'duration'}],tracking_records:[b,c,a,{...a,id:'failed',canonical_record_id:'failed',occurrence_status:'failed'}]},bali);
    expect(rows).toHaveLength(2);expect(rows.reduce((sum,r)=>sum+(r.measurements.readingMinutes??0),0)).toBe(60);expect(rows.map(r=>r.sourceId)).toContain('root');
  });
  it('excludes deleted, planned and non-book references; uses consumed entries and finance currency',()=>{
    const date='2026-12-09T01:00:00Z';const rows=projectActivities({nutrition_entries:[{id:'food',occurred_at:date,calories:500,protein_g:30,carbs_g:40,fat_g:10},{id:'undo',occurred_at:date,calories:100,deleted_at:date}],reading_books:[{id:'b',status:'completed',completion_date:'2026-12-09',record_kind:'book'},{id:'s',status:'completed',completion_date:'2026-12-09',record_kind:'series_reference'},{id:'r',status:'reading',completion_date:'2026-12-09'}],money_transactions:[{id:'transfer',transaction_type:'transfer',amount:100,currency:'USD',destination_amount:1500000,destination_currency:'IDR',occurred_at:date}]},bali);
    expect(rows.map(r=>r.sourceId).sort()).toEqual(['b','food','transfer']);
    expect(rows.find(r=>r.sourceId==='food')?.measurements).toMatchObject({consumedCalories:500,proteinGrams:30,consumedEntries:1});
    expect(rows.find(r=>r.sourceId==='transfer')).toMatchObject({currency:'IDR',transactionType:'transfer',measurements:{moneyAmount:1500000}});
  });
  it('keeps imported sleep provenance and treats overlapping manual sleep as the primary measure',()=>{
    const bed='2026-12-08T15:00:00Z',wake='2026-12-08T23:00:00Z';const rows=projectActivities({sleep_entries:[{id:'manual',bedtime:bed,wake_time:wake}],health_sleep_sessions:[{id:'health',source_record_id:'sleep-source',started_at:bed,ended_at:wake,sleep_date:'2026-12-09',duration_minutes:470}],health_daily_summaries:[{id:'daily',local_date:'2026-12-09',actual_steps:5500,cycling_equivalent_steps:2500}]},bali);
    expect(rows.find(r=>r.sourceId==='health')).toMatchObject({possibleDuplicate:true,externalSourceId:'sleep-source',measurements:{}});expect(rows.reduce((sum,r)=>sum+(r.measurements.sleepMinutes??0),0)).toBe(480);
    expect(rows.find(r=>r.sourceId==='daily')?.measurements).toEqual({measuredSteps:5500,cyclingEquivalentSteps:2500});
  });
  it('flags exact cross-source legacy overlaps without deleting or guessing which occurred',()=>{
    const time='2026-12-08T10:00:00Z';const rows=projectActivities({weekly_activity_entries:[{id:'w',category_key:'piano',amount:45,occurred_at:time},{id:'other',category_key:'piano',amount:45,occurred_at:'2026-12-08T12:00:00Z'}],hobbies:[{id:'p',name:'Piano practice',measure_type:'duration',unit:'min'}],hobby_entries:[{id:'h',hobby_id:'p',amount:45,occurred_at:time}]},bali);
    expect(rows.filter(r=>r.possibleDuplicate).map(r=>r.sourceId).sort()).toEqual(['h','w']);
    expect(rows.reduce((sum,r)=>sum+(r.measurements.durationMinutes??0),0)).toBe(135);
  });
});
