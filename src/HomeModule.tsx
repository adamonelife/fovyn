import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Check,
  ChevronRight,
  Leaf,
  Plus,
  Target,
  X,
  BookOpen,
  Dumbbell,
  Footprints,
  Moon,
  Utensils,
  UserRound,
} from "lucide-react";
import {
  completeOnboarding,
  expectedToday,
  loadHome,
  loadTodaySummary,
  saveRoundup,
  type HabitResolution,
  type HomeData,
} from "./homeRepository";
import { fovynDateKey, watchFovynDay } from "./fovynDate";
import { FunctionalIcon } from "./functionalIcons";
import TodayPlanning from "./TodayPlanning";
import { ForestHero, RouteBoundary, schedulePinnedRoutePreload } from "./lazyRoutes";
import {DialogLayer} from './ui';
import { activePresentation as productPresentation } from "./adam/presentation";
import {subscribeActivityChanges} from './activityInvalidation';
const climateLabel = (value: string) => value[0].toUpperCase() + value.slice(1);
function Onboarding({
  choose,
}: {
  choose: (destination: "Goals" | "Log") => void;
}) {
  const [choice, setChoice] = useState<"Goals" | "Log">();
  return (
    <section className="onboarding v24-onboarding">
      <div className="v24-brand-lockup v24-brand-full"><img src="/brand/forbair-mark.png" alt=""/><div><span className="v24-wordmark">Fovyn</span><small>Grow More Good Days.</small></div></div>
      <p className="eyebrow">WELCOME TO FOVYN</p>
      <h1>Make your first good day count.</h1>
      <div>
        <button
          className={choice === "Goals" ? "active" : ""}
          onClick={() => setChoice("Goals")}
        >
          <Target />
          <b>Create a Goal</b>
          <small>
            Choose something to work towards.
          </small>
        </button>
        <button
          className={choice === "Log" ? "active" : ""}
          onClick={() => setChoice("Log")}
        >
          <Activity />
          <b>Log Something</b>
          <small>
            Configure or record the first real thing you want Fovyn to remember.
          </small>
        </button>
      </div>
      <button
        className="onboarding-next"
        disabled={!choice}
        onClick={() => choice && choose(choice)}
      >
        Continue <ChevronRight />
      </button>
    </section>
  );
}
function Roundup({
  date,
  items,
  close,
  saved,
}: {
  date: string;
  items: HomeData["unresolvedHabits"];
  close: () => void;
  saved: () => void;
}) {
  const [mood, setMood] = useState<"bad" | "ok" | "great">("ok"),
    [note, setNote] = useState(""),
    [resolutions, setResolutions] = useState<Record<string, HabitResolution>>(
      {},
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const resolve = (
    habitId: string,
    status: HabitResolution["status"],
    value: number | null = null,
  ) =>
    setResolutions({ ...resolutions, [habitId]: { habitId, status, value } });
  return (
    <DialogLayer title="Finish yesterday" className="sheet-shade" close={close} dismissOnBackdrop busy={busy}>
      <section
        className="roundup-sheet"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button className="sheet-close" onClick={close} aria-label="Close">
          <X />
        </button>
        <p className="eyebrow">
          FINISH{" "}
          {new Date(`${date}T12:00:00`)
            .toLocaleDateString(undefined, { weekday: "long" })
            .toUpperCase()}
        </p>
        <h2>How was that day?</h2>
        <div className="day-options">
          {(["bad", "ok", "great"] as const).map((value) => (
            <button
              className={mood === value ? "active" : ""}
              onClick={() => setMood(value)}
              key={value}
            >
              {value.toUpperCase()}
            </button>
          ))}
        </div>
        {items.length > 0 && (
          <section className="roundup-unresolved">
            <h3>Unresolved expected items</h3>
            <p>Resolve the items you can confirm.</p>
            {items.map((item) => (
              <div key={item.id}>
                <span>
                  <b>{item.name}</b>
                  <small>
                    {item.tracking_type === "check"
                      ? "Expected"
                      : `${item.target_value} ${item.unit ?? ""}`}
                  </small>
                </span>
                <div>
                  {item.tracking_type !== "check" && (
                    <input
                      type="number"
                      inputMode="decimal"
                      aria-label={`${item.name} value`}
                      onChange={(e) =>
                        resolve(
                          item.id,
                          "complete",
                          e.target.value === "" ? null : Number(e.target.value),
                        )
                      }
                    />
                  )}
                  <button
                    className={
                      resolutions[item.id]?.status === "complete"
                        ? "active"
                        : ""
                    }
                    onClick={() =>
                      resolve(
                        item.id,
                        "complete",
                        item.tracking_type === "check"
                          ? 1
                          : (resolutions[item.id]?.value ?? null),
                      )
                    }
                  >
                    Done
                  </button>
                  <button
                    className={
                      resolutions[item.id]?.status === "failed" ? "active" : ""
                    }
                    onClick={() => resolve(item.id, "failed")}
                  >
                    Missed
                  </button>
                  <button
                    className={
                      resolutions[item.id]?.status === "skipped" ? "active" : ""
                    }
                    onClick={() => resolve(item.id, "skipped")}
                  >
                    N/A
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}
        <label>
          Anything worth remembering?
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional note"
          />
        </label>
        {error && <p className="goal-error">{error}</p>}
        <button
          className="save-record"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await saveRoundup(date, mood, note, Object.values(resolutions));
              saved();
            } catch (e) {
              setError(e instanceof Error ? e.message : "Unable to finish day");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Saving…" : "Finish day"}
        </button>
      </section>
    </DialogLayer>
  );
}
export default function HomeModule({
  navigate,
  ownerId,
  isTest,
  beginOnboarding = navigate,
  openForest,
  openRoutines,
  openTracker,
  openHabit,
  openWeekly = ()=>navigate('Log'),
  openTraining = ()=>navigate('Log'),
  openNutrition = ()=>navigate('Log'),
  openReading = ()=>navigate('Log'),
  openLog = ()=>navigate('Log'),
  openAccount = ()=>navigate('Account'),
  preferredRoutes,
}: {
  navigate: (page: "Log" | "Goals" | "Account" | "Plan") => void;
  ownerId: string;
  isTest: boolean;
  beginOnboarding?: (page: "Log" | "Goals") => void;
  openForest: (snapshot: Pick<HomeData,"goals"|"currentClearing">) => void;
  openRoutines: () => void;
  openTracker: (module: string, name: string) => void;
  openHabit: (habitId: string) => void;
  openWeekly?:()=>void;
  openTraining?:()=>void;
  openNutrition?:()=>void;
  openReading?:()=>void;
  openLog?:()=>void;
  openAccount?:()=>void;
  preferredRoutes?:readonly string[];
}) {
  const [data, setData] = useState<HomeData>(),
    [error, setError] = useState(""),
    [roundup, setRoundup] = useState(false);
  const [summary,setSummary]=useState<Awaited<ReturnType<typeof loadTodaySummary>>>(),[summaryError,setSummaryError]=useState('');
  const loadSerial=useRef(0),summarySerial=useRef(0);
  const load = () => {
    const generation=++loadSerial.current;setError('');
    return (
    loadHome()
      .then(async (result) => {
        if(generation!==loadSerial.current)return;
        if (
          !result.profile.onboarding_completed_at &&
          (result.goals.length > 0 ||
            result.habits.length > 0 ||
            result.configuredCount > 0 ||
            result.recentCount > 0)
        ) {
          await completeOnboarding();
          result.profile.onboarding_completed_at = new Date().toISOString();
        }
        if(generation===loadSerial.current)setData(result);
      })
      .catch((e) =>{if(generation===loadSerial.current)setError(e instanceof Error ? e.message : "Unable to load Today details")})
    );
  };
  const loadSummary=async()=>{const generation=++summarySerial.current;setSummaryError('');try{const result=await loadTodaySummary(ownerId,data?.profile.timezone);if(generation===summarySerial.current)setSummary(result)}catch(e){if(generation===summarySerial.current)setSummaryError(e instanceof Error?e.message:'Unable to load daily summary')}};
  const refresh=()=>{void loadSummary();void load()};
  useEffect(() => {
    let active=true;void loadSummary().finally(()=>{if(active)void load()});return()=>{active=false;loadSerial.current++;summarySerial.current++};
  }, [ownerId,isTest]);
  useEffect(()=>subscribeActivityChanges(()=>refresh()),[ownerId,isTest,data?.profile.timezone]);
  useEffect(()=>{if(summary)return schedulePinnedRoutePreload(preferredRoutes??[])},[Boolean(summary),preferredRoutes?.join('|')]);
  useEffect(
    () =>
      data
        ? watchFovynDay(
            data.profile.timezone,
            fovynDateKey(data.profile.timezone),
            refresh,
          )
        : undefined,
    [data?.profile.timezone],
  );
  const day = data ? fovynDateKey(data.profile.timezone) : summary?.date,
    due = useMemo(
      () => data?.habits.filter((x) => expectedToday(x, day)) ?? [],
      [data, day],
    );
  const trackerDue = data?.trackers ?? [],
    moneyDue = data?.moneyExpected ?? [],
    complete =
      due.filter((x) => x.status === "complete").length +
      trackerDue.filter((x) => x.recorded).length,
    missed = due.filter((x) => x.status === "failed").length,
    remaining =
      due.filter((x) => !x.status).length +
      trackerDue.filter((x) => !x.recorded).length +
      moneyDue.length,
    activeGoals = data?.goals.filter((x) => x.status === "active") ?? [];
  if (data&&!data.profile.onboarding_completed_at)
    return (
      <div className="page-wrap">
        <Onboarding choose={beginOnboarding} />
      </div>
    );
  const name = data?.profile.first_name || data?.profile.display_name;
  const tz=summary?.timezone??data?.profile.timezone;
  const hour=Number(new Intl.DateTimeFormat('en-GB',{hour:'numeric',hourCycle:'h23',timeZone:tz}).format(new Date()));
  const greeting=`Good ${hour<12?'morning':hour<18?'afternoon':'evening'}${name?`, ${name}`:''}.`;
  const dateLabel=new Intl.DateTimeFormat(undefined,{weekday:'long',day:'numeric',month:'long',timeZone:tz}).format(new Date());
  const metric=(value:number|null|undefined,unit='')=>value==null?'—':`${Number(value.toFixed(1)).toLocaleString()}${unit}`;
  return (
    <div className="home-live v24-home">
      <header className="v24-today-header"><div className="v24-brand-lockup"><img src="/brand/forbair-mark.png" alt=""/><div><span className="v24-wordmark">Fovyn</span><small>{dateLabel}</small></div></div><button className="v24-account" aria-label="Account" onClick={openAccount}>{name?name[0].toUpperCase():<UserRound size={18}/>}</button></header>
      <h1 className="v24-greeting">{greeting}</h1>
      <div className="v24-daily-metrics" aria-label="Today's overview" aria-busy={!summary&&!summaryError}>
        <article><span><Footprints/>Actual steps</span><strong>{metric(summary?.steps)}</strong><small>{summary?.steps!=null?'Measured · Health Connect':'No imported data'}</small></article>
        <article><span><Moon/>Sleep</span><strong>{summary?.sleepMinutes==null?'—':`${Math.floor(summary.sleepMinutes/60)}h ${Math.round(summary.sleepMinutes%60)}m`}</strong><small>{summary?.sleepMinutes!=null?'Recorded sleep':'No records'}</small></article>
        <article><span><Activity/>Activity credit</span><strong>{metric(summary?.activityEquivalentSteps)}</strong><small>{summary?.cyclingEquivalentSteps!=null?`${metric(summary.cyclingEquivalentSteps)} cycling equivalent`:'Measured and estimated separated'}</small></article>
        <article><span><Utensils/>Nutrition</span><strong>{metric(summary?.calories,' kcal')}</strong><small>{summary?.proteinGrams==null?'No consumed records':`${metric(summary.proteinGrams,' g')} protein`}</small></article>
      </div>
      {summaryError&&<p role="alert" className="v24-inline-error">{summaryError} <button onClick={()=>void loadSummary()}>Retry</button></p>}
      <section className="v24-home-section"><header><h2>This week</h2><button className="v24-text-action" onClick={openWeekly}>View Weekly <ChevronRight size={16}/></button></header>{summary?.weekly.categories.length?<div className="v24-progress-list">{summary.weekly.categories.slice(0,3).map(c=><button key={c.key} onClick={openWeekly} className="v24-progress-row"><div><b>{c.name}</b><div className="v24-progress-track" role="meter" aria-label={c.name} aria-valuemin={0} aria-valuemax={Math.max(c.target,c.actual)} aria-valuenow={c.actual}><i style={{width:`${c.target>0?Math.min(100,c.actual/c.target*100):0}%`}}/></div></div><strong>{metric(c.actual)} / {c.target} <small>{c.unit}</small></strong><ChevronRight size={16}/></button>)}</div>:<p className="v24-empty-note">{summary?'No weekly targets configured.':'Loading weekly progress…'}</p>}</section>
      <section className="v24-home-section"><header><h2>Quick actions</h2></header><div className="v24-quick-actions"><button onClick={openTraining}><Dumbbell/>Workout</button><button onClick={openNutrition}><Utensils/>Food</button><button onClick={openReading}><BookOpen/>Reading</button></div><button className="v24-log-action" onClick={openLog}><Plus/> Log activity</button></section>
      {error&&<p role="alert" className="v24-inline-error">{error} <button onClick={()=>void load()}>Retry details</button></p>}
      {!data&&!error&&<p role="status" className="v24-empty-note">Loading remaining activities…</p>}
      {data&&<>
      <button className="climate-strip" onClick={() => navigate("Account")}>
        <span>CURRENT CLIMATE</span>
        <b>{climateLabel(data.profile.current_climate || "normal")}</b>
        <ChevronRight />
      </button>
      {data.unresolvedRoundupDate && (
        <section className="unresolved-roundup">
          <div>
            <span>FINISH YESTERDAY</span>
            <b>
              {data.unresolvedHabits.length
                ? `${data.unresolvedHabits.length} expected item${data.unresolvedHabits.length === 1 ? "" : "s"} unresolved.`
                : "A Daily Rating is available."}
            </b>
          </div>
          <button onClick={() => setRoundup(true)}>
            Finish yesterday <ChevronRight />
          </button>
        </section>
      )}
      {productPresentation.forest&&<RouteBoundary routeKey="forest-hero"><ForestHero
        goals={data.goals}
        currentClearing={data.currentClearing}
        onViewGoal={() => openForest({goals:data.goals,currentClearing:data.currentClearing})}
        onLog={() => navigate("Log")}
      /></RouteBoundary>}
      {data.clearingReviewPending && (
        <section className="clearing-home review">
          <div>
            <span>CLEARING REVIEW</span>
            <b>{data.clearingReviewPending.name} has ended.</b>
            <small>Choose what returns to normal.</small>
          </div>
          <button onClick={() => navigate("Account")}>
            Review <ChevronRight />
          </button>
        </section>
      )}
      {data.currentClearing && (
        <section className="clearing-home current">
          <div>
            <span>CURRENT CLEARING</span>
            <b>{data.currentClearing.name}</b>
            <small>
              {data.currentClearing.focusedGoals.length
                ? "Focused: " + data.currentClearing.focusedGoals.join(", ")
                : "A deliberate temporary focus."}
            </small>
            {data.currentClearing.intention && (
              <p>{data.currentClearing.intention}</p>
            )}
          </div>
          <button onClick={() => navigate("Account")}>
            Manage <ChevronRight />
          </button>
        </section>
      )}
      <TodayPlanning ownerId={ownerId} isTest={isTest} today={day!} openPlan={() => navigate("Plan")} />
      <section className="home-section">
        <div className="section-title">
          <div>
            <h2>Remaining today</h2>
          </div>
          <span className="today-facts">
            {complete} tracking done · {remaining} tracking remaining
          </span>
        </div>
        {data.routines.length > 0 && (
          <div className="home-routines">
            {data.routines.map((r) => {
              const done = r.actions.filter((x) => x.done).length;
              return (
                <button onClick={openRoutines} key={r.id}>
                  <span>{(r.daypart ?? "Routine").toUpperCase()}</span>
                  <b>{r.name}</b>
                  <small>
                    {done} of {r.actions.length} recorded
                  </small>
                  <ChevronRight />
                </button>
              );
            })}
          </div>
        )}
        {trackerDue.length > 0 && (
          <div className="home-dayparts">
            {(["morning", "day", "evening"] as const).map((part) => {
              const items = trackerDue.filter(
                (item) => (item.daypart ?? "day") === part,
              );
              return items.length ? (
                <section key={part}>
                  <span>{part.toUpperCase()}</span>
                  {items.map((item) => (
                    <button
                      onClick={() => openTracker(item.module, item.name)}
                      key={item.id}
                    >
                      <span
                        className={`today-state ${item.recorded ? "complete" : "missing"}`}
                      >
                        <FunctionalIcon iconKey={item.icon_key} size="small" />
                        {item.recorded ? <Check /> : null}
                      </span>
                      <b>{item.name}</b>
                      <small>
                        {item.specific_time?.slice(0, 5) ??
                          (item.recorded ? "Done" : "Log")}
                      </small>
                    </button>
                  ))}
                </section>
              ) : null;
            })}
          </div>
        )}
        <div className="today-groups">
          <article>
            <span>EXPECTED TODAY</span>
            <h3>
              {due.length + trackerDue.length + moneyDue.length
                ? `${due.length + trackerDue.length + moneyDue.length} expected`
                : "Nothing scheduled"}
            </h3>
            {due.length + moneyDue.length ? (
              <div className="today-items">
                {due.slice(0, 5).map((item) => (
                  <button onClick={() => openHabit(item.id)} key={item.id}>
                    <span className={`today-state ${item.status ?? "missing"}`}>
                      {item.status === "complete" ? <Check /> : null}
                    </span>
                    <b>{item.name}</b>
                    <small>
                      {item.status === "skipped"
                        ? "N/A"
                        : item.status === "failed"
                          ? "Missed"
                          : item.status === "complete"
                            ? "Done"
                            : "Log"}
                    </small>
                  </button>
                ))}
                {moneyDue.slice(0, 5).map((item) => (
                  <button
                    onClick={() => openTracker("money", item.name)}
                    key={item.id}
                  >
                    <span className="today-state missing">
                      <FunctionalIcon iconKey="money" size="small" />
                    </span>
                    <b>{item.name}</b>
                    <small>
                      {new Intl.NumberFormat(undefined, {
                        style: "currency",
                        currency: item.currency,
                      }).format(item.amount)}{" "}
                      · Log
                    </small>
                  </button>
                ))}
              </div>
            ) : null}
          </article>
          <article>
            <span>NEEDS ATTENTION</span>
            <h3>
              {missed
                ? `${missed} recorded as Missed`
                : "Nothing needs attention"}
            </h3>
            {missed>0 && <p>Review it if the record is incorrect.</p>}
          </article>
        </div>
      </section>
      <section className="home-section upcoming">
        <p className="eyebrow">UPCOMING</p>
        <h2>
          {activeGoals.length
            ? `${activeGoals.length} active Goal${activeGoals.length === 1 ? "" : "s"} continue beyond today.`
            : "No active Goals"}
        </h2>
        {activeGoals.filter(goal=>goal.presentation_priority==='primary'&&goal.periodProgress).slice(0,3).map(goal=><p key={goal.id}><strong>{goal.title}:</strong> {goal.periodProgress!.hasData?`${goal.periodProgress!.actual.toLocaleString(undefined,{maximumFractionDigits:2})} ${goal.periodProgress!.unit} · ${Math.round(goal.periodProgress!.percent)}%`:'No records this period'}</p>)}
        <button onClick={() => navigate("Goals")}>
          {activeGoals.length ? "View Goals" : "Plant a Goal"} <ChevronRight />
        </button>
      </section>
      {data.recentCount > 0 && (
        <section className="home-insight">
          <Leaf />
          <div>
            <span>RECENT ACTIVITY</span>
            <b>
              {data.recentCount} record{data.recentCount === 1 ? "" : "s"} added
              in the last 24 hours.
            </b>
          </div>
        </section>
      )}
      {roundup && data.unresolvedRoundupDate && (
        <Roundup
          date={data.unresolvedRoundupDate}
          items={data.unresolvedHabits}
          close={() => setRoundup(false)}
          saved={() => {
            setRoundup(false);
            setData({
              ...data,
              unresolvedRoundupDate: null,
              unresolvedHabits: [],
            });
          }}
        />
      )}
      </>}
    </div>
  );
}
