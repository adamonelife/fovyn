import {supabase} from './supabase';
import type {Macros} from './nutritionRepository';
export type PhotoMacros={ [K in keyof Macros]:number|null };
export const photoMacroKeys=['calories','protein_g','carbs_g','fat_g','fibre_g'] as const;
export type PhotoIngredient={name:string;grams:number|null;cooking_method:string;assumption:string;confidence:'low'|'medium'|'high';macros:PhotoMacros;source:string;externalId?:string};
export type PhotoDraft={name:string;warning:string;ingredients:PhotoIngredient[]};
export type PhotoFood={name:string;brand?:string;basisUnit:'g'|'ml'|'serving';basisAmount:number;macros:PhotoMacros;source:string;externalId?:string};
const amount=(n:unknown,max=10000):number|null=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max?n:null;
const clean=(s:unknown)=>typeof s==='string'?s.trim().slice(0,300):'';
export function normalizePhoto(raw:unknown):PhotoDraft{
 const r=raw as {name?:unknown;warning?:unknown;ingredients?:unknown};
 if(!Array.isArray(r?.ingredients))throw Error('No ingredients detected');
 const ingredients=r.ingredients.slice(0,20).filter(i=>i&&typeof i==='object').map(i=>({name:clean(i.name),grams:amount(i.grams),cooking_method:clean(i.cooking_method),assumption:clean(i.assumption),confidence:(['low','medium','high'].includes(i.confidence)?i.confidence:'low') as PhotoIngredient['confidence'],macros:Object.fromEntries(photoMacroKeys.map(k=>[k,amount(i[k],k==='calories'?10000:1000)])) as PhotoMacros,source:'AI estimate'})).filter(i=>i.name);
 if(!ingredients.length)throw Error('No ingredients detected');
 return{name:clean(r.name)||'Photographed meal',warning:clean(r.warning),ingredients};
}
export function scaleIngredient(item:PhotoIngredient,grams:number|null):PhotoIngredient{
 const ratio=grams!==null&&item.grams!==null&&item.grams>0?grams/item.grams:null;
 return {...item,grams,macros:Object.fromEntries(photoMacroKeys.map(k=>[k,ratio!==null&&item.macros[k]!==null?Math.round(item.macros[k]!*ratio*10)/10:null])) as PhotoMacros};
}
export function applyCatalogue(item:PhotoIngredient,food:PhotoFood):PhotoIngredient{
 if(food.basisUnit!=='g'||!Number.isFinite(food.basisAmount)||food.basisAmount<=0||item.grams===null)throw Error('Choose a food with a known gram basis and confirm the portion.');
 const ratio=item.grams/food.basisAmount;
 return {...item,macros:Object.fromEntries(photoMacroKeys.map(k=>[k,food.macros[k]!==null?amount(food.macros[k]!*ratio):null])) as PhotoMacros,source:food.source+' · '+food.name,externalId:food.externalId};
}
export function photoTotals(items:PhotoIngredient[]):PhotoMacros{
 return Object.fromEntries(photoMacroKeys.map(k=>[k,items.length&&items.every(i=>i.macros[k]!==null)?Math.round(items.reduce((s,i)=>s+i.macros[k]!,0)*10)/10:null])) as PhotoMacros;
}
export function photoIssue(draft:PhotoDraft){
 if(!draft.name.trim()||!draft.ingredients.length)return 'Enter a meal name and at least one ingredient.';
 for(const i of draft.ingredients){if(!i.name.trim()||i.grams===null||!Number.isFinite(i.grams)||i.grams<=0)return 'Confirm ingredient names and portions.';if(photoMacroKeys.some(k=>amount(i.macros[k],k==='calories'?10000:1000)===null))return 'Confirm all macros for every ingredient (enter 0 only if you choose to).';}
 return '';
}
export async function compressNutritionImage(file:File):Promise<string>{
 if(!file.type.startsWith('image/'))throw Error('Choose an image.');
 if(file.size>25*1024*1024)throw Error('Image is too large.');
 const bitmap=await createImageBitmap(file);
 try{const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d');if(!ctx)throw Error('Image processing unavailable');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/jpeg',0.78)}finally{bitmap.close()}
}
async function headers(){const {data}=await supabase.auth.getSession();if(!data.session)throw Error('Sign in again');return {authorization:'Bearer '+data.session.access_token,'content-type':'application/json'}}
export async function analysePhoto(file:File):Promise<PhotoDraft>{
 const image=await compressNutritionImage(file);if(image.length>3500000)throw Error('Image exceeds upload limit.');
 const res=await fetch('/api/nutrition-photo',{method:'POST',headers:await headers(),body:JSON.stringify({images:[image]})});
 let result;try{result=await res.json()}catch{throw Error('Recognition service unavailable.')}
 if(!res.ok)throw Error(result.error??'Recognition failed.');
 return normalizePhoto(result);
}
export async function lookupIngredient(name:string):Promise<PhotoFood[]>{
 const res=await fetch('/api/nutrition-search?q='+encodeURIComponent(name),{headers:await headers()});
 if(!res.ok)throw Error('Food catalogue unavailable.');
 const result=await res.json();
 if(!Array.isArray(result.foods))throw Error('Food catalogue unavailable.');
 return result.foods.filter((f:PhotoFood)=>f.basisUnit==='g'&&f.basisAmount>0&&f.macros).slice(0,6);
}
