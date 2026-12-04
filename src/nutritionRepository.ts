import {supabase} from './supabase';import{goalOwner}from'./goalsRepository';
import {notifyActivityChange} from './activityInvalidation';
import {fovynDateRange,shiftDateKey} from './fovynDate';
type DataError={message:string;code?:string;hint?:string|null;details?:string|null};
const friendly:Record<string,string>={'Save nutrition item':'We couldn’t save that food or Saved Meal. Check the values and try again.','Log nutrition':'We couldn’t log that meal. Check the values and try again.','Correct nutrition entry':'We couldn’t update that nutrition entry. Please try again.','Save nutrition target':'We couldn’t save that nutrition target. Check the values and try again.'};
const fail=(label:string,error:DataError|null)=>{if(error){console.error(label,error);throw new Error(friendly[label]??'We couldn’t complete that Nutrition action. Please try again.')}};
export type Macros={calories:number;protein_g:number;carbs_g:number;fat_g:number;fibre_g:number};
export type NutritionItem=Macros&{id:string;kind:'food'|'saved_meal';name:string;healthy:boolean|null;brand?:string|null;barcode?:string|null;external_id?:string|null;catalogue_source?:'usda'|'openfoodfacts'|'custom'|'personal'|null;basis_unit?:'g'|'ml'|'serving'|null;basis_amount?:number|null;serving_amount?:number|null;serving_label?:string|null;favourite?:boolean;recipe_components?:unknown[]|null};
export type NutritionEntry=Macros&{id:string;source_item_id:string|null;entry_kind:'food'|'saved_meal'|'manual_macros'|'meal_plan';name:string;meal_type:'breakfast'|'lunch'|'dinner'|'snack'|'custom';custom_meal:string|null;healthy:boolean|null;occurred_at:string;notes:string|null;corrected_at:string|null;goalIds:string[];food_snapshot?:unknown};
export type NutritionTarget={id:string;nutrient:keyof Macros;target_type:'fixed'|'range'|'minimum'|'maximum';minimum_value:number|null;maximum_value:number|null};
export type NutritionData={catalogueAvailable?:boolean;items:NutritionItem[];entries:NutritionEntry[];targets:NutritionTarget[];goals:{id:string;title:string}[]};
export type EntryInput=Macros&{sourceItemId:string|null;entryKind:NutritionEntry['entry_kind'];name:string;mealType:NutritionEntry['meal_type'];customMeal:string;healthy:boolean|null;occurredAt:string;notes:string;goalIds:string[];foodSnapshot?:unknown};
export const zeroMacros=():Macros=>({calories:0,protein_g:0,carbs_g:0,fat_g:0,fibre_g:0});
export const macroKeys=(Object.keys(zeroMacros())as(keyof Macros)[]);
export function parseMacroInput(value:string){return value.trim()===''?0:Number(value)}
export function entryPersistenceId(entry:Pick<NutritionEntry,'id'>|undefined){return entry?.id||undefined}
export function validateMacros(input:Macros){for(const key of macroKeys){const value=input[key];const label=key==='calories'?'Calories':key.replace('_g','');if(!Number.isFinite(value))throw new Error(`${label} must be a number.`);if(value<0)throw new Error(`${label} cannot be negative.`)}}
export function missingCatalogueColumns(err:DataError|null){return err?.code==='42703'||err?.code==='PGRST204'}
export type NutritionReadOptions={date?:string;timezone?:string;entryId?:string;includeHistory?:boolean};
const nutritionFields='id,source_item_id,entry_kind,name,meal_type,custom_meal,calories,protein_g,carbs_g,fat_g,fibre_g,healthy,occurred_at,notes,corrected_at';
const nutritionItemFields='id,kind,name,calories,protein_g,carbs_g,fat_g,fibre_g,healthy';
type ReadResult<T>={data:T[]|null;error:DataError|null};
async function nutritionPages<T>(load:(from:number,to:number)=>PromiseLike<ReadResult<T>>):Promise<ReadResult<T>>{
 const rows:T[]=[];for(let offset=0;;offset+=400){const page=await load(offset,offset+399);if(page.error)return{data:null,error:page.error};rows.push(...(page.data??[]));if((page.data??[]).length<400)return{data:rows,error:null};}
}
export async function loadNutrition(options:NutritionReadOptions={}):Promise<NutritionData>{
 const user=await goalOwner(),owner=user.id;
 const dateRange=options.date?{start:fovynDateRange(shiftDateKey(options.date,-1),options.timezone??Intl.DateTimeFormat().resolvedOptions().timeZone).start.toISOString(),end:fovynDateRange(options.date,options.timezone??Intl.DateTimeFormat().resolvedOptions().timeZone).end.toISOString()}:null;
 const loadItems=(legacy=false)=>nutritionPages<NutritionItem>((from,to)=>supabase.from('nutrition_items').select(legacy?nutritionItemFields:nutritionItemFields+',brand,barcode,external_id,catalogue_source,basis_unit,basis_amount,serving_amount,serving_label,favourite,recipe_components').eq('owner_id',owner).is('archived_at',null).order('name').order('id').range(from,to) as unknown as PromiseLike<ReadResult<NutritionItem>>);
 const loadEntries=async(legacy=false):Promise<ReadResult<Omit<NutritionEntry,'goalIds'>>>=>{
  type Entry=Omit<NutritionEntry,'goalIds'>;
  const base=()=>supabase.from('nutrition_entries').select(legacy?nutritionFields:nutritionFields+',food_snapshot').eq('owner_id',owner).is('deleted_at',null);
  if(options.includeHistory)return nutritionPages<Entry>((from,to)=>base().order('occurred_at',{ascending:false}).order('id').range(from,to) as unknown as PromiseLike<ReadResult<Entry>>);
  // Daily totals and repeat-breakfast checks must not depend on a capped recent list.
  const queries:PromiseLike<ReadResult<Entry>>[]=[base().order('occurred_at',{ascending:false}).order('id').limit(dateRange?30:300) as unknown as PromiseLike<ReadResult<Entry>>];
  if(dateRange)queries.push(nutritionPages<Entry>((from,to)=>base().gte('occurred_at',dateRange.start).lt('occurred_at',dateRange.end).order('occurred_at',{ascending:false}).order('id').range(from,to) as unknown as PromiseLike<ReadResult<Entry>>));
  if(options.entryId)queries.push(base().eq('id',options.entryId) as unknown as PromiseLike<ReadResult<Entry>>);
  const parts=await Promise.all(queries),failed=parts.find(x=>x.error);
  if(failed)return{data:null,error:failed.error};
  return{data:[...new Map(parts.flatMap(p=>p.data??[]).map(e=>[e.id,e])).values()].sort((a,b)=>b.occurred_at.localeCompare(a.occurred_at)||a.id.localeCompare(b.id)),error:null};
 };
 let[i,e,t,g,r]=await Promise.all([loadItems(),loadEntries(),supabase.from('nutrition_targets').select('id,nutrient,target_type,minimum_value,maximum_value').eq('owner_id',owner),supabase.from('goals').select('id,title').eq('owner_id',owner).eq('status','active').order('title'),supabase.from('goal_rules').select('goal_id').eq('owner_id',owner).eq('measurement_type','count').is('effective_to',null)]);
 let catalogueAvailable=true;if(missingCatalogueColumns(i.error)||missingCatalogueColumns(e.error)){catalogueAvailable=false;[i,e]=await Promise.all([loadItems(true),loadEntries(true)])}
 fail('Nutrition items',i.error);fail('Nutrition entries',e.error);fail('Nutrition targets',t.error);fail('Nutrition Goals',g.error);fail('Nutrition Goal rules',r.error);
 // Fetch goal links only for the returned entries, with small URL-safe batches.
 const entryIds=(e.data??[]).map(x=>x.id),links=new Map<string,string[]>();
 for(let offset=0;offset<entryIds.length;offset+=100){
  const batch=entryIds.slice(offset,offset+100);
  const result=await nutritionPages<{nutrition_entry_id:string;goal_id:string}>((from,to)=>supabase.from('nutrition_entry_goals').select('nutrition_entry_id,goal_id').eq('owner_id',owner).in('nutrition_entry_id',batch).order('nutrition_entry_id').order('goal_id').range(from,to));
  fail('Nutrition Goal links',result.error);
  for(const row of result.data??[]){const ids=links.get(row.nutrition_entry_id)??[];ids.push(row.goal_id);links.set(row.nutrition_entry_id,ids);}
 }
 const compatible=new Set((r.data??[]).map(rule=>rule.goal_id));
 return{catalogueAvailable,items:i.data??[],entries:(e.data??[]).map(x=>({...x,goalIds:links.get(x.id)??[]})),targets:(t.data??[])as NutritionTarget[],goals:(g.data??[]).filter(goal=>compatible.has(goal.id))as{id:string;title:string}[]};
}
export async function saveItem(input:Omit<NutritionItem,'id'>,id?:string){validateMacros(input);if(!input.name.trim())throw new Error('Name is required.');const user=await goalOwner(),payload={...input,name:input.name.trim(),owner_id:user.id,updated_at:new Date().toISOString()};const r=id?await supabase.from('nutrition_items').update(payload).eq('id',id).eq('owner_id',user.id).select('id').single():await supabase.from('nutrition_items').insert(payload).select('id').single();fail('Save nutrition item',r.error);return r.data?.id as string}
export async function archiveItem(id:string){const user=await goalOwner();fail('Archive nutrition item',(await supabase.from('nutrition_items').update({archived_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',id).eq('owner_id',user.id)).error)}
export async function saveEntry(input:EntryInput,id?:string){validateMacros(input);if(!input.name.trim())throw new Error('Name is required.');const user=await goalOwner(),payload={owner_id:user.id,source_item_id:input.sourceItemId,entry_kind:input.entryKind,name:input.name.trim(),meal_type:input.mealType,custom_meal:input.mealType==='custom'?input.customMeal.trim()||null:null,calories:input.calories,protein_g:input.protein_g,carbs_g:input.carbs_g,fat_g:input.fat_g,fibre_g:input.fibre_g,healthy:input.healthy,occurred_at:new Date(input.occurredAt).toISOString(),notes:input.notes.trim()||null,updated_at:new Date().toISOString(),...(input.foodSnapshot!==undefined?{food_snapshot:input.foodSnapshot}:{}),...(id?{corrected_at:new Date().toISOString()}:{})};let entryId=id;if(id){const r=await supabase.from('nutrition_entries').update(payload).eq('id',id).eq('owner_id',user.id).is('deleted_at',null).select('id').single();fail('Correct nutrition entry',r.error)}else{const r=await supabase.from('nutrition_entries').insert(payload).select('id').single();fail('Log nutrition',r.error);entryId=r.data?.id}if(!entryId)throw new Error('Nutrition entry was not saved.');try{fail('Replace Nutrition Goal links',(await supabase.from('nutrition_entry_goals').delete().eq('nutrition_entry_id',entryId).eq('owner_id',user.id)).error);if(input.goalIds.length)fail('Link Nutrition Goals',(await supabase.from('nutrition_entry_goals').insert(input.goalIds.map(goal_id=>({nutrition_entry_id:entryId,goal_id,owner_id:user.id})))).error)}finally{notifyActivityChange('nutrition_entries')}}
export async function removeEntry(id:string){const user=await goalOwner();fail('Remove nutrition entry',(await supabase.from('nutrition_entries').update({deleted_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',id).eq('owner_id',user.id)).error);notifyActivityChange('nutrition_entries')}
export async function saveTarget(input:Omit<NutritionTarget,'id'>){const user=await goalOwner(),min=input.target_type==='maximum'?null:input.minimum_value,max=input.target_type==='minimum'?null:input.target_type==='fixed'?input.minimum_value:input.maximum_value;if((min!=null&&min<0)||(max!=null&&max<0))throw new Error('Targets cannot be negative.');const r=await supabase.from('nutrition_targets').upsert({owner_id:user.id,nutrient:input.nutrient,target_type:input.target_type,minimum_value:min,maximum_value:max,updated_at:new Date().toISOString()},{onConflict:'owner_id,nutrient'});fail('Save nutrition target',r.error)}
export async function removeTarget(nutrient:keyof Macros){const user=await goalOwner();fail('Remove nutrition target',(await supabase.from('nutrition_targets').delete().eq('owner_id',user.id).eq('nutrient',nutrient)).error)}
