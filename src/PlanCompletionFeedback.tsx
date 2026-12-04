import type {PlanCompletion,PlanReference} from './planningCompletion';

/** Used only after the source record has been confirmed saved. Choices/tap
 * retries affect the schedule link alone, never the original source row. */
export function PlanCompletionFeedback({busy,completion,choose,retry}:{busy:boolean;completion?:PlanCompletion;choose:(reference:PlanReference)=>void;retry:()=>void}){
 if(busy)return <p role="status">Updating your plan…</p>;
 if(!completion||completion.kind==='none')return null;
 if(completion.kind==='linked')return <p role="status">✓ Planned activity completed: {completion.occurrence.activity.label}</p>;
 if(completion.kind==='unavailable')return <div><p role="status">{completion.reason}</p><button type="button" onClick={retry}>Retry plan link only</button></div>;
 return <div><p>{completion.reason}</p>{completion.candidates.map(item=><button key={item.key} type="button" onClick={()=>choose({key:item.key})}>Link {item.activity.label}{item.startTime?` · ${item.startTime}`:' · Anytime'} · {item.activity.amount} {item.activity.unit}</button>)}</div>;
}
