import { supabase } from "./supabase";
import { goalOwner } from "./goalsRepository";
import { formatDisplayLabel } from "./displayLabels";
import { fovynDateKey, fovynDateInstant, shiftDateKey } from "./fovynDate";
import {activityWindow,projectActivities,flagPotentialDuplicateActivities,sourceIdentity,type ActivityFact} from './activityProjection';
import {loadActivityProjection} from './activityProjectionRepository';
import {notifyActivityChange} from './activityInvalidation';
import {historicalWorkoutInstant} from './historicalWorkout';

const fail = (label: string, error: { message: string } | null) => {
  if (error) throw new Error(`${label}: ${error.message}`);
};
export type HistoryItem = {
  id: string;
  canonicalId?: string;
  kind:
    | "record"
    | "habit"
    | "note"
    | "sleep"
    | "activity"
    | "nutrition"
    | "money"
    | "hobby"
    | "training"
    | "social"
    | "alcohol"
    | "recovery"
    | "weekly"
    | "reading"
    | "health"
    | "growth";
  source?:string;
  possibleDuplicate?:boolean;
  timeKnown?:boolean;
  logView?: string;
  iconKey?: string | null;
  title: string;
  detail: string;
  occurredAt: string;
  dateKey?: string;
  corrected: boolean;
  goalNames: string[];
  derived?: boolean;
  nutrition?: {
    mealType: string;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  };
};
export type HistoryData = {
  items: HistoryItem[];
  daysPresent: number;
  currentStreak: number;
  contributions: number;
  timezone: string;
  today: string;
};
export type PeriodicReview = {
  id: string;
  period_type: "weekly" | "monthly";
  period_start: string;
  period_end: string;
  summary: string | null;
  wins: string | null;
  friction: string | null;
  next_focus: string | null;
  updated_at: string;
};
export const historyKindForModule = (
  module: string | undefined,
): HistoryItem["kind"] =>
  module === "social"
    ? "social"
    : module === "alcohol"
      ? "alcohol"
      : module === "medication"
        ? "recovery"
        : "record";

const historyDomainPriority: Record<HistoryItem["kind"], number> = {
  alcohol: 120,
  nutrition: 115,
  training: 110,
  money: 105,
  sleep: 100,
  recovery: 95,
  social: 90,
  activity: 85,
  hobby: 80,
  habit: 75,
  note: 70,
  weekly: 80,
  reading: 85,
  health: 80,
  record: 10,
  growth: 5,
};

export function deduplicateHistoryItems(items: HistoryItem[]) {
  const canonical = new Map<string, HistoryItem>();
  for (const item of items) {
    const key = item.canonicalId ?? `${item.kind}:${item.id}`,
      existing = canonical.get(key);
    if (!existing) {
      canonical.set(key, item);
      continue;
    }
    const primary = historyDomainPriority[item.kind] > historyDomainPriority[existing.kind] ? item : existing,
      secondary = primary === item ? existing : item;
    canonical.set(key, {
      ...primary,
      canonicalId: key,
      corrected: primary.corrected || secondary.corrected,
      goalNames: [...new Set([...primary.goalNames, ...secondary.goalNames])],
    });
  }
  return [...canonical.values()];
}
export function activityHistoryItem(fact:ActivityFact):HistoryItem{
 const kind=fact.source==='weekly_activity_entries'?(fact.categoryKey==='reading'?'reading':'weekly'):fact.source==='reading_books'?'reading':'health';
 return {id:fact.sourceId,canonicalId:fact.identity,source:fact.source,kind,title:fact.title,detail:fact.detail,occurredAt:fact.occurredAt,dateKey:fact.dateKey,timeKnown:fact.timeKnown,corrected:Boolean(fact.corrected),goalNames:[],derived:fact.source!=='weekly_activity_entries',possibleDuplicate:Boolean(fact.possibleDuplicate)};
}

