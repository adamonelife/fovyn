import {useEffect,useState,type ReactNode} from 'react';
import {loadGymContext,type GymProfile,type MovementFamily} from './gymRepository';
import {loadExerciseProfiles,type ExerciseProfile} from './exerciseRepository';
import ReferenceExercisePicker from './ReferenceExercisePicker';
import MovementVariationPicker from './MovementVariationPicker';

export default function UnifiedExercisePicker({gymId,requiredFamilyId,renderPersonal,onDone,onClose}:{gymId?:string;requiredFamilyId?:string;renderPersonal:(query:string)=>ReactNode;onDone:(row:ExerciseProfile,existing:boolean)=>void|Promise<void>;onClose:()=>void}){
 const [families,setFamilies]=useState<MovementFamily[]>([]),[gyms,setGyms]=useState<GymProfile[]>([]),[exercises,setExercises]=useState<ExerciseProfile[]>([]),[ready,setReady]=useState(false),[error,setError]=useState(''),[manualQuery,setManualQuery]=useState<string>();
 useEffect(()=>{let current=true;Promise.all([loadGymContext(),loadExerciseProfiles()]).then(([context,profiles])=>{if(current){setFamilies(context.families);setGyms(context.gyms);setExercises(profiles);setReady(true)}}).catch(e=>{if(current)setError(e instanceof Error?e.message:'Unable to load reference exercise settings.')});return()=>{current=false}},[]);
 if(manualQuery!==undefined)return <MovementVariationPicker initialQuery={manualQuery} gymId={gymId} requiredFamilyId={requiredFamilyId} onDone={onDone} onCancel={()=>setManualQuery(undefined)}/>;
 return <>{error&&<p role="alert" className="workout-error">{error}</p>}{!ready&&!error&&<p className="movement-helper" role="status">Loading exercise settings…</p>}<ReferenceExercisePicker initialQuery={manualQuery??''} families={families} gyms={gyms} exercises={exercises} initialGymId={gymId} requiredFamilyId={requiredFamilyId} onDone={onDone} onBack={onClose} renderPersonal={renderPersonal} onManual={setManualQuery} contextReady={ready}/></>;
}
