import { useState, useRef, type FormEvent } from 'react';
import { X, Search, Plus, Star } from 'lucide-react';
import { type CatalogueFood, type NullableMacros, fromPersonal, scaleFood, completeMacros, searchCatalogue, sourceLabel, requiredMacros } from './foodCatalogue';
import { saveItem, saveEntry, type NutritionData, type NutritionItem, type Macros, type EntryInput, zeroMacros } from './nutritionRepository';
import { normaliseBarcode } from './barcodeFormat.js';
import {DialogLayer} from './ui';

const labels: Record<keyof Macros,string>={calories:'Calories (kcal)',protein_g:'Protein (g)',carbs_g:'Carbohydrates (g)',fat_g:'Fat (g)',fibre_g:'Fibre (g)'};
const keys=Object.keys(labels) as (keyof Macros)[];
export const newPersonalFood=():CatalogueFood=>({name:'',source:'custom',basisUnit:'g',basisAmount:100,macros:{calories:null,protein_g:null,carbs_g:null,fat_g:null,fibre_g:null}});
type Component={food:CatalogueFood;amount:number;portion:Macros};
const display=(v:number|null)=>v==null?'—':Number(v.toFixed(1));
const line=(m:NullableMacros)=>`${display(m.calories)} kcal · P ${display(m.protein_g)} · C ${display(m.carbs_g)} · F ${display(m.fat_g)}`;
const sum=(ingredients:Component[])=>ingredients.reduce((acc,i)=>{for(const k of keys)acc[k]+=i.portion[k];return acc;},zeroMacros());
function details(food:CatalogueFood, amount:number, macros:Macros, forceCustom:boolean) {
  return {food:{...food,source:forceCustom?'custom':food.source},amount,basis:food.basisUnit,portion:macros};
}
function matchingPersonal(items:NutritionItem[],food:CatalogueFood) {
  return items.find(i=>i.id===food.personalId||!!food.barcode&&i.barcode===food.barcode||!!food.externalId&&i.external_id===food.externalId&&(i.catalogue_source===food.source||i.catalogue_source==='custom'||food.source==='custom'));
}
export default function FoodSearch({data,selectedDate,initialMeal='snack',initialFood,recipeItem,recipeMode=false,onSaved,onClose}:{data:NutritionData;selectedDate:string;initialMeal?:EntryInput['mealType'];initialFood?:CatalogueFood;recipeItem?:NutritionItem;recipeMode?:boolean;onSaved:()=>void;onClose:()=>void}) {
  const [query,setQuery]=useState('');
  const [online,setOnline]=useState<CatalogueFood[]>([]);
  const [warnings,setWarnings]=useState<string[]>([]);
  const [food,setFood]=useState<CatalogueFood|undefined>(initialFood);
  const [amount,setAmount]=useState(String(initialFood?.servingAmount??initialFood?.basisAmount??1));
  const [base,setBase]=useState<NullableMacros|undefined>(initialFood?.macros);
  const [meal,setMeal]=useState(initialMeal);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const canPersist=data.catalogueAvailable!==false;
  const [savePersonal,setSavePersonal]=useState(canPersist);
  const [favorite,setFavorite]=useState(()=>data.items.find(i=>i.id===initialFood?.personalId||i.id===recipeItem?.id)?.favourite??false);
  const [recipe,setRecipe]=useState<Component[]>((recipeItem?.recipe_components??[]) as Component[]);
  const [recipeName,setRecipeName]=useState(recipeItem?.name??'');
  const locked=useRef(false);
  const abort=useRef<AbortController|null>(null);
  const choose=(f:CatalogueFood)=>{const existing=matchingPersonal(data.items,f);const selected=existing?fromPersonal(existing):f;setFood(selected);setBase({...selected.macros});setAmount(String(selected.servingAmount??selected.basisAmount));setError('');setFavorite(existing?.favourite??false);};
  const search=async(e:FormEvent)=>{e.preventDefault();if(query.trim().length<2)return;abort.current?.abort();const request=new AbortController();abort.current=request;setBusy(true);setError('');setWarnings([]);try {const result=await searchCatalogue(query.trim(),request.signal);if(!request.signal.aborted){setOnline(result.foods);setWarnings(result.warnings??[]);}}catch(err){if(!request.signal.aborted)setError(err instanceof Error?err.message:'Catalogue unavailable.');}finally{if(!request.signal.aborted)setBusy(false);}};
  const personal=data.items.filter(i=>i.name.toLowerCase().includes(query.trim().toLowerCase())||i.brand?.toLowerCase().includes(query.trim().toLowerCase())||i.barcode===query.trim()).sort((a,b)=>Number(!!b.favourite)-Number(!!a.favourite));
  const recent=data.entries.filter((e,i,a)=>a.findIndex(x=>x.name===e.name)===i).filter(e=>!data.items.some(i=>i.name===e.name)).filter(e=>e.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0,6);
  const current=food&&base?{...food,macros:base}:undefined;
  let portion:NullableMacros|undefined;
  if(current){try{portion=scaleFood(current,Number(amount));}catch{/* invalid portion shown when saving */}}
  const save=async(saveOnly=false)=>{
    if(!current||!current.name.trim()||locked.current)return;
    locked.current=true;setBusy(true);setError('');
    try{
      const baseMacros=completeMacros(current.macros), actual=completeMacros(scaleFood(current,Number(amount)));
      const changed=keys.some(k=>current.macros[k]!==food?.macros[k]);
      const chosen={...current,source:changed?'custom' as const:current.source};
      if(chosen.barcode){const normal=normaliseBarcode(chosen.barcode);if(!normal)throw new Error('Enter a valid EAN or UPC barcode.');chosen.barcode=normal;}
      if(recipeMode){setRecipe(old=>[...old,{food:chosen,amount:Number(amount),portion:actual}]);setFood(undefined);setQuery('');return;}
      const existing=matchingPersonal(data.items,chosen);
      let id=existing?.id??null;
      if(canPersist&&(savePersonal||saveOnly||favorite)){
        const payload={kind:existing?.kind??'food' as const,name:chosen.name,healthy:existing?.healthy??null,...baseMacros,brand:chosen.brand??null,barcode:chosen.barcode??null,external_id:chosen.externalId??null,catalogue_source:chosen.source,basis_unit:chosen.basisUnit,basis_amount:chosen.basisAmount,serving_amount:chosen.servingAmount??null,serving_label:chosen.servingLabel??null,favourite:favorite};
        // Selecting an existing food does not silently change its nutritional basis.
        if(!existing||changed||favorite!==!!existing.favourite||chosen.source==='custom'||existing.name!==chosen.name||existing.brand!==(chosen.brand??null)||existing.serving_amount!==(chosen.servingAmount??null))id=await saveItem(payload,existing?.id);
      }
      if(!canPersist&&saveOnly)throw new Error('Saving extended food records is temporarily unavailable. You can still log to the diary.');
      if(!saveOnly)await saveEntry({sourceItemId:id,entryKind:existing?.kind??'food',name:chosen.name,mealType:meal,customMeal:'',healthy:null,occurredAt:selectedDate+'T12:00:00',notes:`${Number(amount)} ${chosen.basisUnit} · ${sourceLabel(chosen.source)}${chosen.externalId?' #'+chosen.externalId:''}${chosen.barcode?' · Barcode '+chosen.barcode:''}${chosen.macros.fibre_g===null?' · Fibre not supplied':''}`,goalIds:[],...(canPersist?{foodSnapshot:{...details(chosen,Number(amount),actual,changed),...(existing?.recipe_components?{recipe:existing.recipe_components}:{})}}:{}),...actual});
      onSaved();
    }catch(err){setError(err instanceof Error?err.message:'Unable to save');}finally{locked.current=false;setBusy(false);}
  };
  const saveRecipe=async(log:boolean)=>{
    if(locked.current||!recipe.length||!recipeName.trim())return;
    locked.current=true;setBusy(true);setError('');
    try{
      const total=sum(recipe);
      const id=await saveItem({kind:'saved_meal',name:recipeName,healthy:null,...total,basis_amount:1,basis_unit:'serving',serving_amount:1,catalogue_source:'custom',recipe_components:recipe,favourite:favorite},recipeItem?.id);
      if(log)await saveEntry({sourceItemId:id,entryKind:'saved_meal',name:recipeName,mealType:meal,customMeal:'',healthy:null,occurredAt:selectedDate+'T12:00:00',notes:'Recipe snapshot',goalIds:[],foodSnapshot:{recipe:recipe.map(i=>({...i})),portion:total},...total});
      onSaved();
    }catch(e){setError(e instanceof Error?e.message:'Unable to save recipe');}finally{locked.current=false;setBusy(false);}
  };
  const result=(f:CatalogueFood,key:string)=><button key={key} type="button" className="food-result" onClick={()=>choose(f)}><div><b>{f.name}</b><small>{f.brand?f.brand+' · ':''}{sourceLabel(f.source)} · per {f.basisAmount} {f.basisUnit}</small><span>{line(f.macros)}</span></div><Plus size={19}/></button>;
  const close=()=>{abort.current?.abort();onClose()};
  return <DialogLayer className="sheet-shade nutrition-shade" title={recipeMode?'Recipe builder':'Food search'} close={close} dismissOnBackdrop busy={locked.current}><div className="nutrition-editor food-discovery" onMouseDown={e=>e.stopPropagation()}>
    <button type="button" className="sheet-close" aria-label="Close" onClick={()=>{abort.current?.abort();onClose();}}><X/></button>
    <p className="eyebrow">NUTRITION</p><h2>{recipeMode?'Build recipe':food?'Review portion':'Search Food'}</h2>
    {!canPersist&&<p role="status">Extended food storage is unavailable until the database update. Search and diary logging work; food metadata, barcode reuse, favourites and recipes cannot be saved yet. Source and portion are kept in the diary notes.</p>}
    {recipeMode&&<section className="recipe-list"><label>Recipe name<input value={recipeName} onChange={e=>setRecipeName(e.target.value)} placeholder="Breakfast protein shake"/></label>{recipe.map((i,n)=><div className="food-result" key={n}><div><b>{i.food.name}</b><small>{i.amount} {i.food.basisUnit} · {line(i.portion)}</small></div><button type="button" onClick={()=>setRecipe(old=>old.filter((_,idx)=>idx!==n))}>Remove</button></div>)}{recipe.length>0&&<p>Total: {line(sum(recipe))}</p>}</section>}
    {food&&current?<><button type="button" onClick={()=>setFood(undefined)} className="soft-button">Back to search</button>
      <label>Name<input value={food.name} onChange={e=>setFood({...food,name:e.target.value})}/></label>
      <label>Brand (optional)<input value={food.brand??''} onChange={e=>setFood({...food,brand:e.target.value})}/></label>
      {food.source==='custom'?<label>Barcode (optional)<input inputMode="numeric" value={food.barcode??''} onChange={e=>setFood({...food,barcode:e.target.value.replace(/\D/g,'')||undefined})}/></label>:food.barcode&&<p>Barcode: {food.barcode}</p>}<p>{sourceLabel(food.source)}{food.externalId&&' · '+food.externalId}</p>
      <div className="nutrition-grid"><label>Nutrition basis amount<input type="number" min="0.01" inputMode="decimal" value={food.basisAmount} readOnly={food.source!=='custom'} onChange={e=>setFood({...food,basisAmount:Number(e.target.value)})}/></label><label>Basis unit<select value={food.basisUnit} disabled={food.source!=='custom'} onChange={e=>setFood({...food,basisUnit:e.target.value as CatalogueFood['basisUnit']})}><option value="g">Grams</option><option value="ml">Millilitres</option><option value="serving">Servings / pieces</option></select></label></div>
      <div className="nutrition-macros">{keys.map(k=><label key={k}>{labels[k]}<input type="number" min="0" step="any" inputMode="decimal" placeholder="Missing" value={base?.[k]??''} onChange={e=>setBase(old=>({...old!,[k]:e.target.value===''?null:Number(e.target.value)}))}/></label>)}</div>
      {requiredMacros.some(k=>current.macros[k]===null)&&<p className="goal-error">Missing values: enter the label macros before saving.</p>}
      <label>Amount ({food.basisUnit})<input type="number" min="0.01" inputMode="decimal" step="any" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
      {food.servingAmount&&<button className="soft-button" onClick={()=>setAmount(String(food.servingAmount))}>Use {food.servingLabel||food.servingAmount+' '+food.basisUnit}</button>}
      {food.source==='custom'&&<div className="nutrition-grid"><label>Default serving amount (optional)<input type="number" min="0.01" step="any" inputMode="decimal" value={food.servingAmount??''} onChange={e=>setFood({...food,servingAmount:e.target.value?Number(e.target.value):undefined})}/></label><label>Serving label (optional)<input value={food.servingLabel??''} onChange={e=>setFood({...food,servingLabel:e.target.value||undefined})} placeholder="1 scoop, 1 bottle"/></label></div>}
      {portion&&<p className="food-portion-total">{line(portion)}</p>}
      {!recipeMode&&<><label>Meal<select value={meal} onChange={e=>setMeal(e.target.value as EntryInput['mealType'])}>{['breakfast','lunch','dinner','snack','custom'].map(m=><option key={m}>{m}</option>)}</select></label>{canPersist&&<><label className="food-checkbox"><input type="checkbox" checked={savePersonal} onChange={e=>setSavePersonal(e.target.checked)}/>Keep in My Foods</label><label className="food-checkbox"><input type="checkbox" checked={favorite} onChange={e=>setFavorite(e.target.checked)}/>Favourite</label></>}</>}
      <button className="save-record" disabled={busy||!food.name.trim()} onClick={()=>save()}>{busy?'Saving…':recipeMode?'Add ingredient':'Add to diary'}</button>{!recipeMode&&canPersist&&<button className="soft-button" disabled={busy||!food.name.trim()} onClick={()=>save(true)}>Save food only</button>}
    </>:<><form className="food-search-form" onSubmit={search}><input autoFocus aria-label="Food or brand" placeholder="Food or brand" value={query} onChange={e=>{setQuery(e.target.value);setOnline([]);setWarnings([]);}}/><button className="soft-button" disabled={busy||query.trim().length<2}><Search size={18}/> Search online</button></form>
      <button className="soft-button" onClick={()=>choose(newPersonalFood())}><Plus size={18}/> Create custom food</button>
      {personal.length>0&&<h3>My foods & favourites</h3>}{personal.slice(0,20).map(i=>result(fromPersonal(i),i.id))}
      {recent.length>0&&<h3>Recent foods</h3>}{recent.map(e=>result({name:e.name,source:'personal',basisAmount:1,basisUnit:'serving',macros:{calories:e.calories,protein_g:e.protein_g,carbs_g:e.carbs_g,fat_g:e.fat_g,fibre_g:e.fibre_g}},'recent-'+e.id))}
      {online.length>0&&<h3>Online catalogue</h3>}{online.map((f,i)=>result(f,f.source+'-'+f.externalId+'-'+i))}{warnings.map(w=><p key={w} className="goal-error">{w}</p>)}
      {recipeMode&&recipe.length>0&&<><label>Meal<select value={meal} onChange={e=>setMeal(e.target.value as EntryInput['mealType'])}>{['breakfast','lunch','dinner','snack','custom'].map(m=><option key={m}>{m}</option>)}</select></label><button className="save-record" disabled={busy||!recipeName.trim()} onClick={()=>saveRecipe(false)}>Save recipe</button><button className="soft-button" disabled={busy||!recipeName.trim()} onClick={()=>saveRecipe(true)}>Save & log recipe</button></>}
    </>}{error&&<p className="goal-error" role="alert">{error}</p>}
  </div></DialogLayer>;
}
