import {getSetPersonalBest,type StrengthSet,type StrengthPBEvent} from './strengthDomain';
import type {Exercise,SetPerformance} from './trainingEngine';

export type LiveStrengthSet=SetPerformance&{edited?:boolean};
type LiveExercise={exercise:Exercise;sets:LiveStrengthSet[];sideSets?:{left:LiveStrengthSet[];right:LiveStrengthSet[]}};
type LiveContext={date:string;gymId?:string;gymName?:string};

// The existing logger pre-fills suggested targets, so only edited rows get a
// provisional badge. Persisted results are subsequently calculated from the DB.
export function liveWorkoutBests(items:LiveExercise[],history:StrengthSet[],context:LiveContext){
  const candidates=new Map<string,StrengthPBEvent>();
  const processed:StrengthSet[]=[];
  const nextSetNumber=new Map<string,number>();
  const sessionId=`~draft:${context.date}`;
  items.forEach((item,itemIndex)=>{
    const exerciseId=item.exercise.profileId;
    if(!exerciseId)return;
    const rows=item.sideSets?(['left','right'] as const).flatMap(side=>item.sideSets![side].map((set,index)=>({set,index,side}))):item.sets.map((set,index)=>({set,index,side:'main' as const}));
    rows.forEach(({set,index,side})=>{
      if(!set.edited)return;
      const id=liveSetKey(itemIndex,index,side);
      const setNumber=(nextSetNumber.get(exerciseId)??0)+1;
      nextSetNumber.set(exerciseId,setNumber);
      const current:StrengthSet={
        id:`${sessionId}:${id}`,exerciseId,exerciseName:item.exercise.exerciseName,
        sessionId,date:context.date,weightKg:set.kg.trim()===''?null:Number(set.kg),
        reps:set.value,completed:true,measurementType:item.exercise.trackingType,
        weightConvention:item.exercise.weightConvention??(item.exercise.resistanceType==='assisted_bodyweight'?'bodyweight_assistance':item.exercise.resistanceType==='bodyweight'?'bodyweight_only':null),gymId:context.gymId,gymName:context.gymName,
        familyId:item.exercise.movementFamilyId,familyName:item.exercise.familyName,
        variationLabel:item.exercise.variationLabel,setNumber,side:side==='main'?null:side,
      };
      const event=getSetPersonalBest(current,[...history,...processed]);
      if(event)candidates.set(id,event);
      processed.push(current);
    });
  });
  return candidates;
}

export function liveSetKey(itemIndex:number,setIndex:number,side:'main'|'left'|'right'='main'){
  return `${itemIndex}:${side}:${setIndex}`;
}

// A successful save returns the real session ID; only a freshly loaded,
// persisted record can be called a confirmed PB in the completion summary.
export function savedWorkoutBestNames(history:StrengthSet[],sessionId:string){
  const names=new Set<string>();
  for(const set of history){
    if(set.sessionId!==sessionId)continue;
    if(getSetPersonalBest(set,history.filter(other=>other.id!==set.id)))names.add(set.exerciseName);
  }
  return [...names];
}
