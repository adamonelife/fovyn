import{describe,expect,it,vi}from'vitest';
vi.mock('./supabase',()=>({supabase:{}}));
import{normalizePhoto,applyCatalogue,scaleIngredient,photoTotals,photoIssue}from'./mealPhotoDomain';
const fixture={name:'Chicken and rice',warning:'Oil uncertain',ingredients:[{name:'Chicken breast',grams:100,cooking_method:'grilled',assumption:'Skinless assumed',confidence:'medium',calories:170,protein_g:30,carbs_g:0,fat_g:4,fibre_g:0}]};
describe('photo meal estimates',()=>{
 it('validates malformed and missing ingredient data',()=>{expect(()=>normalizePhoto({ingredients:[]})).toThrow();const d=normalizePhoto({...fixture,ingredients:[{name:'Rice',grams:-5,calories:NaN}]});expect(d.ingredients[0].grams).toBeNull();expect(d.ingredients[0].macros.calories).toBeNull();expect(photoIssue(d)).toBeTruthy()});
 it('scales edited portions including zero values',()=>{const ingredient=normalizePhoto(fixture).ingredients[0];const scaled=scaleIngredient(ingredient,150);expect(scaled.macros.protein_g).toBe(45);expect(scaled.macros.carbs_g).toBe(0)});
 it('uses catalogue basis rather than assumed serving',()=>{const i=normalizePhoto(fixture).ingredients[0];const matched=applyCatalogue(i,{name:'Chicken breast',source:'usda',externalId:'123',basisUnit:'g',basisAmount:50,macros:{calories:80,protein_g:15,carbs_g:0,fat_g:2,fibre_g:0}});expect(matched.macros.calories).toBe(160);expect(matched.externalId).toBe('123')});
 it('maintains unknown totals and blocks incomplete saving',()=>{const d=normalizePhoto({...fixture,ingredients:[{...fixture.ingredients[0],fibre_g:null}]});expect(photoTotals(d.ingredients).fibre_g).toBe(null);expect(photoIssue(d)).toBeTruthy();expect(photoIssue(normalizePhoto(fixture))).toBe('')});
});
