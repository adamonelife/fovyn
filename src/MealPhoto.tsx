import {useRef,useState} from 'react';
import {saveEntry,saveItem,type EntryInput,type Macros} from './nutritionRepository';
import {analysePhoto,applyCatalogue,lookupIngredient,photoIssue,photoMacroKeys,photoTotals,scaleIngredient,type PhotoDraft,type PhotoIngredient,type PhotoFood} from './mealPhotoDomain';
import './meal-plan.css';
const labels=['Calories (kcal)','Protein (g)','Carbs (g)','Fat (g)','Fibre (g)'];
const blank=():PhotoIngredient=>({name:'',grams:null,cooking_method:'',assumption:'',confidence:'low',source:'User entered',macros:{calories:null,protein_g:null,carbs_g:null,fat_g:null,fibre_g:null}});
const normalizeName=(x:string)=>x.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export default function MealPhoto({selectedDate,onClose,onSaved,catalogueAvailable=true}:{selectedDate:string;onClose:()=>void;onSaved:()=>void|Promise<void>;catalogueAvailable?:boolean}){
 const [file,setFile]=useState<File>(),[draft,setDraft]=useState<PhotoDraft>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[mealType,setMealType]=useState<EntryInput['mealType']>('lunch'),[customMeal,setCustomMeal]=useState(''),[matches,setMatches]=useState<Record<number,PhotoFood[]>>({});
 const lock=useRef(false);
 async function run(work:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');try{await work()}catch(e){setError(e instanceof Error?e.message:'Try again.')}finally{setBusy(false);lock.current=false}}
 function edit(index:number,ingredient:PhotoIngredient){setDraft(d=>d?{...d,ingredients:d.ingredients.map((i,j)=>j===index?ingredient:i)}:d)}
 async function recognise(){
  if(!file)return;
  const result=await analysePhoto(file);
  setFile(undefined);setMatches({});
  // Only exact, complete matches on a known gram basis can be selected automatically.
  // Other candidates remain available for explicit review; no unverified substitution.
  const found:Record<number,PhotoFood[]>={};
  for(let i=0;i<Math.min(result.ingredients.length,6);i++){
   const item=result.ingredients[i];
   if(!item.grams||!item.name)continue;
   try{
    const foods=await lookupIngredient(item.name);found[i]=foods;
    const exact=foods.filter(f=>normalizeName(f.name)===normalizeName(item.name)&&!f.brand&&photoMacroKeys.every(k=>f.macros[k]!==null));
    if(exact.length===1)result.ingredients[i]=applyCatalogue(item,exact[0]);
   }catch{/* AI estimate remains, user can replace later */}
  }
  setMatches(found);setDraft(result);setNotice('Review all assumptions and amounts. Nothing has been logged.');
 }
 async function save(later:boolean){
  if(!draft)return;
  const issue=photoIssue(draft);if(issue)throw Error(issue);
  const macros=photoTotals(draft.ingredients) as Macros;
  const name=draft.name.trim()+' (estimated)';
  const notes=['Photo-based estimate; portions are not measured.',draft.warning,...draft.ingredients.map(i=>i.name+' ~'+i.grams+'g; '+i.source+(i.externalId?' ('+i.externalId+')':'')+'; '+i.cooking_method+'; '+i.assumption)].filter(Boolean).join('\n');
  if(later){
   if(!catalogueAvailable)throw Error('Saved ingredient recipes require the Nutrition catalogue update. You can still save an eaten meal.');
   const recipe_components=draft.ingredients.map(i=>({food:{name:i.name+' (estimated)',source:'custom' as const,basisUnit:'g' as const,basisAmount:i.grams!,macros:i.macros},amount:i.grams!,portion:i.macros,photoEstimate:{source:i.source,externalId:i.externalId,confidence:i.confidence,cooking_method:i.cooking_method,assumption:i.assumption,warning:draft.warning}}));
   const payload={...macros,name,kind:'saved_meal' as const,healthy:null,catalogue_source:'custom' as const,basis_amount:1,basis_unit:'serving' as const,serving_amount:1,recipe_components};
   await saveItem(payload);
  }
  else {
   if(mealType==='custom'&&!customMeal.trim())throw Error('Enter a meal category.');
   const payload={...macros,sourceItemId:null,entryKind:'manual_macros' as const,name,mealType,customMeal,healthy:null,occurredAt:selectedDate+'T12:00:00+08:00',notes,goalIds:[],...(catalogueAvailable?{foodSnapshot:{source:'ai-estimate',...draft}}:{})};
   await saveEntry(payload);
  }
  onClose();
  await onSaved();
 }
 const totals=draft?photoTotals(draft.ingredients):null;
 return <section className="meal-plan-panel" aria-label="Photograph meal"><header><h2>Photograph Meal</h2><button disabled={busy} onClick={onClose}>Close</button></header>
 <p>Photo recognition is approximate. Review portions, oils and sauces before saving. Photos are compressed and sent only when you tap Analyse.</p>
 {!draft&&<><label className="meal-plan-upload">Take a photo<input type="file" accept="image/*" capture="environment" disabled={busy} onChange={e=>setFile(e.target.files?.[0])}/></label><label className="meal-plan-upload">Or choose a photograph<input type="file" accept="image/*" disabled={busy} onChange={e=>setFile(e.target.files?.[0])}/></label>{file&&<p>Selected: {file.name}</p>}<div className="meal-plan-actions"><button disabled={!file||busy} onClick={()=>void run(recognise)}>{busy?'Analysing…':'Analyse photograph'}</button><button disabled={busy} onClick={()=>setDraft({name:'',warning:'',ingredients:[blank()]})}>Enter ingredients manually</button></div></>}
 {draft&&<section className="meal-plan-review"><h3>Review estimated nutrition</h3>
 <div className="meal-plan-fields"><label>Meal name<input disabled={busy} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label><label>Meal type<select value={mealType} disabled={busy} onChange={e=>setMealType(e.target.value as EntryInput['mealType'])}>{['breakfast','lunch','dinner','snack','custom'].map(v=><option key={v} value={v}>{v}</option>)}</select></label>{mealType==='custom'&&<label>Category<input value={customMeal} onChange={e=>setCustomMeal(e.target.value)}/></label>}</div>
 {draft.warning&&<p className="meal-plan-warning">{draft.warning}</p>}
 {draft.ingredients.map((i,index)=><article key={index}><div className="meal-plan-fields">
 <label>Ingredient<input disabled={busy} value={i.name} onChange={e=>edit(index,{...i,name:e.target.value})}/></label>
 <label>Portion (estimated grams)<input type="number" inputMode="decimal" min="0" max="10000" step="1" disabled={busy} value={i.grams??''} onChange={e=>edit(index,scaleIngredient(i,e.target.value===''?null:Number(e.target.value)))}/></label>
 <small>Source: {i.source} · Portion confidence: {i.confidence}</small>
 {i.cooking_method&&<small>Cooking method: {i.cooking_method}</small>}
 <label>Assumptions<input value={i.assumption} disabled={busy} onChange={e=>edit(index,{...i,assumption:e.target.value})}/></label>
 <div className="meal-plan-macros">{photoMacroKeys.map((k,n)=><label key={k}>{labels[n]}<input type="number" inputMode="decimal" min="0" step="0.1" disabled={busy} value={i.macros[k]??''} onChange={e=>edit(index,{...i,source:'User edited estimate',macros:{...i.macros,[k]:e.target.value===''?null:Number(e.target.value)}})}/></label>)}</div>
 <div className="meal-plan-actions"><button disabled={busy||!i.name.trim()} onClick={()=>void run(async()=>{const foods=await lookupIngredient(i.name);setMatches(m=>({...m,[index]:foods}));if(!foods.length)setNotice('No gram-based match. Keep or edit the estimate.')})}>Find food database match</button><button disabled={busy} onClick={()=>{setDraft({...draft,ingredients:draft.ingredients.filter((_,j)=>j!==index)});setMatches({})}}>Remove ingredient</button></div>
 {matches[index]?.map((f,n)=><button disabled={busy||!i.grams} key={f.externalId??n} onClick={()=>{try{edit(index,applyCatalogue(i,f));setError('')}catch(e){setError((e as Error).message)}}}>{f.name}{f.brand?' · '+f.brand:''} · {f.source} · {f.macros.calories??'—'} kcal/{f.basisAmount}g</button>)}
 </div></article>)}
 <div className="meal-plan-actions"><button disabled={busy} onClick={()=>setDraft({...draft,ingredients:[...draft.ingredients,blank()]})}>Add missing ingredient</button></div>
 {!catalogueAvailable&&<small>Saved recipes need the Nutrition catalogue update. Save as Eaten remains available with ingredient notes.</small>}<p><strong>Estimated total:</strong> {totals&&photoMacroKeys.map((k,n)=>labels[n]+': '+(totals[k]??'—')).join(' · ')}</p>
 {photoIssue(draft)&&<p className="meal-plan-warning">{photoIssue(draft)}</p>}
 <div className="meal-plan-actions"><button className="save-record" disabled={busy||!!photoIssue(draft)} onClick={()=>void run(()=>save(false))}>Save as Eaten</button><button disabled={busy||!!photoIssue(draft)||!catalogueAvailable} onClick={()=>void run(()=>save(true))}>Save for Later</button></div>
 </section>}
 {notice&&<p role="status">{notice}</p>}{error&&<p role="alert" className="goal-error">{error}</p>}
 </section>
}
