// Add or edit one habit. A sheet over the Habits view; archive keeps the history, delete removes it.
import { useState } from "react";
import * as api from "../lib/api";
import type { Habit } from "../lib/api";

const BLANK: Habit = {
  id: 0,
  name: "",
  note: "",
  kind: "marked",
  rhythm: "daily",
  goal: 7,
  direction: null,
  limit_min: null,
  targets: [],
  archived: false,
};

/** "https://www.X.com/home" → "x.com"; app names ("Code") stay as typed. */
export function normaliseTarget(t: string): string {
  const s = t.trim();
  if (!s.includes(".") || /\s/.test(s)) return s;
  return s
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#:]/)[0];
}

export function HabitEdit(props: { habit: Habit | null; onClose: (changed: boolean) => void }) {
  const [h, setH] = useState<Habit>(props.habit ?? BLANK);
  const [targets, setTargets] = useState(h.targets.join(", "));
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = (patch: Partial<Habit>) => setH((prev) => ({ ...prev, ...patch }));

  const save = async () => {
    const measured = h.kind === "measured";
    const out: Habit = {
      ...h,
      name: h.name.trim(),
      rhythm: measured ? "daily" : h.rhythm,
      goal: measured ? 0 : h.rhythm === "weekly" ? 1 : h.goal,
      direction: measured ? (h.direction ?? "less") : null,
      limit_min: measured && h.direction === "limit" ? (h.limit_min ?? 30) : null,
      targets: measured ? targets.split(",").map(normaliseTarget).filter(Boolean) : [],
    };
    if (measured && !out.targets.length) return setError("Add at least one app or site.");
    try {
      await api.habitSave(out);
      props.onClose(true);
    } catch (e) {
      setError(String(e));
    }
  };

  const remove = async (how: "archive" | "delete") => {
    try {
      await (how === "archive" ? api.habitArchive(h.id) : api.habitDelete(h.id));
      props.onClose(true);
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="sheet-backdrop" onClick={() => props.onClose(false)}>
      <form
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && props.onClose(false)}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h2>{h.id ? "Edit habit" : "New habit"}</h2>
        <label>
          Name
          <input autoFocus value={h.name} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label>
          Note
          <input value={h.note} placeholder="Optional" onChange={(e) => set({ note: e.target.value })} />
        </label>
        <div className="seg sheet-seg">
          <button type="button" className={h.kind === "marked" ? "on" : ""} onClick={() => set({ kind: "marked" })}>
            I mark it
          </button>
          <button type="button" className={h.kind === "measured" ? "on" : ""} onClick={() => set({ kind: "measured" })}>
            Screen time
          </button>
        </div>
        {h.kind === "marked" ? (
          <>
            <label>
              How often
              <select value={h.rhythm} onChange={(e) => set({ rhythm: e.target.value as Habit["rhythm"] })}>
                <option value="daily">Days per week</option>
                <option value="weekly">Once a week</option>
              </select>
            </label>
            {h.rhythm === "daily" && (
              <label>
                Goal
                <select value={h.goal} onChange={(e) => set({ goal: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? "day" : "days"} a week
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        ) : (
          <>
            <label>
              Apps or sites
              <input value={targets} placeholder="instagram.com, Code" onChange={(e) => setTargets(e.target.value)} />
            </label>
            <label>
              Direction
              <select
                value={h.direction ?? "less"}
                onChange={(e) => set({ direction: e.target.value as NonNullable<Habit["direction"]> })}
              >
                <option value="less">Less is better</option>
                <option value="limit">Fine up to a limit</option>
                <option value="more">More is better</option>
              </select>
            </label>
            {h.direction === "limit" && (
              <label>
                Minutes a day
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={h.limit_min ?? 30}
                  onChange={(e) => set({ limit_min: Number(e.target.value) })}
                />
              </label>
            )}
          </>
        )}
        {error && <p className="habits-error">{error}</p>}
        {h.id > 0 && (
          <p className="habits-note">Archive hides the habit and keeps its history. Delete removes both for good.</p>
        )}
        <div className="sheet-actions">
          {h.id ? (
            <span>
              <button type="button" onClick={() => void remove("archive")}>
                Archive
              </button>
              <button
                type="button"
                className="sheet-danger"
                onClick={() => (confirmDelete ? void remove("delete") : setConfirmDelete(true))}
              >
                {confirmDelete ? "Delete for good" : "Delete"}
              </button>
            </span>
          ) : (
            <span />
          )}
          <span>
            <button type="button" onClick={() => props.onClose(false)}>
              Cancel
            </button>
            <button type="submit" className="sheet-primary" disabled={!h.name.trim()}>
              Save
            </button>
          </span>
        </div>
      </form>
    </div>
  );
}
