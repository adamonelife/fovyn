import {describe,it,expect,vi,afterEach} from 'vitest';
import {curatedMachineReferences,decodeKinetic,decodeLocal,normalizeExerciseReference,referenceExerciseKey,referenceFamilyHint,referenceResistance,referenceWeightConvention,rankReference,sameReferenceVariation,searchExerciseReference,matchesPersonalExerciseSearch} from './exerciseReference';
import localIndex from '../public/reference/exercises-v2.json';
const machine={id:'kinetic-fixture-1',name:'One-Arm Machine Incline Chest Press',category:'strength',muscleGroups:[{slug:'chest',type:'primary'}],equipment:[{name:'Machine'}],instructions:['Fixture technique note']};
describe('V2 exercise provider',()=>{
 afterEach(()=>vi.unstubAllGlobals());
 it('normalizes shorthand and retains an equipment-neutral family',()=>{
  expect(normalizeExerciseReference('1h Inc pr')).toBe('single arm incline press');
  const ref=decodeKinetic({data:[machine]})[0];
  expect(ref.familyHint).toBe('Incline Chest Press');expect(ref.variation).toBe('Machine — Single-Arm');expect(ref.unilateral).toBe(true);
 });
 it('does not confuse flat and incline or rear-delt movements',()=>{
  expect(referenceFamilyHint('Barbell Bench Press')).toBe('Flat Chest Press');
  expect(referenceFamilyHint('Incline Dumbbell Press')).toBe('Incline Chest Press');
  expect(referenceFamilyHint('Reverse Dumbbell Flyes')).toBe(null);
 });
 it('recognizes the same variation without merging bilateral and unilateral progression',()=>{
  const ref=decodeKinetic({data:[machine]})[0];
  expect(sameReferenceVariation(ref,{name:'Incline Chest Press — Machine — Single-Arm',variation_label:'Machine — Single-Arm',equipment:'Machine',unilateral:true})).toBe(true);
  expect(sameReferenceVariation(ref,{name:'Incline Chest Press — Machine — Two-Arm',variation_label:'Machine — Two-Arm',equipment:'Machine',unilateral:false})).toBe(false);
 });
 it('retains grip-specific variations and maps valid tracking enums',()=>{
  const ref=decodeLocal([{id:'fixture',name:'Barbell Incline Bench Press - Medium Grip',equipment:'barbell',muscles:['chest'],category:'strength'}])[0];
  expect(ref.variation).toContain('Medium Grip');expect(referenceResistance('Dumbbell')).toBe('dumbbell');expect(referenceWeightConvention('Machine',false)).toBe('total_weight');
 });
 it('ranks the precise alias match',()=>{
  const refs=decodeKinetic({data:[{...machine,id:'bilateral',name:'Incline Machine Chest Press'},machine]});
  expect(rankReference(refs,'1h incline machine')[0].id).toBe(machine.id);
 });
 it('validates malformed provider response and ignores malformed records',()=>{
  expect(()=>decodeKinetic({results:[]})).toThrow();
  expect(decodeKinetic({data:[{},null,machine]})).toHaveLength(1);
 });
 it('finds an external exercise from the production catalogue using the shared search path',async()=>{
  expect(localIndex).toHaveLength(876);
  vi.resetModules();
  const fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>localIndex});vi.stubGlobal('fetch',fetcher);
  const {searchExerciseReferenceLocal}=await import('./exerciseReference');
  const rows=await searchExerciseReferenceLocal('dumbbell lateral raise');
  expect(rows.length).toBeGreaterThan(0);expect(rows[0].source).toBe('free-exercise-db');
  expect(rows[0].familyHint).toBe('Lateral Raise');
  expect(fetcher).toHaveBeenCalledWith('/reference/exercises-v2.json',{credentials:'same-origin'});
  expect(matchesPersonalExerciseSearch('DB raise',['Shoulder Raise','Dumbbell'])).toBe(true);
 });
 it('returns compact local reference on API outage',async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce({ok:false,status:503}).mockResolvedValueOnce({ok:true,json:async()=>[{id:'fallback',name:'Dumbbell Lateral Raise',equipment:'dumbbell',muscles:['shoulders'],category:'strength'}]});
  vi.stubGlobal('fetch',fetcher);
  const response=await searchExerciseReference('dumbbell lateral raise');
  expect(response.offline).toBe(true);expect(response.items[0].source).toBe('free-exercise-db');
 });
 it('caches successful online lookup for repeat queries',async()=>{
  const fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>({data:[machine]})});vi.stubGlobal('fetch',fetcher);
  const result=await searchExerciseReference('single arm incline press');await searchExerciseReference('single arm incline press');
  expect(result.offline).toBe(false);expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it.each(['iso-lateral incline press','isolated plate press','plate-loaded incline chest press','Hammer Strength incline press'])('finds a suitable explicitly classified Fovyn option for %s',query=>{
  const choices=rankReference(curatedMachineReferences,query);
  expect(choices.some(x=>x.familyHint==='Incline Chest Press'&&x.machineAttributes?.loading==='plate_loaded'&&x.machineAttributes.arms==='independent'&&!x.unilateral)).toBe(true);
 });
 it('does not treat independent arms as unilateral, or infer loading from brand alone',()=>{
  const refs=decodeKinetic({data:[{...machine,id:'iso',name:'Iso-lateral Plate-Loaded Incline Chest Press'},{...machine,id:'stack',name:'Selectorized Incline Chest Press — Linked Arms'},{...machine,id:'brand',name:'Hammer Strength Incline Chest Press'}]});
  expect(refs[0]).toMatchObject({variation:'Plate-Loaded Machine — Independent Arms — Two-Arm',unilateral:false,machineAttributes:{loading:'plate_loaded',arms:'independent'}});
  expect(refs[1]).toMatchObject({variation:'Selectorised Machine — Linked Arms — Two-Arm',unilateral:false,machineAttributes:{loading:'selectorised',arms:'linked'}});
  expect(refs[2].machineAttributes).toEqual({loading:'unspecified',arms:'unspecified'});
  expect(referenceResistance(refs[0].equipment)).toBe('plate_loaded');
  expect(referenceWeightConvention(refs[0].equipment,refs[0].unilateral,refs[0].machineAttributes)).toBe('per_side');
 });
 it('keeps machine load/arm/execution configurations distinct even when old aliases overlap',()=>{
  const iso=curatedMachineReferences.find(x=>x.familyHint==='Incline Chest Press'&&x.machineAttributes?.loading==='plate_loaded'&&x.machineAttributes.arms==='independent'&&!x.unilateral)!;
  const profile=(x:typeof iso)=>({name:x.name,variation_label:x.variation,equipment:x.equipment,unilateral:x.unilateral,aliases:[iso.name]});
  expect(sameReferenceVariation(iso,profile(iso))).toBe(true);
  const distinct=curatedMachineReferences.filter(x=>x.familyHint==='Incline Chest Press'&&x.id!==iso.id);
  expect(distinct.every(x=>!sameReferenceVariation(iso,profile(x)))).toBe(true);
  expect(sameReferenceVariation(iso,{name:'Incline Chest Press — Machine — Two-Arm',variation_label:'Machine — Two-Arm',equipment:'Machine',unilateral:false,aliases:[iso.name]})).toBe(false);
  expect(new Set(curatedMachineReferences.map(referenceExerciseKey)).size).toBe(curatedMachineReferences.length);
 });
});
