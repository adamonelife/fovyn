import {buildStrengthAnalytics,type StrengthSet,type StrengthPBEvent} from './strengthDomain';
import type {Exercise,SetPerformance} from './trainingEngine';

export type LiveStrengthSet=SetPerformance&{edited?:boolean};
type LiveExercise={exercise:Exercise;sets:LiveStrengthSet[];sideSets?:{left:LiveStrengthSet[];right:LiveStrengthSet[]}};
type LiveContext={date:string;gymId?:string;gymName?:string};

// The existing logger pre-fills suggested targets, so only edited rows get a
// provisional badge. Persisted results are subsequently calculated from the DB.
export function liveWorkoutBests(items:LiveExercise[],history:StrengthSet[],context:LiveContext){
  const candidates=new Map<string,StrengthPBEvent>();
  const processed:StrengthSet[]=[];
  const draftKeys=new Map<string,string>();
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
      draftKeys.set(current.id,id);
      processed.push(current);
    });
  });
  if(!processed.length)return candidates;
  // Derive qualifying draft and historical results once, for only changed
  // variations, instead of repeatedly deriving all history on each keystroke.
  const variations=new Set(processed.map(set=>set.exerciseId));
  for(const event of buildStrengthAnalytics([...history.filter(set=>variations.has(set.exerciseId)),...processed]).recentPBs){
    const key=draftKeys.get(event.set.id);
    if(key!==undefined)candidates.set(key,event);
  }
  return candidates;
}

export function liveSetKey(itemIndex:number,setIndex:number,side:'main'|'left'|'right'='main'){
  return `${itemIndex}:${side}:${setIndex}`;
}

// A successful save returns the real session ID; only a freshly loaded,
// persisted record can be called a confirmed PB in the completion summary.
export function savedWorkoutBestNames(history:StrengthSet[],sessionId:string){
  return [...new Set(buildStrengthAnalytics(history).recentPBs.filter(event=>event.set.sessionId===sessionId).map(event=>event.set.exerciseName))];
}
