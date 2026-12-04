import { useEffect, useState } from "react";
import {
  Archive,
  Check,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import {
  createHabit,
  loadHabits,
  recordHabit,
  setHabitLifecycle,
  undoHabit,
  type Habit,
  type HabitInput,
  type HabitStatus,
} from "./habitsRepository";
import type { AreaRow, SubcategoryRow } from "./goalsRepository";
import { dateWeekday, shiftDateKey, watchFovynDay } from "./fovynDate";
import { formatDisplayLabel } from "./displayLabels";
import { DialogLayer, LogDatePicker, LogViewSelector, type LogViewSelection } from "./ui";
import {
  FunctionalIcon,
  FunctionalIconPicker,
  suggestFunctionalIcon,
  type FunctionalIconKey,
} from "./functionalIcons";
function Editor({
  areas,
  subcategories,
  close,
  saved,
}: {
  areas: AreaRow[];
  subcategories: SubcategoryRow[];
  close: () => void;
  saved: () => void;
}) {
  const [name, setName] = useState(""),
    [iconKey, setIconKey] = useState<FunctionalIconKey>("habit"),
    [iconTouched, setIconTouched] = useState(false),
    [description, setDescription] = useState(""),
    [direction, setDirection] = useState<HabitInput["direction"]>("build"),
    [tracking, setTracking] = useState<HabitInput["trackingType"]>("check"),
    [target, setTarget] = useState(""),
    [unit, setUnit] = useState(""),
    [negotiability, setNegotiability] =
      useState<HabitInput["negotiability"]>("negotiable"),
    [area, setArea] = useState("health"),
    [subcategory, setSubcategory] = useState(""),
    [frequency, setFrequency] = useState<HabitInput["frequency"]>("daily"),
    [days, setDays] = useState([1, 2, 3, 4, 5]),
    [times, setTimes] = useState(""),
    [endsOn, setEndsOn] = useState(""),
    [error, setError] = useState("");
  const input: HabitInput = {
    name,
    iconKey,
    description,
    direction,
    trackingType: tracking,
    targetValue: tracking === "check" ? 1 : Number(target),
    unit: tracking === "check" ? undefined : unit,
    negotiability,
    areaKey: area,
    subcategoryId: subcategory || undefined,
    frequency,
    days,
    timesPerWeek: Number(times),
    endsOn: endsOn || undefined,
  };
  return (
    <DialogLayer title="Add habit" close={close} dismissOnBackdrop>
      <section
        className="habit-v1-editor"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button className="sheet-close" onClick={close} aria-label="Close">
          <X />
        </button>
        <p className="eyebrow">+ ADD HABIT</p>
        <h2>Build a repeatable rhythm.</h2>
        <div className="habit-form">
          <label className="wide">
            Name
            <input
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!iconTouched)
                  setIconKey(suggestFunctionalIcon(e.target.value, "habits"));
              }}
            />
          </label>
          <label className="wide">
            Description
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label>
            Direction
            <select
              value={direction}
              onChange={(e) =>
                setDirection(e.target.value as HabitInput["direction"])
              }
            >
              <option value="build">Build something</option>
              <option value="avoid">Avoid something</option>
            </select>
          </label>
          <label>
            Commitment
            <select
              value={negotiability}
              onChange={(e) =>
                setNegotiability(e.target.value as HabitInput["negotiability"])
              }
            >
              <option value="negotiable">Negotiable</option>
              <option value="non_negotiable">Non-negotiable</option>
            </select>
          </label>
          <label>
            Tracking
            <select
              value={tracking}
              onChange={(e) =>
                setTracking(e.target.value as HabitInput["trackingType"])
              }
            >
              <option value="check">Simple check</option>
              <option value="count">Count</option>
              <option value="duration">Duration</option>
            </select>
          </label>
          {tracking !== "check" && (
            <>
              <label>
                Target
                <input
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="any"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                />
              </label>
              <label>
                Unit
                <input value={unit} onChange={(e) => setUnit(e.target.value)} />
              </label>
            </>
          )}
          <label>
            Area
            <select
              value={area}
              onChange={(e) => {
                setArea(e.target.value);
                setSubcategory("");
              }}
            >
              {areas.map((a) => (
                <option value={a.key} key={a.key}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Subcategory
            <select
              value={subcategory}
              onChange={(e) => setSubcategory(e.target.value)}
            >
              <option value="">None</option>
              {subcategories
                .filter((s) => s.area_key === area)
                .map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
          <FunctionalIconPicker
            value={iconKey}
            onChange={(value) => {
              setIconKey(value);
              setIconTouched(true);
            }}
          />
          <label>
            Schedule
            <select
              value={frequency}
              onChange={(e) =>
                setFrequency(e.target.value as HabitInput["frequency"])
              }
            >
              <option value="daily">Daily</option>
              <option value="specific_days">Specific days</option>
              <option value="times_per_week">Times per week</option>
            </select>
          </label>
          {frequency === "times_per_week" && (
            <label>
              Times weekly
              <input
                type="number"
                inputMode="decimal"
                min="1"
                max="7"
                value={times}
                onChange={(e) => setTimes(e.target.value)}
              />
            </label>
          )}
          <label>
            Temporary end date
            <input
              type="date"
              value={endsOn}
              onChange={(e) => setEndsOn(e.target.value)}
            />
          </label>
        </div>
        {frequency === "specific_days" && (
          <div className="tracker-days">
            {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
              <button
                className={days.includes(i) ? "active" : ""}
                onClick={() =>
                  setDays(
                    days.includes(i)
                      ? days.filter((x) => x !== i)
                      : [...days, i],
                  )
                }
                key={i}
              >
                {d}
              </button>
            ))}
          </div>
        )}
        {error && <p className="goal-error" role="alert">{error}</p>}
        <button
          className="save-record"
          disabled={
            !name.trim() ||
            (tracking !== "check" && (!unit.trim() || target === "")) ||
            (frequency === "times_per_week" && times === "")
          }
          onClick={async () => {
            try {
              await createHabit(input);
              saved();
            } catch (e) {
              setError(
                e instanceof Error ? e.message : "Unable to create habit",
              );
            }
          }}
        >
          Add habit
        </button>
      </section>
    </DialogLayer>
  );
}
function Record({
  habit,
  date,
  today,
  close,
  saved,
  selectDate,
}: {
  habit: Habit;
  date: string;
  today: string;
  close: () => void;
  saved: () => void;
  selectDate: (date: string) => void;
}) {
  const [status, setStatus] = useState<HabitStatus>(
      habit.today?.status ?? "complete",
    ),
    [value, setValue] = useState(
      String(habit.today?.value ?? habit.target_value),
    ),
    [note, setNote] = useState(habit.today?.note ?? ""),
    [error, setError] = useState("");
  const label =
    date === today
      ? "TODAY"
      : date === shiftDateKey(today, -1)
        ? "YESTERDAY"
        : date;
  return (
    <DialogLayer title={`Log ${habit.name}`} close={close} dismissOnBackdrop>
      <section
        className="habit-record-sheet"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button className="sheet-close" onClick={close} aria-label="Close">
          <X />
        </button>
        <p className="eyebrow">{label}</p>
        <h2>{habit.name}</h2>
        <LogDatePicker
          selectedDate={date}
          today={today}
          minDate={shiftDateKey(today, -7)}
          maxDate={today}
          existingDates={habit.recordDates}
          onSelect={selectDate}
        />
        <div className="habit-statuses">
          <button
            className={status === "complete" ? "active" : ""}
            onClick={() => setStatus("complete")}
          >
            <Check /> Done
          </button>
          <button
            className={status === "failed" ? "active failed" : ""}
            onClick={() => setStatus("failed")}
          >
            <X /> Missed
          </button>
          <button
            className={status === "skipped" ? "active skipped" : ""}
            onClick={() => setStatus("skipped")}
          >
            <Minus /> N/A
          </button>
        </div>
        {habit.tracking_type !== "check" && (
          <label>
            Value
            <input
              type="number"
              inputMode="decimal"
              step="any"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />{" "}
            {habit.unit}
          </label>
        )}
        <label>
          Optional note
          <textarea value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && <p className="goal-error" role="alert">{error}</p>}
        <button
          className="save-record"
          onClick={async () => {
            try {
              await recordHabit(
                habit,
                status,
                habit.tracking_type === "check" ? null : Number(value),
                note,
                date,
              );
              saved();
            } catch (e) {
              setError(e instanceof Error ? e.message : "Unable to record");
            }
          }}
        >
          Save {label.toLowerCase()}
        </button>
      </section>
    </DialogLayer>
  );
}
export default function HabitsModule({ query = "",initialEntryId,initialHabitId,initialDate }: { query?: string;initialEntryId?:string;initialHabitId?:string;initialDate?:string }) {
  const [habits, setHabits] = useState<Habit[]>([]),
    [areas, setAreas] = useState<AreaRow[]>([]),
    [subcategories, setSubcategories] = useState<SubcategoryRow[]>([]),
    [creating, setCreating] = useState(false),
    [recording, setRecording] = useState<Habit>(),
    [view, setView] = useState<LogViewSelection>("today"),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [timezone, setTimezone] = useState("UTC"),
    [today, setToday] = useState(""),
    [selected, setSelected] = useState<string | null>(null);
  const load = async (date = initialDate??selected ?? undefined) => {
    setLoading(true);
    try {
      const x = await loadHabits(date);
      setHabits(x.habits);
      setAreas(x.areas);
      setSubcategories(x.subcategories);
      setTimezone(x.timezone);
      if (!selected) setToday(x.today);
      if(initialDate)setSelected(initialDate===x.today?null:initialDate);
      if(initialEntryId)setRecording(x.habits.find(habit=>habit.today?.id===initialEntryId));
      else if(initialHabitId)setRecording(x.habits.find(habit=>habit.id===initialHabitId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load habits");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);
  useEffect(
    () =>
      today
        ? watchFovynDay(timezone, today, (next) => {
            setToday(next);
            if (view === "today")
              loadHabits(next).then((x) => {
                setHabits(x.habits);
                setAreas(x.areas);
                setSubcategories(x.subcategories);
              });
          })
        : undefined,
    [timezone, today, view],
  );
  const choose = async (next: LogViewSelection, picked?: string) => {
    if (next === "date" && picked === today) next = "today";
    setView(next);
    setRecording(undefined);
    if (next === "paused" || next === "archived") return;
    const nextDate =
      next === "today"
        ? today
        : next === "yesterday"
          ? shiftDateKey(today, -1)
          : (picked ?? today);
    setSelected(next === "today" ? null : nextDate);
    setLoading(true);
    try {
      const x = await loadHabits(nextDate);
      setHabits(x.habits);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load habits");
    } finally {
      setLoading(false);
    }
  };
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load(selected ?? today);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update habit");
    }
  };
  const dated = view === "today" || view === "yesterday" || view === "date",
    visible = habits
      .filter((h) => h.name.toLowerCase().includes(query.trim().toLowerCase()))
      .filter((h) =>
        dated
          ? h.active && !h.archived_at
          : view === "paused"
            ? !h.active && !h.archived_at
            : Boolean(h.archived_at),
      ),
    date = selected ?? today,
    isExpected = (h: Habit) =>
      h.schedule?.frequency_type === "daily" ||
      h.schedule?.frequency_type === "times_per_week" ||
      (h.schedule?.frequency_type === "specific_days" &&
        h.schedule.days_of_week.includes(dateWeekday(date)));
  if (loading)
    return <div className="page-wrap tracker-loading">Loading habits…</div>;
  return (
    <div className="page-wrap habits-v1">
      <header className="page-head">
        <div>
          <p className="eyebrow">HABITS</p>
          <h1>Habits</h1>
        </div>
        <button className="soft-button" onClick={() => setCreating(true)}>
          <Plus /> Add habit
        </button>
      </header>
      {error && <p className="goal-error" role="alert">{error}</p>}
      <LogViewSelector
        value={view}
        selectedDate={view === "date" ? date : undefined}
        minDate={shiftDateKey(today, -7)}
        maxDate={today}
        onChange={choose}
      />
      <div className="habit-v1-list">
        {visible.map((h) => (
          <article
            key={h.id}
            className={h.today ? `state-${h.today.status}` : "state-missing"}
            onClick={() => dated && setRecording(h)}
          >
            <span className="habit-state">
              <FunctionalIcon iconKey={h.icon_key} size="small" />
              {h.today?.status === "complete" ? (
                <Check />
              ) : h.today?.status === "failed" ? (
                <X />
              ) : h.today?.status === "skipped" ? (
                <Minus />
              ) : null}
            </span>
            <div>
              <small>
                {areas.find((a) => a.key === h.area_key)?.name} ·{" "}
                {formatDisplayLabel(h.negotiability)} ·{" "}
                {isExpected(h) ? "Expected" : "Available"}
              </small>
              <h2>{h.name}</h2>
              <p>
                {h.today
                  ? h.today.status === "skipped"
                    ? "Not applicable"
                    : `${formatDisplayLabel(h.today.status)}${h.today.note ? ` · ${h.today.note}` : ""}`
                  : "No entry yet · unresolved"}{" "}
                · {formatDisplayLabel(h.schedule?.frequency_type)}
              </p>
            </div>
            <div className="habit-life" onClick={(e) => e.stopPropagation()}>
              {view === "today" && (
                <button
                  onClick={() => act(() => setHabitLifecycle(h, "paused"))}
                >
                  <Pause /> Pause
                </button>
              )}
              {view === "paused" && (
                <button
                  onClick={() => act(() => setHabitLifecycle(h, "active"))}
                >
                  <Play /> Resume
                </button>
              )}
              {view === "today" && (
                <button
                  onClick={() => act(() => setHabitLifecycle(h, "archived"))}
                >
                  <Archive /> Archive
                </button>
              )}
              {h.today && dated && (
                <button onClick={() => act(() => undoHabit(h))}>
                  <RotateCcw /> Undo
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {creating && (
        <Editor
          areas={areas}
          subcategories={subcategories}
          close={() => setCreating(false)}
          saved={() => {
            setCreating(false);
            load();
          }}
        />
      )}
      {recording && (
        <Record
          key={`${recording.id}-${date}`}
          habit={recording}
          date={date}
          today={today}
          close={() => setRecording(undefined)}
          selectDate={async (nextDate) => {
            setSelected(nextDate === today ? null : nextDate);
            const result = await loadHabits(nextDate);
            setHabits(result.habits);
            setRecording(
              result.habits.find((item) => item.id === recording.id),
            );
          }}
          saved={() => {
            setRecording(undefined);
            load(date);
          }}
        />
      )}
    </div>
  );
}
