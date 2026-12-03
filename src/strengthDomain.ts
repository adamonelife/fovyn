/** Derived strength statistics; never modifies or extrapolates records in workout history. */
export const REP_RECORD_TARGETS = [1, 3, 5, 8, 10] as const;
export type RepRecordTarget = typeof REP_RECORD_TARGETS[number];

export type StrengthSet = {
  id: string;
  /** Stable exercise variation ID, not movement family ID or name. */
  exerciseId: string;
  exerciseName: string;
  sessionId: string;
  /** Actual performed_on date (YYYY-MM-DD). */
  date: string;
  weightKg: number | null;
  reps: number | null;
  completed: boolean;
  measurementType?: string | null;
  weightConvention?: string | null;
  gymId?: string | null;
  gymName?: string | null;
  familyId?: string | null;
  familyName?: string | null;
  variationLabel?: string | null;
  sessionCreatedAt?: string | null;
  setNumber?: number | null;
  /** For unilateral logs, each observed side is one recorded performance. */
  side?: 'left' | 'right' | null;
  /** Optional future/import metadata; absent legacy values are not assumed warm-ups. */
  setKind?: string | null;
};

export type StrengthRecord = { set: StrengthSet; value: number };
export type StrengthPoint = StrengthRecord & { date: string; sessionId: string };
export type StrengthPBChange = {
  type: 'weight' | 'e1rm' | 'reps';
  reps?: number;
  value: number;
  previous: StrengthRecord | null;
};
export type StrengthPBEvent = { set: StrengthSet; records: StrengthPBChange[] };
export type ExerciseStrengthRecords = {
  exerciseId: string;
  exerciseName: string;
  familyId: string | null;
  familyName: string | null;
  variationLabel: string | null;
  weightConvention: string | null;
  heaviest: StrengthRecord | null;
  e1rm: StrengthRecord | null;
  repRecords: Record<number, StrengthRecord | null>;
  progression: { e1rm: StrengthPoint[]; weight: StrengthPoint[] };
  latestPB: StrengthPBEvent | null;
};
export type StrengthAnalytics = { exercises: ExerciseStrengthRecords[]; recentPBs: StrengthPBEvent[] };

const positiveWeight = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;
const validReps = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** Calculator accepts higher counts, but only 1–10 reps qualify for official e1RM records. */
export function calculateE1RM(weight: number | null | undefined, reps: number | null | undefined): number | null {
  if (!positiveWeight(weight) || !validReps(reps)) return null;
  const result = reps === 1 ? weight : weight * ((30 + reps) / 30);
  return Number.isFinite(result) ? result : null;
}

/** Inverse Epley formula for independent, formula-based calculator estimates only. */
export function estimateWeightForReps(e1rm: number | null | undefined, reps: number | null | undefined): number | null {
  if (!positiveWeight(e1rm) || !validReps(reps)) return null;
  return reps === 1 ? e1rm : e1rm / (1 + reps / 30);
}

export function weightConventionLabel(convention?: string | null): string {
  switch (convention) {
    case 'total_weight': return 'Total recorded load';
    case 'per_hand': return 'Per hand';
    case 'per_side': return 'Per side';
    case 'bodyweight_only': return 'Bodyweight only';
    case 'bodyweight_added': return 'Added external load only';
    case 'bodyweight_assistance': return 'Assistance load (not a strength PB)';
    default: return 'Recorded load · convention unspecified';
  }
}

const nonWorkingKinds = new Set(['warmup', 'warmups', 'warm_up', 'warm_ups', 'warm_up_set', 'warmup_set', 'failed', 'failure', 'incomplete', 'skipped', 'cancelled', 'abandoned']);
function usableDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date;
}

/**
 * Older logs have no warm-up/working type, so completed, positive, whole-rep
 * sets count unless metadata identifies them as non-working. Timed or distance
 * sets, assistance loads and unweighted bodyweight sets are not strength PBs.
 * No load convention is converted; unknown conventions retain the logged kg.
 */
export function isQualifyingWorkingSet(set: StrengthSet): boolean {
  if (!set.completed || !set.exerciseId || !set.sessionId || !usableDate(set.date)) return false;
  if (!positiveWeight(set.weightKg) || !validReps(set.reps)) return false;
  const measurement = set.measurementType?.trim().toLowerCase();
  if (measurement && !['reps', 'rep', 'repetitions', 'repetition'].includes(measurement)) return false;
  if (set.weightConvention === 'bodyweight_assistance' || set.weightConvention === 'bodyweight_only') return false;
  const kind = set.setKind?.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return !kind || !nonWorkingKinds.has(kind);
}

export function isE1RMQualifyingSet(set: StrengthSet): boolean {
  // Added load alone is not total moved mass; don't assume bodyweight for Epley.
  return isQualifyingWorkingSet(set) && set.reps! <= 10 && set.weightConvention !== 'bodyweight_added';
}

