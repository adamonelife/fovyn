import { useEffect, useId, useMemo, useState } from "react";
import './recovery-programmes.css';
import { ChevronLeft, ChevronRight, HeartPulse, Plus, ShieldAlert, X, type LucideIcon } from "lucide-react";
import {
  addMetricRecord,
  occurrenceValue,
  type OccurrenceStatus,
} from "./metricsRepository";
import { formatDisplayLabel } from "./displayLabels";
import {
  correctTrackerCategoryRecord,
  loadTrackerCategory,
  type TrackerCategory,
  type TrackerCategoryData,
  type TrackerCategoryRecord,
} from "./recoveryRepository";
import type { Tracker } from "./trackerRepository";
import { DialogLayer, LogEmptyState, LogItemCard, LogSection } from "./ui";
import {beginRecoveryProgramme,changeRecoveryStage,loadRecoveryHistory,loadRecoveryProgramme,updateRecoveryEnrolment,type RecoveryHistory,type RecoveryProgrammeData} from './recoveryProgrammeRepository';
import ImportedSleepPanel from './ImportedSleepPanel';

const localNow = () => {
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
  return now.toISOString().slice(0, 16);
};
const localNowFor=(date:Date)=>new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
function Recorder({
  tracker,
  record,
  unit,
  statusMode,
  close,
  saved,
}: {
  tracker: Tracker;
  record?: TrackerCategoryRecord;
  unit: string;
  statusMode: boolean;
  close: () => void;
  saved: () => void;
}) {
  const [value, setValue] = useState(String(record?.value ?? "")),
    [status, setStatus] = useState<OccurrenceStatus>(record?.occurrence_status ?? "complete"),
    [occurred, setOccurred] = useState(record ? localNowFor(new Date(record.occurred_at)) : localNow()),
    [note, setNote] = useState(record?.note ?? ""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <DialogLayer title={`${record ? 'Correct' : 'Log'} ${tracker.name}`} close={close} dismissOnBackdrop busy={busy}>
      <section
        className="metric-recorder"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="sheet-close" onClick={close} aria-label="Close recovery logger" disabled={busy}>
          <X />
        </button>
        <p className="eyebrow">{record ? "EDIT" : "LOG"}</p>
        <h2>{tracker.name}</h2>
        {statusMode && (
          <div
            className="occurrence-options"
            role="group"
            aria-label="What happened?"
          >
            {(["complete", "failed", "skipped"] as const).map((item) => (
              <button
                className={status === item ? "active" : ""}
                aria-pressed={status === item}
                onClick={() => setStatus(item)}
                key={item}
              >
                {item === "complete"
                  ? "Done / Taken"
                  : item === "failed"
                    ? "Missed"
                    : "N/A"}
              </button>
            ))}
          </div>
        )}
        {(!statusMode || status === "complete") && (
          <label>
            {statusMode ? "Dose or duration (optional)" : "Value"}
            <div className="metric-value">
              <input
                autoFocus
                type="number"
                min="0"
                inputMode="decimal"
                step="any"
                value={value}
                onChange={(event) => setValue(event.target.value)}
              />
              <span>{unit}</span>
            </div>
          </label>
        )}
        <label>
          When
          <input
            type="datetime-local"
            value={occurred}
            onChange={(event) => setOccurred(event.target.value)}
          />
        </label>
        <label>
          Note (optional)
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        {error && <p className="goal-error" role="alert">{error}</p>}
        <button
          className="save-record"
          disabled={
            busy ||
            (!statusMode && (value === "" || !Number.isFinite(Number(value))))
          }
          onClick={async () => {
            setBusy(true);
            try {
              const amount=statusMode ? occurrenceValue(status, value) : Number(value),occurredAt=new Date(occurred).toISOString(),occurrenceStatus=statusMode ? status : null;
              if(record)await correctTrackerCategoryRecord(record,{value:amount,occurredAt,note,occurrenceStatus});
              else await addMetricRecord(tracker,amount,occurredAt,note,undefined,occurrenceStatus);
              saved();
            } catch (reason) {
              setError(
                reason instanceof Error
                  ? reason.message
                  : "We couldn’t save that entry. Please try again.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Saving…" : record ? "Save changes" : "Log"}
        </button>
      </section>
    </DialogLayer>
  );
}

export function TrackerCategoryModule({
  module,
  label,
  emptyDetail,
  Icon,
  query = "",
  initialEntryId,
  manage,
}: {
  module: TrackerCategory;
  label: string;
  emptyDetail: string;
  Icon: LucideIcon;
  query?: string;
  initialEntryId?: string;
  manage: () => void;
}) {
  const [data, setData] = useState<TrackerCategoryData>({
      trackers: [],
      records: [],
      units: [],
    }),
    [selected, setSelected] = useState<Tracker>(),
    [editing,setEditing]=useState<TrackerCategoryRecord>(),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const load = async (openInitial=false) => {
    setLoading(true);
    try {
      const next=await loadTrackerCategory(module, label);setData(next);if(openInitial&&initialEntryId){const record=next.records.find(item=>item.id===initialEntryId),tracker=record&&next.trackers.find(item=>item.id===record.tracker_id);if(record&&tracker){setSelected(tracker);setEditing(record)}}
      setError("");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : `Unable to load ${label}`,
      );
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load(true);
  }, [initialEntryId,module]);
  const visible = useMemo(
    () =>
      data.trackers.filter((tracker) =>
        tracker.name.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [data.trackers, query],
  );
  const unit = (tracker: Tracker) =>
    data.units.find((candidate) => candidate.key === tracker.unit_key)
      ?.symbol ??
    tracker.custom_unit ??
    "";
  if (loading)
    return <div className="page-wrap tracker-loading">Loading {label}…</div>;
  return (
    <div className="page-wrap recovery-v1">
      {error && <p className="goal-error">{error}</p>}
      <LogSection title="Available to log">
        {visible.map((tracker) => {
          const latest = data.records.find(
            (record) => record.tracker_id === tracker.id,
          );
          return (
            <LogItemCard
              key={tracker.id}
              icon={<Icon />}
              meta={label}
              title={tracker.name}
              detail={
                latest
                  ? `${latest.occurrence_status ? formatDisplayLabel(latest.occurrence_status) : `${latest.value} ${unit(tracker)}`} · ${new Date(latest.occurred_at).toLocaleDateString()}`
                  : `${unit(tracker) || "Value"} · Not logged yet`
              }
              action={<span className="row-log">Log</span>}
              onClick={() => setSelected(tracker)}
            />
          );
        })}
        {!visible.length && (
          <LogEmptyState
            icon={<Icon />}
            title={query ? "No matching item" : "Nothing configured yet"}
            detail={query ? undefined : emptyDetail}
          />
        )}
      </LogSection>
      <button className="log-manage" onClick={manage}>
        <Plus /> Add / Manage
      </button>
      {selected && (
        <Recorder
          tracker={selected}
          record={editing}
          unit={unit(selected)}
          statusMode={module === "medication"}
          close={() => {setSelected(undefined);setEditing(undefined)}}
          saved={() => {
            setSelected(undefined);
            setEditing(undefined);
            load();
          }}
        />
      )}
    </div>
  );
}

export default function RecoveryModule(props: {
  query?: string;
  initialEntryId?: string;
  manage: () => void;
}) {
  const tabId=useId();
  const [view,setView]=useState<'programme'|'items'>(props.initialEntryId?'items':'programme');
  useEffect(()=>{if(props.initialEntryId)setView('items')},[props.initialEntryId]);
  return (
    <>
      <div className="page-wrap recovery-switch" role="tablist" aria-label="Recovery sections" onKeyDown={event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const next=event.key==='Home'?'programme':event.key==='End'?'items':view==='programme'?'items':'programme';setView(next);document.getElementById(`${tabId}-${next}-tab`)?.focus();}}>
        <button role="tab" id={`${tabId}-programme-tab`} aria-controls={`${tabId}-programme-panel`} tabIndex={view==='programme'?0:-1} aria-selected={view==='programme'} className={view==='programme'?'active':''} onClick={()=>setView('programme')}>Programmes</button>
        <button role="tab" id={`${tabId}-items-tab`} aria-controls={`${tabId}-items-panel`} tabIndex={view==='items'?0:-1} aria-selected={view==='items'} className={view==='items'?'active':''} onClick={()=>setView('items')}>Supplements & items</button>
      </div>
      <div role="tabpanel" id={`${tabId}-${view}-panel`} aria-labelledby={`${tabId}-${view}-tab`}>{view==='programme'?<><RecoveryProgrammePanel/><div className="page-wrap"><ImportedSleepPanel/></div></>:<TrackerCategoryModule
        {...props}
        module="medication"
        label="Supplements & Recovery"
        emptyDetail="Add a supplement, medication or recovery item under + Add & Manage."
        Icon={HeartPulse}
      />}</div>
    </>
  );
}

function RecoveryProgrammePanel(){
  const[data,setData]=useState<RecoveryProgrammeData>(),[history,setHistory]=useState<RecoveryHistory>({sessions:[],sides:[]}),[stageId,setStageId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[editingDetails,setEditingDetails]=useState(false),[programmeNotes,setProgrammeNotes]=useState(''),[prescribedBy,setPrescribedBy]=useState('self'),[professionalName,setProfessionalName]=useState('');
  const refresh=async()=>{try{const next=await loadRecoveryProgramme();setData(next);setStageId(next.enrolment?.current_stage_id??next.stages.find(stage=>stage.implemented)?.id??'');setProgrammeNotes(next.enrolment?.notes??'');if(next.enrolment)setHistory(await loadRecoveryHistory(next.enrolment.id));setError('')}catch(reason){setError(reason instanceof Error?reason.message:'Unable to load Recovery programmes')}};
  useEffect(()=>{refresh()},[]);
  if(error)return <div className="page-wrap"><p className="goal-error" role="alert">{error}</p></div>;
  if(!data)return <div className="page-wrap tracker-loading" role="status">Loading Recovery…</div>;
  const stage=data.stages.find(item=>item.id===stageId)??data.stages[0],available=data.exercises[stage.id]??[],currentIndex=data.stages.findIndex(item=>item.id===stage.id),activeStage=data.stages.find(item=>item.id===data.enrolment?.current_stage_id);
  const move=async(direction:-1|1)=>{if(!data.enrolment)return;const next=data.stages[currentIndex+direction];if(!next?.implemented)return;setBusy(true);try{await changeRecoveryStage(data.enrolment,next.id);await refresh()}catch(reason){setError(reason instanceof Error?reason.message:'Unable to change stage')}finally{setBusy(false)}};
  return <div className="page-wrap recovery-programme">
    <header className="recovery-programme-header"><div><p className="eyebrow">RECOVERY PROGRAMME</p><h2>{data.programme.name}</h2><p>{data.programme.description}</p></div><HeartPulse/></header>
    {!data.enrolment&&<section className="recovery-start"><div><h3>Choose this programme</h3><p>Use this structured exercise library only when it is appropriate for you or recommended by a qualified professional.</p></div><button className="save-record" disabled={busy} onClick={async()=>{setBusy(true);try{await beginRecoveryProgramme(data.programme.id,data.stages[0].id);await refresh()}catch(reason){setError(reason instanceof Error?reason.message:'Unable to start programme')}finally{setBusy(false)}}}>{busy?'Starting…':'Start programme'}</button></section>}
    {data.enrolment&&<section className="recovery-stage-progress"><div><small>CURRENT STAGE</small><strong>{activeStage?.stage_number}. {activeStage?.name}</strong><span>Started {new Date(`${data.enrolment.date_started}T12:00:00`).toLocaleDateString()}</span></div><div className="recovery-stage-dots">{data.stages.filter(item=>item.implemented).map(item=><button key={item.id} className={item.id===stage.id?'active':''} onClick={()=>setStageId(item.id)} aria-label={`View stage ${item.stage_number}`}>{item.stage_number}</button>)}</div></section>}
    <section className="recovery-stage-card"><div className="recovery-stage-title"><button disabled={currentIndex===0} onClick={()=>setStageId(data.stages[currentIndex-1]?.id)} aria-label="Previous stage"><ChevronLeft/></button><div><p>STAGE {stage.stage_number}</p><h3>{stage.name}</h3><span>{stage.purpose}</span></div><button disabled={!data.stages[currentIndex+1]?.implemented} onClick={()=>setStageId(data.stages[currentIndex+1]?.id)} aria-label="Next stage"><ChevronRight/></button></div>
      <div className="recovery-exercise-list">{available.map(exercise=><article key={exercise.id}><div><small>{exercise.exercise_types.join(' · ')}</small><h4>{exercise.name}</h4><p>{exercise.default_prescription??'Set your own prescription'}</p></div><div className="recovery-exercise-meta"><span>{exercise.regions.join(' · ')}</span><span>{exercise.equipment.join(' · ')}</span>{exercise.unilateral&&<b>Left + Right</b>}</div>{exercise.stop_criteria&&<p className="recovery-safety"><ShieldAlert/> {exercise.stop_criteria}</p>}</article>)}</div>
    </section>
    {data.enrolment&&stage.id===data.enrolment.current_stage_id&&<div className="recovery-stage-actions"><button className="soft-button" disabled={busy||currentIndex===0} onClick={()=>move(-1)}>Move back a stage</button><button className="save-record" disabled={busy||!data.stages[currentIndex+1]?.implemented} onClick={()=>move(1)}>Progress to next stage</button></div>}
    <aside className="recovery-guidance"><ShieldAlert/><p><strong>Stop the exercise</strong> if you report new or increasing radiating pain, numbness, tingling, sudden strength loss, giving way, spreading symptoms, or a significant symptom increase. Fovyn does not diagnose the cause.</p></aside>
    {data.enrolment&&<section className="recovery-history"><header><div><p className="eyebrow">RECOVERY HISTORY</p><h3>Recent workouts</h3></div><button className="soft-button" onClick={()=>setEditingDetails(!editingDetails)}>{editingDetails?'Close':'Programme details'}</button></header>{editingDetails&&<div className="recovery-programme-details"><label>Recommended by<select value={prescribedBy} onChange={event=>setPrescribedBy(event.target.value)}><option value="self">Self</option><option value="physiotherapist">Physiotherapist</option><option value="doctor">Doctor</option><option value="coach">Coach</option><option value="sports_therapist">Sports Therapist</option><option value="other">Other</option></select></label><label>Professional name (optional)<input value={professionalName} onChange={event=>setProfessionalName(event.target.value)}/></label><label className="wide">Programme notes<textarea value={programmeNotes} onChange={event=>setProgrammeNotes(event.target.value)}/></label><button className="save-record" disabled={busy} onClick={async()=>{setBusy(true);try{await updateRecoveryEnrolment(data.enrolment!.id,{notes:programmeNotes,prescribedBy,professionalName,professionalPrescribed:prescribedBy!=='self'});setEditingDetails(false);await refresh()}catch(reason){setError(reason instanceof Error?reason.message:'Unable to save programme details')}finally{setBusy(false)}}}>Save details</button></div>}{history.sessions.length?<div className="recovery-history-list">{history.sessions.map(session=><article key={session.id}><div><strong>{new Date(`${session.performed_on}T12:00:00`).toLocaleDateString()}</strong><span>{formatDisplayLabel(session.symptom_response??'not_recorded')}</span></div><p>{session.pain_before!=null||session.pain_after!=null?`Pain ${session.pain_before??'—'} → ${session.pain_after??'—'}`:'Pain not recorded'} · {session.stiffness_before!=null||session.stiffness_after!=null?`Stiffness ${session.stiffness_before??'—'} → ${session.stiffness_after??'—'}`:'Stiffness not recorded'}</p>{session.delayed_response&&<small>{formatDisplayLabel(session.delayed_response)}</small>}</article>)}</div>:<LogEmptyState icon={<HeartPulse/>} title="No Recovery workouts yet" detail="Completed Recovery workouts and symptom responses will appear here."/>}{history.sides.length>0&&<div className="recovery-side-summary"><h4>Side-to-side records</h4><p>{history.sides.filter(item=>item.side==='left').length} Left · {history.sides.filter(item=>item.side==='right').length} Right</p><small>Objective records only; Fovyn does not diagnose differences.</small></div>}</section>}
  </div>;
}
