import { supabase } from './supabase';
import type { Macros, NutritionItem } from './nutritionRepository';

export type NullableMacros = { [K in keyof Macros]: number | null };
export type CatalogueFood = {
  name: string; brand?: string; barcode?: string; externalId?: string;
  source: 'usda' | 'openfoodfacts' | 'custom' | 'personal';
  basisUnit: 'g' | 'ml' | 'serving'; basisAmount: number;
  servingAmount?: number; servingLabel?: string;
  macros: NullableMacros;
  personalId?: string;
};
export const requiredMacros = ['calories', 'protein_g', 'carbs_g', 'fat_g'] as const;
export const sourceLabel = (source: CatalogueFood['source']) => ({ usda:'USDA FoodData Central', openfoodfacts:'Open Food Facts · community data', custom:'User-entered', personal:'Personal food' })[source];
export function scaleFood(food: CatalogueFood, amount: number): NullableMacros {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(food.basisAmount) || food.basisAmount <= 0) throw new Error('Enter a positive portion.');
  return Object.fromEntries(Object.entries(food.macros).map(([key,value]) => [key, value === null ? null : value * amount / food.basisAmount])) as NullableMacros;
}
export function completeMacros(macros: NullableMacros): Macros {
  for (const key of requiredMacros) if (macros[key] === null || !Number.isFinite(macros[key]) || macros[key]! < 0) throw new Error('Complete the missing calories, protein, carbohydrates and fat before saving.');
  return { calories:macros.calories!, protein_g:macros.protein_g!, carbs_g:macros.carbs_g!, fat_g:macros.fat_g!, fibre_g:macros.fibre_g ?? 0 };
}
export function fromPersonal(item: NutritionItem): CatalogueFood {
  return { name:item.name, personalId:item.id, brand:item.brand ?? undefined, barcode:item.barcode ?? undefined, externalId:item.external_id ?? undefined, source:item.catalogue_source ?? 'personal', basisUnit:item.basis_unit ?? 'serving', basisAmount:item.basis_amount ?? 1, servingAmount:item.serving_amount ?? undefined, servingLabel:item.serving_label ?? undefined, macros:{calories:item.calories,protein_g:item.protein_g,carbs_g:item.carbs_g,fat_g:item.fat_g,fibre_g:item.fibre_g} };
}
export async function searchCatalogue(q: string, signal?: AbortSignal): Promise<{ foods: CatalogueFood[]; warnings?: string[] }> {
  const {data} = await supabase.auth.getSession();
  if (!data.session) throw new Error('Sign in again to search online.');
  const result = await fetch('/api/nutrition-search?q='+encodeURIComponent(q), {headers:{Authorization:'Bearer '+data.session.access_token},signal});
  if (!result.ok) throw new Error('Online catalogue unavailable. Saved foods and manual logging still work.');
  return result.json();
}