/** Same-day sessions with known created timestamps can be ordered; otherwise stable IDs break ties. */
export function compareStrengthSets(a: StrengthSet, b: StrengthSet): number {
  const compareText = (x: string, y: string) => x === y ? 0 : x < y ? -1 : 1;
  return compareText(a.date, b.date)
    || (a.sessionId !== b.sessionId ? compareText(a.sessionCreatedAt || '~', b.sessionCreatedAt || '~') : 0)
    || compareText(a.sessionId, b.sessionId)
    || (a.setNumber ?? Number.MAX_SAFE_INTEGER) - (b.setNumber ?? Number.MAX_SAFE_INTEGER)
    || compareText(a.id, b.id);
}

// Suppress mathematically equal floating-point values, never notify on a tie.
const improves = (value: number, record: StrengthRecord | null | undefined) => !record || value - record.value > Math.max(Math.abs(value), Math.abs(record.value)) * 1e-12;

function emptyRecords(set: StrengthSet): ExerciseStrengthRecords {
  return {
    exerciseId: set.exerciseId, exerciseName: set.exerciseName,
    familyId: set.familyId ?? null, familyName: set.familyName ?? null,
    variationLabel: set.variationLabel ?? null, weightConvention: set.weightConvention ?? null,
    heaviest: null, e1rm: null,
    repRecords: Object.fromEntries(REP_RECORD_TARGETS.map(reps => [reps, null])),
    progression: { e1rm: [], weight: [] }, latestPB: null,
  };
}

function recordProgression(map: Map<string, StrengthPoint>, set: StrengthSet, value: number) {
  if (improves(value, map.get(set.sessionId))) map.set(set.sessionId, { set, value, sessionId: set.sessionId, date: set.date });
}

/**
 * Derive every record again from the supplied current set rows. Backdated edits
 * and deletions naturally change both the all-time stats and chronological feed.
 * The winning set per metric per session is retained for chart inspection.
 */
export function buildStrengthAnalytics(sets: readonly StrengthSet[]): StrengthAnalytics {
  const groups = new Map<string, { records: ExerciseStrengthRecords; weight: Map<string, StrengthPoint>; e1rm: Map<string, StrengthPoint> }>();
  const events: StrengthPBEvent[] = [];
  const ordered = [...sets].sort(compareStrengthSets);
  for (const set of ordered) {
    if (!set.exerciseId) continue;
    let group = groups.get(set.exerciseId);
    if (!group) {
      group = { records: emptyRecords(set), weight: new Map(), e1rm: new Map() };
      groups.set(set.exerciseId, group);
    }
    const current = group.records;
    // Latest metadata is authoritative for the UI, while record details retain
    // the original set and its recorded convention.
    if (set.exerciseName) current.exerciseName = set.exerciseName;
    if (set.familyId !== undefined) current.familyId = set.familyId;
    if (set.familyName !== undefined) current.familyName = set.familyName;
    if (set.variationLabel !== undefined) current.variationLabel = set.variationLabel;
    if (set.weightConvention !== undefined) current.weightConvention = set.weightConvention;
    if (!isQualifyingWorkingSet(set)) continue;

    const changes: StrengthPBChange[] = [];
    const weight = set.weightKg!;
    const reps = set.reps!;
    if (improves(weight, current.heaviest)) {
      changes.push({ type: 'weight', value: weight, previous: current.heaviest });
      current.heaviest = { set, value: weight };
    }
    recordProgression(group.weight, set, weight);

    if (isE1RMQualifyingSet(set)) {
      const estimate = calculateE1RM(weight, reps);
      if (estimate !== null) {
        if (improves(estimate, current.e1rm)) {
          changes.push({ type: 'e1rm', value: estimate, previous: current.e1rm });
          current.e1rm = { set, value: estimate };
        }
        recordProgression(group.e1rm, set, estimate);
      }
    }

    if (REP_RECORD_TARGETS.some(target => target === reps) && improves(weight, current.repRecords[reps])) {
      changes.push({ type: 'reps', reps, value: weight, previous: current.repRecords[reps] });
      current.repRecords[reps] = { set, value: weight };
    }

    if (changes.length) {
      const event = { set, records: changes };
      events.push(event);
      current.latestPB = event;
    }
  }

  const exercises = [...groups.values()].map(group => {
    group.records.progression.weight = [...group.weight.values()].sort((a, b) => compareStrengthSets(a.set, b.set));
    group.records.progression.e1rm = [...group.e1rm.values()].sort((a, b) => compareStrengthSets(a.set, b.set));
    return group.records;
  }).sort((a, b) => a.exerciseName.localeCompare(b.exerciseName) || a.exerciseId.localeCompare(b.exerciseId));
  return { exercises, recentPBs: events.reverse() };
}

/** Evaluate one set as if it were saved, replacing the same ID if already in history. */
export function getSetPersonalBest(set: StrengthSet, history: readonly StrengthSet[]): StrengthPBEvent | null {
  if (!isQualifyingWorkingSet(set)) return null;
  const relevant = history.filter(row => row.id !== set.id && row.exerciseId === set.exerciseId);
  return buildStrengthAnalytics([...relevant, set]).recentPBs.find(event => event.set.id === set.id) ?? null;
}
