import { useEffect, useState, type FormEvent } from "react";
import { Archive, Palette, Plus, Trash2, X } from "lucide-react";
import {
  archiveHobby,
  loadHobbies,
  normaliseHobbyAmount,
  removeHobbyEntry,
  saveHobby,
  saveHobbyEntry,
  type Hobby,
  type HobbyData,
  type HobbyEntry,
} from "./hobbiesRepository";
import { DialogLayer } from "./ui";
const local = (d: Date) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
const labels = {
  duration: "Duration",
  count: "Count",
  distance: "Distance",
  custom: "Custom",
};
function HobbyEditor({
  item,
  close,
  saved,
}: {
  item?: Hobby;
  close: () => void;
  saved: () => void;
}) {
  const [name, setName] = useState(item?.name ?? ""),
    [category, setCategory] = useState(item?.category ?? ""),
    [project, setProject] = useState(item?.project_name ?? ""),
    [measure, setMeasure] = useState<Hobby["measure_type"]>(
      item?.measure_type ?? "duration",
    ),
    [unit, setUnit] = useState(item?.unit ?? "minutes"),
    [notes, setNotes] = useState(item?.notes ?? ""),
    [error, setError] = useState("");
  const change = (next: Hobby["measure_type"]) => {
    setMeasure(next);
    setUnit(
      next === "duration"
        ? "minutes"
        : next === "count"
          ? "sessions"
          : next === "distance"
            ? "km"
            : "",
    );
  };
  return (
    <DialogLayer title={item ? "Edit hobby" : "Add hobby"} close={close} dismissOnBackdrop>
      <form
        className="hobby-editor"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await saveHobby(
              {
                name,
                category,
                project_name: project,
                measure_type: measure,
                unit,
                notes,
              },
              item?.id,
            );
            saved();
          } catch (x) {
            setError(x instanceof Error ? x.message : "Unable to save");
          }
        }}
      >
        <button type="button" className="sheet-close" onClick={close} aria-label="Close hobby editor">
          <X />
        </button>
        <p className="eyebrow">{item ? "EDIT" : "+ ADD"} HOBBY</p>
        <h2>{item ? "Hobby settings" : "What do you enjoy?"}</h2>
        <div className="hobby-grid">
          <label>
            Name
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Category
            <input
              placeholder="Creative, outdoors…"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
          </label>
          <label>
            Project (optional)
            <input
              placeholder="Album, garden, language…"
              value={project}
              onChange={(e) => setProject(e.target.value)}
            />
          </label>
          <label>
            Measure
            <select
              value={measure}
              onChange={(e) => change(e.target.value as Hobby["measure_type"])}
            >
              {Object.entries(labels).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Unit
            <input value={unit} onChange={(e) => setUnit(e.target.value)} />
          </label>
        </div>
        <label>
          Notes (optional)
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {error && <p className="goal-error" role="alert">{error}</p>}
        <button className="save-record" disabled={!name.trim() || !unit.trim()}>
          Save
        </button>
      </form>
    </DialogLayer>
  );
}
function LogEditor({
  data,
  entry,
  close,
  saved,
}: {
  data: HobbyData;
  entry?: HobbyEntry;
  close: () => void;
  saved: () => void;
}) {
  const [hobbyId, setHobbyId] = useState(
      entry?.hobby_id ?? data.hobbies[0]?.id ?? "",
    ),
    [amount, setAmount] = useState(
      entry?.amount == null ? "" : String(entry.amount),
    ),
    [occurred, setOccurred] = useState(
      local(entry ? new Date(entry.occurred_at) : new Date()),
    ),
    [note, setNote] = useState(entry?.note ?? ""),
    [goalIds, setGoalIds] = useState(entry?.goalIds ?? []),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    hobby = data.hobbies.find((x) => x.id === hobbyId);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveHobbyEntry(
        {
          hobby_id: hobbyId,
          amount: normaliseHobbyAmount(amount),
          unit: hobby?.unit ?? "",
          occurred_at: occurred,
          note,
          goalIds,
        },
        entry?.id,
      );
      saved();
    } catch (x) {
      setError(x instanceof Error ? x.message : "Unable to save");
    } finally {
      setBusy(false);
    }
  };
  return (
    <DialogLayer title={entry ? "Correct hobby entry" : "Log hobby"} close={close} dismissOnBackdrop busy={busy}>
      <form
        className="hobby-editor"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <button type="button" className="sheet-close" onClick={close} aria-label="Close hobby logger" disabled={busy}>
          <X />
        </button>
        <p className="eyebrow">{entry ? "CORRECT" : "LOG"} HOBBY</p>
        <h2>What did you do?</h2>
        <label>
          Hobby
          <select value={hobbyId} onChange={(e) => setHobbyId(e.target.value)}>
            {data.hobbies.map((x) => (
              <option value={x.id} key={x.id}>
                {x.name}
                {x.project_name ? ` · ${x.project_name}` : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="hobby-grid">
          <label>
            {hobby ? labels[hobby.measure_type] : "Amount"} (
            {hobby?.unit ?? "unit"})
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Optional"
            />
          </label>
          <label>
            Date and time
            <input
              type="datetime-local"
              value={occurred}
              onChange={(e) => setOccurred(e.target.value)}
            />
          </label>
        </div>
        <label>
          Note (optional)
          <textarea value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {data.goals.length > 0 && (
          <fieldset>
            <legend>Related Goals</legend>
            {data.goals.map((g) => (
              <label key={g.id}>
                <input
                  type="checkbox"
                  checked={goalIds.includes(g.id)}
                  onChange={() =>
                    setGoalIds(
                      goalIds.includes(g.id)
                        ? goalIds.filter((x) => x !== g.id)
                        : [...goalIds, g.id],
                    )
                  }
                />
                {g.title}
              </label>
            ))}
          </fieldset>
        )}
        {error && <p className="goal-error" role="alert">{error}</p>}
        <button className="save-record" disabled={busy || !hobbyId}>
          {busy ? "Saving…" : "Save"}
        </button>
      </form>
    </DialogLayer>
  );
}
export default function HobbiesModule({ query = "",initialEntryId }: { query?: string;initialEntryId?:string }) {
  const [data, setData] = useState<HobbyData>({
      hobbies: [],
      entries: [],
      goals: [],
    }),
    [editingHobby, setEditingHobby] = useState<Hobby | null | undefined>(),
    [editingEntry, setEditingEntry] = useState<HobbyEntry | null | undefined>(),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const load = async (openInitial=false) => {
    setLoading(true);
    try {
      const next=await loadHobbies();setData(next);if(openInitial&&initialEntryId)setEditingEntry(next.entries.find(entry=>entry.id===initialEntryId));
      setError("");
    } catch (x) {
      setError(x instanceof Error ? x.message : "Unable to load Hobbies");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load(true);
  }, [initialEntryId]);
  if (loading)
    return <div className="page-wrap tracker-loading">Loading Hobbies…</div>;
  const term = query.trim().toLowerCase(),
    hobbies = data.hobbies.filter((hobby) =>
      `${hobby.name} ${hobby.category ?? ""} ${hobby.project_name ?? ""}`
        .toLowerCase()
        .includes(term),
    ),
    hobbyIds = new Set(hobbies.map((hobby) => hobby.id)),
    entries = data.entries.filter(
      (entry) =>
        hobbyIds.has(entry.hobby_id) ||
        `${entry.note ?? ""}`.toLowerCase().includes(term),
    );
  return (
    <div className="page-wrap hobbies-v1">
      <header className="page-head">
        <div>
          <p className="eyebrow">HOBBIES</p>
          <h1>Hobbies</h1>
        </div>
        <div>
          <button className="text-button" onClick={() => setEditingHobby(null)}>
            <Plus /> Add Hobby
          </button>
          <button
            className="soft-button"
            disabled={!data.hobbies.length}
            onClick={() => setEditingEntry(null)}
          >
            <Plus /> Log Hobby
          </button>
        </div>
      </header>
      {error && <p className="goal-error" role="alert">{error}</p>}
      <section className="hobby-library">
        <h2>Your Hobbies</h2>
        <div>
          {hobbies.map((h) => (
            <article key={h.id}>
              <span>
                <Palette />
              </span>
              <button onClick={() => setEditingHobby(h)}>
                <h3>{h.name}</h3>
                <p>
                  {[
                    h.category,
                    h.project_name,
                    `${labels[h.measure_type]} · ${h.unit}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </button>
              <button
                aria-label={`Archive ${h.name}`}
                onClick={() =>
                  confirm(`Archive ${h.name}? Its History will remain.`) &&
                  archiveHobby(h.id).then(()=>load())
                }
              >
                <Archive />
              </button>
            </article>
          ))}
          {!hobbies.length && (
            <div className="empty-state">
              <Palette />
              <h2>{term ? "No matching Hobbies" : "Add your first Hobby"}</h2>
              {!term && (
                <p>Configure it once, then log each session quickly.</p>
              )}
            </div>
          )}
        </div>
      </section>
      <section className="hobby-history">
        <h2>History</h2>
        {entries.map((e) => {
          const h = data.hobbies.find((x) => x.id === e.hobby_id);
          return (
            <article key={e.id}>
              <button onClick={() => setEditingEntry(e)}>
                <div>
                  <small>
                    {new Date(e.occurred_at).toLocaleString()}
                    {e.corrected_at ? " · Corrected" : ""}
                  </small>
                  <h3>{h?.name ?? "Archived Hobby"}</h3>
                  <p>
                    {e.amount == null ? "Completed" : `${e.amount} ${e.unit}`}
                    {e.note ? ` · ${e.note}` : ""}
                  </p>
                </div>
              </button>
              <button
                aria-label="Remove entry"
                onClick={() =>
                  confirm(
                    "Remove this Hobby entry from History and Goal progress?",
                  ) && removeHobbyEntry(e.id).then(()=>load())
                }
              >
                <Trash2 />
              </button>
            </article>
          );
        })}
        {!entries.length && (
          <div className="empty-state">
            <Palette />
            <h2>
              {term ? "No matching Hobby entries" : "No Hobby entries yet"}
            </h2>
          </div>
        )}
      </section>
      {editingHobby !== undefined && (
        <HobbyEditor
          item={editingHobby ?? undefined}
          close={() => setEditingHobby(undefined)}
          saved={() => {
            setEditingHobby(undefined);
            load();
          }}
        />
      )}
      {editingEntry !== undefined && (
        <LogEditor
          data={data}
          entry={editingEntry ?? undefined}
          close={() => setEditingEntry(undefined)}
          saved={() => {
            setEditingEntry(undefined);
            load();
          }}
        />
      )}
    </div>
  );
}
import './hobbies.css';
