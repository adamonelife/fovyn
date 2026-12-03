import {describe,expect,it} from 'vitest';
import {mapStrengthSets} from './strengthRepository';

describe('strength history mapping',()=>{
 const session={id:'s',performed_on:'2026-09-01',gym_id:'g',created_at:'2026-09-03T12:00:00Z'};
 const exercise={id:'e',name:'Incline Dumbbell Press',measurement_type:'Reps',weight_convention:'per_hand',resistance_type:'dumbbell',movement_family_id:'f',variation_label:'Dumbbell'};
 const entry={id:'se',session_id:'s',exercise_id:'e',exercise_name_snapshot:'Historical name'};
 const set={id:'set',session_exercise_id:'se',set_number:1,load_kg:24,target_value:8,completed:true};
 it('preserves exercise identity, actual date, gym and logged weight without doubling',()=>{
  const [row]=mapStrengthSets([session],[exercise],[entry],[set],[{id:'f',name:'Incline Chest Press'}],[{id:'g',name:'New Gym'}]);
  expect(row).toMatchObject({exerciseId:'e',date:'2026-09-01',weightKg:24,reps:8,completed:true,weightConvention:'per_hand',familyName:'Incline Chest Press',gymName:'New Gym'});
 });
 it('retains incomplete status and historical snapshot when profile is missing',()=>{
  const [row]=mapStrengthSets([session],[],[entry],[{...set,completed:false,load_kg:null}],[],[]);
  expect(row).toMatchObject({exerciseId:'e',exerciseName:'Historical name',completed:false,weightKg:null,weightConvention:null});
 });
 it('does not infer bodyweight or assisted strength from missing convention',()=>{
  const [row]=mapStrengthSets([session],[{...exercise,weight_convention:null,resistance_type:'assisted_bodyweight'}],[entry],[set],[],[]);
  expect(row.weightConvention).toBe('bodyweight_assistance');
 });
 it('excludes orphaned sets rather than guessing a session identity',()=>expect(mapStrengthSets([],[],[entry],[set],[],[])).toEqual([]));
 it('preserves left and right recorded loads separately without doubling',()=>{
  const rows=mapStrengthSets([session],[{...exercise,weight_convention:'per_side'}],[entry],[],[],[],[{id:'left',session_exercise_id:'se',set_number:1,load_kg:12,reps:8,side:'left'},{id:'right',session_exercise_id:'se',set_number:1,load_kg:14,reps:8,side:'right'}]);
  expect(rows.map(row=>[row.side,row.weightKg,row.reps])).toEqual([['left',12,8],['right',14,8]]);
 });
});
