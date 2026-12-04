import { useEffect, useState } from "react";
import AllLogModule from "./AllLogModule";
import ActivityModule from "./ActivityModule";
import AlcoholModule from "./AlcoholModule";
import HabitsModule from "./HabitsModule";
import HobbiesModule from "./HobbiesModule";
import MetricsModule from "./MetricsModule";
import MoneyModule from "./MoneyModule";
import NotesModule from "./NotesModule";
import NutritionModule from "./NutritionModule";
import RecoveryModule from "./RecoveryModule";
import RoutinesModule from "./RoutinesModule";
import SleepModule from "./SleepModule";
import SocialModule from "./SocialModule";
import TrackModule from "./TrackModule";
import WorkoutModule from "./WorkoutModule";
import LogShell, { type LogView } from "./LogShell";
import TrainingHistorySheet from './TrainingHistorySheet';
import type {HistoryItem} from './historyRepository';
import type {Tracker} from './trackerRepository';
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
  useEffect(() => {
    if (quickLogSignal > 0) {
      setView("all");
      setQuery("");
    }
  }, [quickLogSignal]);
  const currentTarget=historyTarget??editTarget;
  const editId = currentTarget?.view === view ? currentTarget.id : undefined;
  function openHistory(item:HistoryItem){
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
    if(tracker.module==='training'){setWorkout(true);return;}
    const next=(tracker.module==='medication'?'recovery':tracker.module) as LogView;
    setHistoryTarget(undefined);setView(next);setQuery(tracker.name);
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
        manage={() => setView("manage")}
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
        manage={() => setView("manage")}
      />
    ) : view === "alcohol" ? (
      <AlcoholModule
        query={query}
        initialEntryId={editId}
        manage={() => setView("manage")}
      />
    ) : view === "sleep" ? (
      <SleepModule query={query} initialEntryId={editId} />
    ) : view === "recovery" ? (
      <RecoveryModule
        query={query}
        initialEntryId={editId}
        manage={() => setView("manage")}
      />
    ) : view === "notes" ? (
      <NotesModule query={query} initialEntryId={editId} />
    ) : (
      <div className="manage-shell">
        <TrackModule
          onFirstSetupComplete={onFirstSetupComplete}
          onRoutines={() => setView("routines")}
          onMakeGoal={onMakeGoal}
        />
      </div>
    );
  return (
    <>
      <LogShell
        view={view}
        select={(next) => {
          setView(next);
          setHistoryTarget(undefined);
          setQuery("");
        }}
        openTraining={() => setWorkout(true)}
        query={query}
        setQuery={setQuery}
      >
        {view === "all" ? (
          <AllLogModule
            manage={() => setView("manage")}
            query={query}
            quickLogSignal={quickLogSignal}
            openRecord={openHistory}
            openTrackerSource={openTrackerSource}
            openReading={openReading}
            openWeekly={openWeekly}
            openTraining={()=>setWorkout(true)}
          />
        ) : (
          <div key={`${view}:${editId??''}`}>{content}</div>
        )}
      </LogShell>
      {workout && (
        <WorkoutModule
          close={() => setWorkout(false)}
          onSaved={() => setWorkout(false)}
        />
      )}
      {trainingRecord&&<TrainingHistorySheet id={trainingRecord} close={()=>setTrainingRecord(undefined)} saved={()=>setTrainingRecord(undefined)}/>}
    </>
  );
}
