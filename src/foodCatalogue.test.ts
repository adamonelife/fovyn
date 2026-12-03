import { describe, expect, it, vi } from 'vitest';
vi.mock('./supabase',()=>({supabase:{}}));
import { scaleFood, completeMacros, fromPersonal, type CatalogueFood } from './foodCatalogue';
import { missingCatalogueColumns } from './nutritionRepository';
const food:CatalogueFood={name:'Fixture',source:'usda',basisAmount:100,basisUnit:'g',macros:{calories:125,protein_g:20,carbs_g:5,fat_g:3,fibre_g:null}};
describe('nutrition catalogue serving snapshots',()=>{
  it('scales a per-100g measurement against actual grams',()=>expect(scaleFood(food,150)).toEqual({calories:187.5,protein_g:30,carbs_g:7.5,fat_g:4.5,fibre_g:null}));
  it('preserves missing macros during scaling and blocks logging missing required values',()=>expect(()=>completeMacros(scaleFood({...food,macros:{...food.macros,protein_g:null}},50))).toThrow(/missing/));
  it('keeps optional fibre unknown in source but uses diary compatibility value',()=>expect(completeMacros(scaleFood(food,100)).fibre_g).toBe(0));
  it('rejects non-positive amounts and basis',()=>{expect(()=>scaleFood(food,0)).toThrow();expect(()=>scaleFood({...food,basisAmount:0},50)).toThrow();});
  it('preserves legacy saved foods as one default serving',()=>expect(fromPersonal({id:'fixture',kind:'food',name:'Saved',healthy:null,calories:1,protein_g:2,carbs_g:3,fat_g:4,fibre_g:5})).toMatchObject({basisAmount:1,basisUnit:'serving',source:'personal',personalId:'fixture'}));
  it('falls back only on missing columns, never masking auth/network errors',()=>{expect(missingCatalogueColumns({message:'missing',code:'42703'})).toBe(true);expect(missingCatalogueColumns({message:'schema cache',code:'PGRST204'})).toBe(true);expect(missingCatalogueColumns({message:'permission denied',code:'42501'})).toBe(false);expect(missingCatalogueColumns({message:'network failed'})).toBe(false);});
});
