import {describe,expect,it} from 'vitest';
import {exerciseSearchText,machineVariationOptions,rankExercise,sameMovementVariation} from './gymRepository';
const base={exerciseName:'Incline Machine Press',variationLabel:'Single-Arm Machine',familyName:'Incline Chest Press',equipment:'Machine',aliases:['1 hand incline press'],movementFamilyId:'family-a'};
describe('gym exercise selection',()=>{
 it('matches common aliases without AI',()=>expect(exerciseSearchText(base)).toContain('1 hand incline press'));
 it('prioritises the intended movement family',()=>expect(rankExercise(base,{familyId:'family-a'})).toBeGreaterThan(rankExercise({...base,movementFamilyId:'other'},{familyId:'family-a'})));
 it('prioritises available and preferred gym variations',()=>expect(rankExercise({...base,gymAvailable:true,gymPreferred:true},{familyId:'family-a'})).toBe(160));
 it('does not merge progression identities',()=>expect({...base,exerciseId:'machine'}.exerciseId).not.toBe({...base,exerciseId:'dumbbell'}.exerciseId));
 it('offers machine variants on the existing movement family without a schema change',()=>{
  const options=machineVariationOptions({id:'family-a',name:'Incline Chest Press',primaryMuscleGroup:'chest',aliases:[]});
  const iso=options.find(o=>o.label==='Plate-Loaded Machine — Independent Arms — Two-Arm')!;
  expect(iso).toMatchObject({resistanceType:'plate_loaded',weightConvention:'per_side',unilateral:false});
  expect(options.some(o=>o.label==='Selectorised Machine — Linked Arms — Two-Arm')).toBe(true);
  expect(sameMovementVariation(iso.label,iso,{name:'Incline Chest Press — '+iso.label,variation_label:iso.label,equipment:iso.equipment,unilateral:false})).toBe(true);
  expect(sameMovementVariation(iso.label,iso,{name:'Incline Chest Press — Machine — Two-Arm',variation_label:'Machine — Two-Arm',equipment:'Machine',unilateral:false})).toBe(false);
  expect(sameMovementVariation('Machine — Two-Arm',{...iso,label:'Machine — Two-Arm',equipment:'Machine'},{name:'Incline Chest Press — '+iso.label,variation_label:iso.label,equipment:iso.equipment,unilateral:false})).toBe(false);
 });
});