export function streakForDates(values: string[], today = new Date()) {
  const localKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const days = new Set(values),
    cursor = new Date(`${localKey}T00:00:00Z`);
  let count = 0;
  if (!days.has(cursor.toISOString().slice(0, 10)))
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  while (days.has(cursor.toISOString().slice(0, 10))) {
    count++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return count;
}

type HistoryReadResult<T>={data:T[]|null;error:{message:string}|null};
/** Date-bounded pages preserve the existing full-history filtering, editing
 * and analytics semantics; a failed intermediate page cannot report partial
 * history totals as complete. */
async function historyRows<T>(query:{range:(from:number,to:number)=>PromiseLike<HistoryReadResult<T>>}):Promise<HistoryReadResult<T>>{
 const rows:T[]=[];
 for(let offset=0;;offset+=400){const page=await query.range(offset,offset+399);if(page.error)return{data:null,error:page.error};rows.push(...(page.data??[]));if((page.data??[]).length<400)return {data:rows,error:null};}
}

export async function loadHistory(days = 30,options:{includeGrowth?:boolean}={}): Promise<HistoryData> {
  const user = await goalOwner(),
    profile = await supabase
      .from("profiles")
      .select("timezone")
      .eq("id", user.id)
      .single();
  fail("History timezone", profile.error);
  const timezone = profile.data?.timezone || "UTC",
    today = fovynDateKey(timezone),
    sinceKey = days ? shiftDateKey(today, -days) : undefined,
    since = sinceKey ? fovynDateInstant(sinceKey,timezone).toISOString() : undefined;
  const window=activityWindow(sinceKey??'1900-01-01',shiftDateKey(today,1),timezone);
  // History detail relationships are scoped to the rows' requested period.
  // The embedded parent is a filter only; we preserve the existing goal labels.
  const goalLinks=<Foreign extends string>(table:string,foreign:Foreign,parent:string,dateColumn:string)=>{
    let q=supabase.from(table).select(`${foreign},goals(title),${parent}!inner(id)`).eq('owner_id',user.id).is(`${parent}.deleted_at`,null);
    // Cardio has older date-only entries; avoid excluding them from their
    // linked detail labels through a timestamp-only relationship filter.
    if(since&&parent!=='cardio_entries')q=q.gte(`${parent}.${dateColumn}`,since);
    return historyRows(q.order(foreign).order('goal_id') as unknown as {range:(from:number,to:number)=>PromiseLike<HistoryReadResult<Record<Foreign,string>&{goals:unknown}>>});
  };
  const supplementsPromise=loadActivityProjection(user.id,window,['weekly_activity_entries','reading_books','health_exercise_sessions','health_sleep_sessions']);
  let recordsQuery = supabase
    .from("tracking_records")
    .select(
      "id,canonical_record_id,tracker_id,value,unit_key,custom_unit,currency,occurred_at,note,corrected_at,occurrence_status",
    )
    .eq("owner_id", user.id)
    .is("deleted_at", null)
    .order("occurred_at", { ascending: false }).order('id');
  let habitsQuery = supabase
    .from("habit_entries")
    .select("id,habit_id,status,value,note,entry_date,updated_at")
    .eq("owner_id", user.id)
    .order("entry_date", { ascending: false }).order('id');
  if (since) {
    recordsQuery = recordsQuery.gte("occurred_at", since);
    habitsQuery = habitsQuery.gte("entry_date", sinceKey!);
  }
  const firstPromise = Promise.all([
    historyRows(recordsQuery),
    historyRows(habitsQuery),
    supabase
      .from("trackers")
      .select("id,name,module,icon_key,custom_unit,unit_key,measurement_type")
      .eq("owner_id", user.id),
    supabase
      .from("habits")
      .select("id,name,icon_key,unit")
      .eq("owner_id", user.id),
    goalLinks('goal_contributions','record_id','tracking_records','occurred_at'),
    supplementsPromise,
  ]);
  let notesQuery = supabase
    .from("notes")
    .select("id,title,body,occurred_at,corrected_at")
    .eq("owner_id", user.id)
    .is("deleted_at", null)
    .order("occurred_at", { ascending: false }).order('id');
  if (since) notesQuery = notesQuery.gte("occurred_at", since);
  const notePromise = Promise.all([
    historyRows(notesQuery),
    goalLinks('note_goals','note_id','notes','occurred_at'),
  ]);
  let sleepQuery = supabase
    .from("sleep_entries")
    .select("id,bedtime,wake_time,quality,waking_energy,corrected_at")
    .eq("owner_id", user.id)
    .is("deleted_at", null)
    .order("wake_time", { ascending: false }).order('id');
  if (since) sleepQuery = sleepQuery.gte("wake_time", since);
  const sleepPromise = Promise.all([
    historyRows(sleepQuery),
    goalLinks('sleep_entry_goals','sleep_entry_id','sleep_entries','wake_time'),
  ]);
  let activityQuery = supabase
    .from("cardio_entries")
    .select(
      "id,tracker_id,activity,duration_min,distance_km,is_social,occurred_at,performed_on,corrected_at",
    )
    .eq("owner_id", user.id)
    .is("deleted_at", null)
    .order("occurred_at", { ascending: false }).order('id');
  if (since) activityQuery = activityQuery.or(`occurred_at.gte.${since},and(occurred_at.is.null,performed_on.gte.${sinceKey})`);
  const activityPromise = Promise.all([
    historyRows(activityQuery),
    goalLinks('cardio_entry_goals','cardio_entry_id','cardio_entries','occurred_at'),
  ]);
  let nutritionQuery = supabase
    .from("nutrition_entries")
    .select(
      "id,name,meal_type,calories,protein_g,carbs_g,fat_g,fibre_g,occurred_at,corrected_at",
    )
    .eq("owner_id", user.id)
    .is("deleted_at", null)
    .order("occurred_at", { ascending: false }).order('id');
  if (since) nutritionQuery = nutritionQuery.gte("occurred_at", since);
  const nutritionPromise = Promise.all([
    historyRows(nutritionQuery),
    goalLinks('nutrition_entry_goals','nutrition_entry_id','nutrition_entries','occurred_at'),
  ]);
  let moneyQuery = supabase
    .from("money_transactions")
    .select("id,transaction_type,amount,currency,title,occurred_at,note,corrected_at")
    .eq("owner_id", user.id)
    .is("deleted_at", null)
    .order("occurred_at", { ascending: false }).order('id');
  if (since) moneyQuery = moneyQuery.gte("occurred_at", since);
  const moneyPromise = Promise.all([
    historyRows(moneyQuery),
    goalLinks('money_transaction_goals','transaction_id','money_transactions','occurred_at'),
  ]);
  let hobbyQuery = supabase
    .from("hobby_entries")
    .select("id,hobby_id,amount,unit,occurred_at,note,corrected_at")
    .eq("owner_id", user.id)
    .is("deleted_at", null)
    .order("occurred_at", { ascending: false }).order('id');
  if (since) hobbyQuery = hobbyQuery.gte("occurred_at", since);
  const hobbyPromise = Promise.all([
    historyRows(hobbyQuery),
    supabase.from("hobbies").select("id,name,measure_type,unit").eq("owner_id", user.id),
    goalLinks('hobby_entry_goals','entry_id','hobby_entries','occurred_at'),
  ]);
  let trainingQuery = supabase
    .from("training_sessions")
    .select(
      "id,performed_on,workout_type,variant,session_type,duration_min,notes,source_payload",
    )
    .eq("owner_id", user.id)
    .order("performed_on", { ascending: false }).order('id');
  if (since)
    trainingQuery = trainingQuery.gte("performed_on", sinceKey!);
  const trainingPromise=historyRows(trainingQuery);
  let growthQuery=supabase.from("goal_events").select("id,goal_id,occurred_at,details,goals(title)").eq("owner_id",user.id).eq("event_type","tree_grew").order("occurred_at",{ascending:false}).order('id');
  if(since)growthQuery=growthQuery.gte("occurred_at",since);
  const [[records, entries, trackers, habits, links, supplements],[notes, noteLinks],[sleep, sleepLinks],[activities, activityLinks],[nutrition, nutritionLinks],[money, moneyLinks],[hobbyEntries, hobbies, hobbyLinks],training,growth]=await Promise.all([firstPromise,notePromise,sleepPromise,activityPromise,nutritionPromise,moneyPromise,hobbyPromise,trainingPromise,options.includeGrowth===false?Promise.resolve({data:[],error:null}):historyRows(growthQuery)]);
  fail("History records", records.error);
  fail("History habits", entries.error);
  fail("History trackers", trackers.error);
  fail("History habit names", habits.error);
  fail("History Goal links", links.error);
  fail("History Notes", notes.error);
  fail("History Note links", noteLinks.error);
  fail("History Sleep", sleep.error);
  fail("History Sleep links", sleepLinks.error);
  fail("History Activities", activities.error);
  fail("History Activity links", activityLinks.error);
  fail("History Nutrition", nutrition.error);
  fail("History Nutrition links", nutritionLinks.error);
  fail("History Money", money.error);
  fail("History Money links", moneyLinks.error);
  fail("History Hobbies", hobbyEntries.error);
  fail("History Hobby names", hobbies.error);
  fail("History Hobby links", hobbyLinks.error);
  fail("History Training", training.error);
  fail("History Tree growth",growth.error);
  const recordItems: HistoryItem[] = (records.data ?? []).map((r) => {
    const tracker = (trackers.data ?? []).find((t) => t.id === r.tracker_id),
      goalNames = (links.data ?? [])
        .filter((x) => x.record_id === r.id)
        .flatMap((x) => {
          const goal = x.goals as unknown as { title: string } | null;
          return goal ? [goal.title] : [];
        }),
      kind = historyKindForModule(tracker?.module);
    const unit = r.currency || r.custom_unit || tracker?.custom_unit || r.unit_key || "",
      fact = r.occurrence_status && r.occurrence_status!=='complete'
        ? formatDisplayLabel(r.occurrence_status)
        : r.value!=null?`${r.value}${unit ? ` ${unit}` : ""}`:'Completed';
    return {
      id: r.id,
      canonicalId: r.canonical_record_id,
      kind,
      logView: tracker?.module,
      iconKey: tracker?.icon_key,
      title: tracker?.name || "Recorded item",
      detail: r.note ? `${fact} · ${r.note}` : fact,
      occurredAt: r.occurred_at,
      corrected: Boolean(r.corrected_at),
      goalNames,
    };
  });
  const habitItems: HistoryItem[] = (entries.data ?? []).map((e) => {
    const habit = (habits.data ?? []).find((h) => h.id === e.habit_id);
    return {
      id: e.id,
      kind: "habit",
      logView: "habits",
      iconKey: habit?.icon_key,
      title: habit?.name || "Habit",
      detail:
        e.status === "skipped" ? "N/A" : e.note || formatDisplayLabel(e.status),
      occurredAt: `${e.entry_date}T12:00:00`,
      dateKey:e.entry_date,
      timeKnown:false,
      corrected: false,
      goalNames: [],
    };
  });
  const noteItems: HistoryItem[] = (notes.data ?? []).map((n) => ({
    id: n.id,
    kind: "note",
    logView: "notes",
    title: n.title,
    detail: n.body,
    occurredAt: n.occurred_at,
    corrected: Boolean(n.corrected_at),
    goalNames: (noteLinks.data ?? [])
      .filter((x) => x.note_id === n.id)
      .flatMap((x) => {
        const goal = x.goals as unknown as { title: string } | null;
        return goal ? [goal.title] : [];
      }),
  }));
  const sleepItems: HistoryItem[] = (sleep.data ?? []).map((s) => ({
    id: s.id,
    kind: "sleep",
    logView: "sleep",
    title: "Sleep",
    detail: `${Math.round((new Date(s.wake_time).getTime() - new Date(s.bedtime).getTime()) / 36000) / 100} hours · ${formatDisplayLabel(s.quality)} · ${formatDisplayLabel(s.waking_energy)} energy`,
    occurredAt: s.wake_time,
    corrected: Boolean(s.corrected_at),
    goalNames: (sleepLinks.data ?? [])
      .filter((x) => x.sleep_entry_id === s.id)
      .flatMap((x) => {
        const goal = x.goals as unknown as { title: string } | null;
        return goal ? [goal.title] : [];
      }),
  }));
  const activityItems: HistoryItem[] = (activities.data ?? []).map((a) => ({
    id: a.id,
    kind: "activity",
    logView: "activity",
    title: a.activity,
    detail: `${a.duration_min} min${a.distance_km != null ? ` · ${a.distance_km} km` : ""}${a.is_social ? " · social" : ""}`,
    occurredAt: a.occurred_at ?? fovynDateInstant(a.performed_on,timezone,12).toISOString(),
    timeKnown:Boolean(a.occurred_at),
    dateKey:a.occurred_at?undefined:a.performed_on,
    corrected: Boolean(a.corrected_at),
    goalNames: (activityLinks.data ?? [])
      .filter((x) => x.cardio_entry_id === a.id)
      .flatMap((x) => {
        const goal = x.goals as unknown as { title: string } | null;
        return goal ? [goal.title] : [];
      }),
  }));
  const nutritionItems: HistoryItem[] = (nutrition.data ?? []).map((n) => ({
    id: n.id,
    kind: "nutrition",
    logView: "nutrition",
    title: n.name,
    detail: `${formatDisplayLabel(n.meal_type)} · ${n.calories} kcal · P ${n.protein_g}g · C ${n.carbs_g}g · F ${n.fat_g}g · Fibre ${n.fibre_g}g`,
    occurredAt: n.occurred_at,
    corrected: Boolean(n.corrected_at),
    nutrition: {
      mealType: formatDisplayLabel(n.meal_type),
      calories: Number(n.calories),
      protein: Number(n.protein_g),
      carbs: Number(n.carbs_g),
      fat: Number(n.fat_g),
    },
    goalNames: (nutritionLinks.data ?? [])
      .filter((x) => x.nutrition_entry_id === n.id)
      .flatMap((x) => {
        const goal = x.goals as unknown as { title: string } | null;
        return goal ? [goal.title] : [];
      }),
  }));
  const moneyItems: HistoryItem[] = (money.data ?? []).map((m) => ({
    id: m.id,
    kind: "money",
    logView: "money",
    title: m.title || `Money · ${formatDisplayLabel(m.transaction_type)}`,
    detail: m.note || `${m.currency} ${Number(m.amount).toLocaleString()}`,
    occurredAt: m.occurred_at,
    corrected: Boolean(m.corrected_at),
    goalNames: (moneyLinks.data ?? [])
      .filter((x) => x.transaction_id === m.id)
      .flatMap((x) => {
        const goal = x.goals as unknown as { title: string } | null;
        return goal ? [goal.title] : [];
      }),
  }));
  const hobbyItems: HistoryItem[] = (hobbyEntries.data ?? []).map((e) => ({
    id: e.id,
    kind: "hobby",
    logView: "hobbies",
    title:
      (hobbies.data ?? []).find((h) => h.id === e.hobby_id)?.name ??
      "Archived Hobby",
    detail:
      e.note ||
      `${e.amount == null ? "Completed" : `${Number(e.amount)} ${e.unit}`}`,
    occurredAt: e.occurred_at,
    corrected: Boolean(e.corrected_at),
    goalNames: (hobbyLinks.data ?? [])
      .filter((x) => x.entry_id === e.id)
      .flatMap((x) => {
        const goal = x.goals as unknown as { title: string } | null;
        return goal ? [goal.title] : [];
      }),
  }));
  const trainingItems: HistoryItem[] = (training.data ?? []).map((session) => {
    const source = session.source_payload as Record<string, unknown> | null,
      mode =
        !session.session_type||session.session_type === "normal"
          ? ""
          : `${session.session_type[0].toUpperCase() + session.session_type.slice(1)} · `;
    return {
      id: session.id,
      kind: "training",
      title: `${session.workout_type} ${session.variant}`,
      detail: `${mode}${session.notes || `${session.duration_min == null ? "Workout" : `${session.duration_min} min`}`}`,
      occurredAt: historicalWorkoutInstant(session.performed_on,source)??fovynDateInstant(session.performed_on,timezone,12).toISOString(),
      dateKey:session.performed_on,
      timeKnown:Boolean(historicalWorkoutInstant(session.performed_on,source)),
      corrected: Boolean(source?.corrected_at),
      goalNames: [],
    };
  });
  const growthItems:HistoryItem[]=(growth.data??[]).map(event=>{const goal=event.goals as unknown as {title:string}|null,details=event.details as Record<string,unknown>;return{id:event.id,kind:"growth",iconKey:"growth-rings",title:goal?`${goal.title} grew`:"Goal Tree grew",detail:`Stage ${details.to_stage??"advanced"}`,occurredAt:event.occurred_at,corrected:false,goalNames:goal?[goal.title]:[],derived:true}});
  const joinedFacts=flagPotentialDuplicateActivities([...supplements,...projectActivities({tracking_records:records.data??[],trackers:trackers.data??[],hobby_entries:hobbyEntries.data??[],hobbies:hobbies.data??[],cardio_entries:activities.data??[]},window)]);
  const flagged=new Set(joinedFacts.filter(fact=>fact.possibleDuplicate).map(fact=>fact.identity));
  const supplementItems=joinedFacts.filter(f=>['weekly_activity_entries','reading_books','health_exercise_sessions','health_sleep_sessions'].includes(f.source)).map(activityHistoryItem);
  const items = deduplicateHistoryItems([
      ...recordItems.map(item=>({...item,source:'tracking_records',possibleDuplicate:flagged.has(sourceIdentity('tracking_records',item.canonicalId??item.id))})),
      ...habitItems,
      ...noteItems,
      ...sleepItems,
      ...activityItems.map(item=>({...item,source:'cardio_entries',possibleDuplicate:flagged.has(sourceIdentity('cardio_entries',item.id))})),
      ...nutritionItems,
      ...moneyItems,
      ...hobbyItems.map(item=>({...item,source:'hobby_entries',possibleDuplicate:flagged.has(sourceIdentity('hobby_entries',item.id))})),
      ...trainingItems,
      ...supplementItems,
      ...growthItems,
    ])
      .map((item) => ({
        ...item,
        dateKey: item.dateKey??fovynDateKey(timezone, new Date(item.occurredAt)),
      }))
      .filter((item) => !sinceKey || item.dateKey >= sinceKey)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    dates = [...new Set(items.map((x) => x.dateKey))];
  return {
    items,
    daysPresent: dates.length,
    currentStreak: streakForDates(dates),
    contributions: items.filter((x) => x.goalNames.length > 0).length,
    timezone,
    today,
  };
}
const softDeleteTable: Partial<Record<HistoryItem["kind"], string>> = {
  record: "tracking_records",
  social: "tracking_records",
  alcohol: "tracking_records",
  recovery: "tracking_records",
  note: "notes",
  sleep: "sleep_entries",
  activity: "cardio_entries",
  nutrition: "nutrition_entries",
  money: "money_transactions",
  hobby: "hobby_entries",
  weekly: "weekly_activity_entries",
  reading: "weekly_activity_entries",
};
export const historyDeleteTarget = (kind: HistoryItem["kind"]) =>
  softDeleteTable[kind] ??
  (kind === "habit"
    ? "habit_entries"
    : kind === "training"
      ? "training_sessions"
      : null);
export async function deleteHistoryItem(item: HistoryItem) {
  if(item.derived)throw new Error('Open the authoritative record to make changes.');
  const user = await goalOwner(),
    table = softDeleteTable[item.kind];
  if (table) {
    let query = supabase
      .from(table)
      .update(table==='weekly_activity_entries'?{deleted_at:new Date().toISOString()}:{deleted_at: new Date().toISOString(),updated_at: new Date().toISOString()})
      .eq("owner_id", user.id)
      .is("deleted_at", null);
    query = table === "tracking_records" && item.canonicalId
      ? query.eq("canonical_record_id", item.canonicalId)
      : query.eq("id", item.id);
    const result = await query.select("id");
    fail("Delete History entry", result.error);
    notifyActivityChange(table);
    return;
  }
  if (item.kind === "habit") {
    const result = await supabase
      .from("habit_entries")
      .delete()
      .eq("id", item.id)
      .eq("owner_id", user.id)
      .select("id")
      .single();
    fail("Delete Habit occurrence", result.error);
    notifyActivityChange('habit_entries');
    return;
  }
  if (item.kind === "training") {
    const result = await supabase
      .from("training_sessions")
      .delete()
      .eq("id", item.id)
      .eq("owner_id", user.id)
      .select("id")
      .single();
    fail("Delete Training session", result.error);
    notifyActivityChange('training_sessions');
    return;
  }
  throw new Error("This History event cannot be deleted.");
}
export async function loadReviews() {
  const user = await goalOwner();
  const result = await supabase
    .from("periodic_reviews")
    .select("*")
    .eq("owner_id", user.id)
    .order("period_start", { ascending: false });
  fail("Reviews", result.error);
  return (result.data ?? []) as PeriodicReview[];
}
export async function saveReview(
  input: Omit<PeriodicReview, "id" | "updated_at">,
  id?: string,
) {
  const user = await goalOwner(),
    payload = {
      ...input,
      owner_id: user.id,
      updated_at: new Date().toISOString(),
    };
  const result = id
    ? await supabase
        .from("periodic_reviews")
        .update(payload)
        .eq("id", id)
        .eq("owner_id", user.id)
    : await supabase.from("periodic_reviews").insert(payload);
  fail("Save Review", result.error);
}
export async function deleteReview(id: string) {
  const user = await goalOwner();
  fail(
    "Delete Review",
    (
      await supabase
        .from("periodic_reviews")
        .delete()
        .eq("id", id)
        .eq("owner_id", user.id)
    ).error,
  );
}
