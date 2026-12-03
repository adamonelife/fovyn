import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowLeft,Plus,Search} from 'lucide-react';
import type {MovementFamily,GymProfile} from './gymRepository';
import type {ExerciseProfile} from './exerciseRepository';
import {normalizeExerciseReference,referenceWeightConvention,sameReferenceVariation,searchExerciseReference,searchExerciseReferenceLocal,type ReferenceExercise} from './exerciseReference';
import {importReferenceExercise} from './exerciseReferenceRepository';
const referenceSourceLabel=(item:ReferenceExercise)=>item.source==='fovyn'?'Fovyn equipment choice':item.source==='kinetic'?'Kinetic.place':'Free Exercise DB';

export default function ReferenceExercisePicker({initialQuery='',families,gyms,exercises,initialFamily,initialGymId='',requiredFamilyId,onDone,onBack,renderPersonal,onManual,contextReady=true}:{
 initialQuery?:string;families:MovementFamily[];gyms:GymProfile[];exercises:ExerciseProfile[];initialFamily?:MovementFamily;initialGymId?:string;requiredFamilyId?:string;onDone:(row:any,existing:boolean)=>void|Promise<void>;onBack:()=>void;
 renderPersonal?:(query:string)=>ReactNode;onManual?:(query:string)=>void;contextReady?:boolean;
}){
 const [query,setQuery]=useState(initialQuery),[items,setItems]=useState<ReferenceExercise[]>([]),[selected,setSelected]=useState<ReferenceExercise>();
 const [familyId,setFamilyId]=useState(requiredFamilyId??initialFamily?.id??''),[newName,setNewName]=useState(''),[gymId,setGymId]=useState(''),[preferred,setPreferred]=useState(false);
 const [loading,setLoading]=useState(false),[searched,setSearched]=useState(false),[offline,setOffline]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const pending=useRef<AbortController|null>(null);
 const eligible=families.filter(f=>!requiredFamilyId||f.id===requiredFamilyId);
 const search=async(term=query)=>{
  if(term.trim().length<2)return;
  pending.current?.abort();const controller=new AbortController();pending.current=controller;setLoading(true);setError('');setSearched(true);
  try{const result=await searchExerciseReference(term,controller.signal);if(!controller.signal.aborted){setItems(result.items);setOffline(result.offline)}}catch{if(!controller.signal.aborted){setItems([]);setError('Reference search is temporarily unavailable. Your personal exercise library and manual variations still work.')}}finally{if(!controller.signal.aborted)setLoading(false)}
 };
 useEffect(()=>{if(!renderPersonal&&initialQuery.trim().length>=2)void search(initialQuery);return()=>pending.current?.abort()},[]);
 // Unified picker searches the bundled reference index instantly, without using
 // the rate-limited online provider for every keystroke. Online search remains
 // available within the same interface on explicit request.
 useEffect(()=>{if(!renderPersonal)return;pending.current?.abort();setItems([]);setError('');setSearched(query.trim().length>=2);setOffline(true);setLoading(false);if(query.trim().length<2)return;
  let current=true;setLoading(true);const timer=setTimeout(()=>{searchExerciseReferenceLocal(query).then(rows=>{if(current)setItems(rows)}).catch(()=>{if(current)setError('Local catalogue unavailable. Try online search.')}).finally(()=>{if(current)setLoading(false)})},150);
  return()=>{current=false;clearTimeout(timer)};
 },[query,Boolean(renderPersonal)]);
 function choose(item:ReferenceExercise){
  setSelected(item);setError('');
  const match=eligible.find(f=>normalizeExerciseReference(f.name)===normalizeExerciseReference(item.familyHint??'')||f.aliases.some(a=>normalizeExerciseReference(a)===normalizeExerciseReference(item.familyHint??'')));
  setFamilyId(requiredFamilyId??match?.id??(item.familyHint?undefined:initialFamily?.id)??'');
  setNewName(item.familyHint??'');
 }
 const requiredFamily=families.find(f=>f.id===requiredFamilyId);
 const shownItems=requiredFamily?items.filter(item=>item.familyHint&&[requiredFamily.name,...requiredFamily.aliases].some(n=>normalizeExerciseReference(n)===normalizeExerciseReference(item.familyHint??''))):items;
 const chosenFamily=families.find(f=>f.id===familyId);
 const duplicate=selected&&chosenFamily?exercises.find(e=>e.movement_family_id===chosenFamily.id&&sameReferenceVariation(selected,e)):undefined;
 const save=async()=>{
  if(!selected||saving||(!chosenFamily&&!newName.trim()))return;
  setSaving(true);setError('');
  try{const result=await importReferenceExercise({reference:selected,family:chosenFamily,newFamilyName:chosenFamily?undefined:newName,gymId:gymId||undefined,preferred});await onDone(result.row,result.existing)}
  catch(e){setError(e instanceof Error?e.message:'Unable to save exercise.')}
  finally{setSaving(false)}
 };
 if(selected)return <section className="movement-picker"><button type="button" className="movement-back" onClick={()=>{setSelected(undefined);setError('')}}><ArrowLeft/> Search results</button>
  <p className="eyebrow">REFERENCE VARIATION</p><h3>{selected.name}</h3><p className="movement-helper">{selected.equipment} · {selected.muscle.replaceAll('_',' ')} · {selected.unilateral?'Unilateral':'Bilateral'}</p>
  <label className="movement-gym">Movement family<select value={familyId} disabled={Boolean(requiredFamilyId)} onChange={e=>setFamilyId(e.target.value)}><option value="">Create equipment-neutral family</option>{eligible.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
  {!familyId&&<label className="movement-gym">Movement family name<input value={newName} maxLength={80} placeholder="e.g. Incline Chest Press" onChange={e=>setNewName(e.target.value)}/><small>What movement are you training? Equipment belongs in the variation, not the family name.</small></label>}
  <p className="movement-helper">Variation: <b>{selected.variation}</b>{duplicate?' · Already in your library':''}</p>
  {selected.source==='fovyn'&&<p className="movement-helper">Confirm this machine actually uses the listed loading and arm configuration. Brand names alone do not determine the machine type.</p>}
  {selected.machineAttributes?.loading!=='unspecified'&&selected.machineAttributes&&<p className="movement-helper">Record weight {referenceWeightConvention(selected.equipment,selected.unilateral,selected.machineAttributes)==='per_side'?'per side':'as the total external load'} for this variation. Existing exercises retain their own load convention.</p>}
  <label className="movement-gym">Gym availability<select value={gymId} onChange={e=>{setGymId(e.target.value);if(!e.target.value)setPreferred(false)}}><option value="">Personal library only</option>{gyms.map(g=><option key={g.id} value={g.id}>{g.name}{g.id===initialGymId?' (current)':''}</option>)}</select></label>
  {gymId&&<label className="save-gym-preference"><input type="checkbox" checked={preferred} onChange={e=>setPreferred(e.target.checked)}/> Mark preferred at this gym</label>}
  {selected.instructions.length>0&&<details className="custom-variation"><summary>Reference instructions</summary><ol>{selected.instructions.map((step,i)=><li key={i}>{step}</li>)}</ol><small>General technique information, not personalised medical advice.</small></details>}
  <p className="movement-helper">Source: {selected.source==='fovyn'?referenceSourceLabel(selected):<><a href={selected.sourceUrl} target="_blank" rel="noreferrer">{referenceSourceLabel(selected)}</a> · {selected.license}</>}</p>
  {error&&<p className="workout-error" role="alert">{error}</p>}
  <button type="button" className="save-record" disabled={saving||(!familyId&&!newName.trim())||Boolean(duplicate?.archived_at)} onClick={save}><Plus/>{saving?'Saving…':duplicate?'Use existing variation':'Add variation'}</button>
  {duplicate?.archived_at&&<p className="workout-error">Restore the archived exercise from your library first.</p>}
 </section>;
 return <section className="movement-picker unified-exercise-picker">{!renderPersonal&&<><button type="button" className="movement-back" onClick={onBack}><ArrowLeft/> My movements</button><p className="eyebrow">REFERENCE CATALOGUE</p><h3>Find exercise variations</h3></>}<p className="movement-helper">{renderPersonal?'Search your exercises and the reference catalogue together.':'Search the online Kinetic catalogue. Only selected exercises enter your own library.'}</p><label className="movement-search"><Search/><input autoFocus aria-label="Search exercises" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void search()}}} placeholder="Incline machine, lat pulldown…"/></label>
  {renderPersonal?.(query)}
  {renderPersonal&&<h4>Reference catalogue</h4>}
  {renderPersonal&&query.trim().length<2&&<p className="movement-helper">Enter at least two characters to find reference exercises.</p>}
  <button type="button" className="soft-button" disabled={loading||query.trim().length<2} onClick={()=>void search()}>{loading?'Searching…':renderPersonal?'Search online catalogue':'Search catalogue'}</button>
  {offline&&searched&&!loading&&<p className="movement-helper">Showing licensed local reference index and Fovyn equipment choices{renderPersonal?'.':' (online results unavailable or no exact match).'}</p>}
  {error&&<p className="workout-error" role="alert">{error}</p>}
  {!loading&&<div className="movement-family-results">{shownItems.map(item=><button key={item.source+'-'+item.id} type="button" disabled={!contextReady} onClick={()=>choose(item)}><span><b>{item.familyHint??'Choose movement family'} → {item.variation}</b><small>{item.name} · {item.equipment} · {item.muscle} · {referenceSourceLabel(item)}</small></span></button>)}</div>}
  {searched&&!loading&&!error&&!shownItems.length&&<p className="ui-empty">No reference matches. Try a different name or create a manual variation.</p>}
  {onManual&&<button type="button" className="soft-button" onClick={()=>onManual(query)}><Plus/> Create manual variation</button>}
 </section>;
}
