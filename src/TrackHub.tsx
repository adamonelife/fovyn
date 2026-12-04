import { useEffect, useState } from "react";
import {AllLogModule,ActivityModule,AlcoholModule,HabitsModule,HobbiesModule,MetricsModule,MoneyModule,NotesModule,NutritionModule,RecoveryModule,RoutinesModule,SleepModule,SocialModule,TrackModule,WorkoutModule,TrainingHistorySheet,RouteBoundary} from './lazyRoutes';
import LogShell, { type LogView } from "./LogShell";
import type {HistoryItem} from './historyRepository';
import type {Tracker} from './trackerRepository';
import type {ModulePage} from './v24Navigation';
export type LogEditTarget = { view: LogView; id: string; date: string };

export default function TrackHub({
  onFirstSetupComplete,
  initialView = "all",
  quickLogSignal = 0,
  openTrainingSignal = 0,
  editTarget,
  initialQuery = "",
  initialHabitId,
  onMakeGoal,
  openReading,
  openWeekly,
  initialTrainingId,
  section='Log',selectView,openTraining,openHistory:openSourceRecord,onQuickLogHandled,openCapture,
}: {
  onFirstSetupComplete?: () => Promise<void> | void;
  initialView?: LogView;
  quickLogSignal?: number;
  openTrainingSignal?: number;
  editTarget?: LogEditTarget;
  initialQuery?: string;
  initialHabitId?: string;
  onMakeGoal?: (trackerId: string) => void;
  ownerId?:string;
  isTest?:boolean;
  openReading?:(entryId?:string,date?:string)=>void;
  openWeekly?:(entryId?:string,date?:string)=>void;
  initialTrainingId?:string;
  section?:ModulePage;
  selectView?:(view:LogView,target?:LogEditTarget,query?:string)=>void;
  openTraining?:()=>void;
  openHistory?:(item:HistoryItem)=>void;
  onQuickLogHandled?:()=>void;
  openCapture?:()=>void;
} = {}) {
  const [view, setView] = useState<LogView>(
    onFirstSetupComplete ? "manage" : (editTarget?.view ?? initialView),
  );
  const [workout, setWorkout] = useState(openTrainingSignal>0);
  const [trainingRecord,setTrainingRecord]=useState<string|undefined>(initialTrainingId);
  useEffect(()=>{if(initialTrainingId)setTrainingRecord(initialTrainingId)},[initialTrainingId]);
  const [historyTarget,setHistoryTarget]=useState<LogEditTarget>();
  useEffect(()=>{if(openTrainingSignal>0)setWorkout(true)},[openTrainingSignal]);
  const [query, setQuery] = useState(initialQuery);
  const [pickerSignal,setPickerSignal]=useState(0);
  useEffect(() => {
    if (quickLogSignal > 0) {
      setView("all");
      setQuery("");
    }
  }, [quickLogSignal]);
  const currentTarget=historyTarget??editTarget;
  const editId = currentTarget?.view === view ? currentTarget.id : undefined;
  const chooseView=(next:LogView,target?:LogEditTarget,q='')=>{
    if(selectView){selectView(next,target,q);return;}
    setView(next);setHistoryTarget(target);setQuery(q);
  };
  const startWorkout=()=>openTraining?openTraining():setWorkout(true);
  function openHistory(item:HistoryItem){
    if(openSourceRecord){openSourceRecord(item);return;}
    const date=item.dateKey??item.occurredAt.slice(0,10);
    if(item.kind==='training'){setTrainingRecord(item.id);return;}
    if(item.kind==='reading'){openReading?.(item.source==='weekly_activity_entries'?item.id:undefined,date);return;}
    if(item.kind==='weekly'){openWeekly?.(item.id,date);return;}
    if(item.kind==='health'){if(item.source==='health_sleep_sessions'){setHistoryTarget({view:'sleep',id:item.id,date});setView('sleep');setQuery('')}else openWeekly?.(undefined,date);return;}
    const next=(item.logView==='medication'?'recovery':item.logView??'metrics') as LogView;
    setHistoryTarget({view:next,id:item.id,date});setView(next);setQuery('');
  }
  function openTrackerSource(tracker:Tracker){
    if(tracker.name.trim().toLowerCase()==='reading'){openReading?.();return;}
    if(tracker.module==='training'){startWorkout();return;}
    const next=(tracker.module==='medication'?'recovery':tracker.module) as LogView;
    chooseView(next,undefined,tracker.name);
  }
  const content =
    view === "habits" ? (
      <HabitsModule
        query={query}
        initialEntryId={editId}
        initialHabitId={initialHabitId}
        initialDate={currentTarget?.date}
      />
    ) : view === "routines" ? (
      <RoutinesModule query={query} />
    ) : view === "metrics" ? (
      <MetricsModule query={query} initialEntryId={editId} />
    ) : view === "activity" ? (
      <ActivityModule
        query={query}
        initialEntryId={editId}
        manage={() => chooseView("manage")}
      />
    ) : view === "nutrition" ? (
      <NutritionModule query={query} initialEntryId={editId} />
    ) : view === "money" ? (
      <MoneyModule query={query} initialEntryId={editId} />
    ) : view === "hobbies" ? (
      <HobbiesModule query={query} initialEntryId={editId} />
    ) : view === "social" ? (
      <SocialModule
        query={query}
        initialEntryId={editId}
        manage={() => chooseView("manage")}
      />
    ) : view === "alcohol" ? (
      <AlcoholModule
        query={query}
        initialEntryId={editId}
        manage={() => chooseView("manage")}
      />
    ) : view === "sleep" ? (
      <SleepModule query={query} initialEntryId={editId} />
    ) : view === "recovery" ? (
      <RecoveryModule
        query={query}
        initialEntryId={editId}
        manage={() => chooseView("manage")}
      />
    ) : view === "notes" ? (
      <NotesModule query={query} initialEntryId={editId} />
    ) : (
      <div className="manage-shell">
        <TrackModule
          onFirstSetupComplete={onFirstSetupComplete}
          onRoutines={() => chooseView("routines")}
          onMakeGoal={onMakeGoal}
        />
      </div>
    );
  return (
    <>
      <LogShell
        view={view}
        section={section}
        select={chooseView}
        openPicker={openCapture??(()=>setPickerSignal(value=>value+1))}
        query={query}
        setQuery={setQuery}
      >
        <RouteBoundary routeKey={view}>{view === "all" ? (
          <AllLogModule
            manage={() => chooseView("manage")}
            query={query}
            quickLogSignal={quickLogSignal+pickerSignal}
            onQuickLogHandled={onQuickLogHandled}
            openRecord={openHistory}
            openTrackerSource={openTrackerSource}
            openReading={openReading}
            openWeekly={openWeekly}
            openTraining={startWorkout}
          />
        ) : (
          <div key={`${view}:${editId??''}`}>{content}</div>
        )}</RouteBoundary>
      </LogShell>
      {workout && (
        <RouteBoundary routeKey="workout" close={()=>setWorkout(false)}><WorkoutModule
          close={() => setWorkout(false)}
          onSaved={() => setWorkout(false)}
        /></RouteBoundary>
      )}
      {trainingRecord&&<RouteBoundary routeKey={trainingRecord} close={()=>setTrainingRecord(undefined)}><TrainingHistorySheet id={trainingRecord} close={()=>setTrainingRecord(undefined)} saved={()=>setTrainingRecord(undefined)}/></RouteBoundary>}
    </>
  );
}
