import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { openPane } from "../shell/panes";
import { shell } from "../shell/actions";
import { iso } from "../habits/stats";
import { describe, parseQuickAdd } from "../calendar/quickAdd";
import { Card, useRefresh } from "./Card";
import { ScheduleGrid } from "./ScheduleGrid";
import { timeText, viewDays, type SchedView } from "./schedule";
import "./calendar.css";

/** What a calendar section shows for an access state. */
export function calendarView(status: api.Access): "connect" | "settings" | "data" {
  return status === "granted" ? "data" : status === "denied" ? "settings" : "connect";
}

/** Today's events and reminders, fetched once and shared by Schedule and Reminders. */
export function useCalendarDay() {
  const [status, setStatus] = useState<api.Access>("granted");
  const [view, setView] = useState<api.DayView | null>(null);
  const [sources, setSources] = useState<api.CalSource[]>([]);

  const reload = useCallback(async () => {
    try {
      const s = await api.calendarStatus();
      setStatus(s);
      if (s !== "granted") return;
      const now = new Date();
      const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const d1 = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const [v, src] = await Promise.all([api.calendarDay(d0.getTime(), d1.getTime()), api.calendarSources()]);
      setView(v);
      setSources(src);
    } catch {
      // keep the last data
    }
  }, []);
  useRefresh(() => void reload(), 60_000);

  return { status, view, sources, reload };
}

const pad = (n: number) => String(n).padStart(2, "0");
/** ms → the value of a datetime-local (or date, when all-day) input, in local time. */
const toInput = (ms: number, allDay: boolean) => {
  const d = new Date(ms);
  return allDay ? iso(d) : `${iso(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** Input value → local ms. `new Date("YYYY-MM-DD")` would be UTC, so split the parts. */
const fromInput = (v: string) => {
  const [y, mo, d, h = 0, mi = 0] = v.split(/\D/).map(Number);
  return new Date(y, mo - 1, d, h, mi).getTime();
};

/** Two-step delete: first click arms ("Delete?"), a second within 3 s fires; disarms on timeout or when `key` changes. */
function useConfirm(key: string | undefined) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    setArmed(false);
    return () => clearTimeout(timer.current);
  }, [key]);
  return [
    armed,
    (act: () => void) => {
      clearTimeout(timer.current);
      if (armed) act();
      else timer.current = window.setTimeout(() => setArmed(false), 3000);
      setArmed(!armed);
    },
  ] as const;
}

const VIEW_KEY = "todayScheduleView";

export function ScheduleCard({ status, view, sources, reload }: ReturnType<typeof useCalendarDay>) {
  const [now, setNow] = useState(() => new Date());
  const [edit, setEdit] = useState<api.CalEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  // Hooks stay above the early returns below: access can flip to granted after the first render.
  const busy = useRef(false);
  const [armed, confirm] = useConfirm(edit?.id);
  const [sv, setSv] = useState<SchedView>(() => {
    const v = localStorage.getItem(VIEW_KEY);
    return v === "week" || v === "month" ? v : "day";
  });
  const [range, setRange] = useState<api.CalEvent[] | null>(null); // week/month events; day uses `view`

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  // Clear only on a view switch: a background reload keeps the old events on screen until the new ones land.
  useEffect(() => setRange(null), [sv]);
  // Refetch the wider range on a view switch and whenever today's data reloads.
  useEffect(() => {
    if (sv === "day" || status !== "granted") return;
    const days = viewDays(sv, new Date());
    const end = new Date(days[days.length - 1]);
    end.setDate(end.getDate() + 1);
    let live = true;
    api.calendarDay(days[0].getTime(), end.getTime()).then(
      (v) => live && setRange(v.events),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [sv, view, status]);

  const mode = calendarView(status);
  if (mode === "connect") return null; // the setup line carries "Connect Calendar"
  if (mode === "settings")
    return (
      <Card title="Schedule">
        <li>
          <button className="card-link card-faint" onClick={() => void api.calendarOpenSettings().catch(() => {})}>
            Open Settings to allow Calendar
          </button>
        </li>
      </Card>
    );

  const events = (sv === "day" ? view?.events : range) ?? [];
  const writable = sources.filter((s) => s.kind === "event" && s.writable);

  const open = (e: api.CalEvent) => {
    setEdit({ ...e });
    setError(null);
  };
  const close = () => {
    setEdit(null);
    setError(null);
  };
  // Ids change when an event's start moves, so drop the editor and reload after every write.
  const run = async (write: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await write();
      close();
      await reload();
    } catch (e) {
      setError(String(e));
    } finally {
      busy.current = false;
    }
  };
  const save = () => edit && void run(() => api.eventSave(edit));
  const remove = () => edit && void run(() => api.eventDelete(edit.id));
  const meetingNote = async () => {
    if (!edit) return;
    try {
      const path = await api.meetingNote(iso(new Date(edit.start_ms)), edit.title);
      shell.switchWorkspace("notes");
      openPane("notes", { kind: "editor", path });
    } catch (e) {
      setError(String(e));
    }
  };

  const quickAdd = async () => {
    if (busy.current) return;
    const q = parseQuickAdd(text, new Date());
    if (q.kind === "error") return;
    busy.current = true;
    try {
      if (q.kind === "event")
        await api.eventSave({ id: "", title: q.title, start_ms: q.start.getTime(), end_ms: q.end.getTime(), all_day: false, calendar_id: "", calendar: "", notes: "" });
      else
        await api.reminderSave({ id: "", title: q.title, due_ms: q.due?.getTime() ?? null, due_has_time: q.dueHasTime, completed: false, list_id: "", list: "", notes: "" });
      setText("");
      await reload();
    } catch {
      // keep the text so nothing is lost
    } finally {
      busy.current = false;
    }
  };

  const choose = (v: SchedView) => {
    setSv(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  const tabs = (
    <span className="today-tabs" role="group" aria-label="Schedule view">
      <span className="sched-title">Schedule</span>
      {(["day", "week", "month"] as const).map((v) => (
        <button key={v} aria-pressed={sv === v} onClick={() => choose(v)}>
          {v[0].toUpperCase() + v.slice(1)}
        </button>
      ))}
    </span>
  );

  return (
    <Card title={tabs} className="sched">
      <li className="sched-grid">
        <ScheduleGrid view={sv} days={viewDays(sv, now)} events={events} now={now} selected={edit?.id} onOpen={open} />
      </li>

      {edit && (
        <li
          className="sched-edit"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              close();
            }
          }}
        >
          <label>Title</label>
          <input
            autoFocus
            value={edit.title}
            onChange={(e) => setEdit({ ...edit, title: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              }
            }}
          />
          <label>All day</label>
          <input type="checkbox" checked={edit.all_day} onChange={(e) => setEdit({ ...edit, all_day: e.target.checked })} />
          <label>Starts</label>
          <input
            type={edit.all_day ? "date" : "datetime-local"}
            value={toInput(edit.start_ms, edit.all_day)}
            onChange={(e) => e.target.value && setEdit({ ...edit, start_ms: fromInput(e.target.value) })}
          />
          <label>Ends</label>
          <input
            type={edit.all_day ? "date" : "datetime-local"}
            value={toInput(edit.end_ms, edit.all_day)}
            onChange={(e) => e.target.value && setEdit({ ...edit, end_ms: fromInput(e.target.value) })}
          />
          <label>Calendar</label>
          <select value={edit.calendar_id} onChange={(e) => setEdit({ ...edit, calendar_id: e.target.value })}>
            {!writable.some((s) => s.id === edit.calendar_id) && <option value={edit.calendar_id}>{edit.calendar}</option>}
            {writable.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
          <label>Notes</label>
          <textarea rows={2} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
          <div className="sched-act">
            {error && <span className="sched-err">{error}</span>}
            <button className="card-link" onClick={() => void meetingNote()}>
              Open meeting note
            </button>
            <button className="card-link" onClick={() => confirm(remove)}>
              {armed ? "Delete?" : "Delete"}
            </button>
            <button onClick={save}>
              Save <kbd>↵</kbd>
            </button>
          </div>
        </li>
      )}

      <li className="sched-add">
        <input
          id="calendar-quick-add"
          className="card-input"
          value={text}
          placeholder={'Add: "lunch fri 1pm" or "remind me call mom 6pm"'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void quickAdd();
            } else if (e.key === "Escape") {
              setText("");
            }
          }}
        />
        {text.trim() && <span className="sched-preview">{describe(parseQuickAdd(text, new Date()), new Date())}</span>}
      </li>
    </Card>
  );
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const dayDiff = (d: Date, now: Date) =>
  Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);

/** The short due text for a reminder row, and whether it is overdue. */
export function dueLabel(r: api.CalReminder, now: Date): { text: string; late: boolean } {
  if (r.due_ms === null) return { text: "", late: false };
  const d = new Date(r.due_ms);
  const diff = dayDiff(d, now);
  if (r.due_has_time && sameDay(d, now)) return { text: timeText(d), late: d.getTime() < now.getTime() };
  const text =
    diff === -1 ? "yesterday" : diff === 0 ? "today" : diff === 1 ? "tomorrow" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return { text, late: diff < 0 };
}

/** Reminders not yet ticked; ids in `done` that are no longer listed don't count. */
export const remindersLeft = (reminders: api.CalReminder[], done: Set<string>) => reminders.filter((r) => !done.has(r.id)).length;

/** Select value that turns the list picker into a "new list" name field. */
const NEW_LIST = "\u0000new";

export function RemindersCard({ status, view, sources, reload }: ReturnType<typeof useCalendarDay>) {
  const [now, setNow] = useState(() => new Date());
  const [edit, setEdit] = useState<api.CalReminder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [text, setText] = useState("");
  const [listId, setListId] = useState(""); // "" = the default Reminders list
  const [newList, setNewList] = useState<string | null>(null); // the name being typed for a new list
  // Hooks stay above the early return below.
  const busy = useRef(false);
  const [armed, confirm] = useConfirm(edit?.id);

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const listed = view?.reminders;
  // Forget ticks for reminders a reload has dropped.
  useEffect(() => {
    const ids = new Set((listed ?? []).map((r) => r.id));
    setDone((d) => (Array.from(d).every((id) => ids.has(id)) ? d : new Set(Array.from(d).filter((id) => ids.has(id)))));
  }, [listed]);

  if (calendarView(status) !== "data") return null; // Schedule already shows how to connect

  const reminders = view?.reminders ?? [];
  const lists = sources.filter((s) => s.kind === "reminder" && s.writable);
  const close = () => {
    setEdit(null);
    setError(null);
  };
  const run = async (write: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await write();
      close();
      await reload();
    } catch (e) {
      setError(String(e));
    } finally {
      busy.current = false;
    }
  };
  const save = () => edit && edit.title.trim() && void run(() => api.reminderSave(edit));
  const remove = () => edit && void run(() => api.reminderDelete(edit.id));
  // Same parser as the schedule's quick add, read as a reminder: "call mom fri 6pm".
  const parsed = text.trim() ? parseQuickAdd(`remind me ${text}`, now) : null;
  const add = async () => {
    if (busy.current || parsed?.kind !== "reminder") return;
    busy.current = true;
    try {
      await api.reminderSave({ id: "", title: parsed.title, due_ms: parsed.due?.getTime() ?? null, due_has_time: parsed.dueHasTime, completed: false, list_id: listId, list: "", notes: "" });
      setText("");
      setError(null);
      await reload();
    } catch (e) {
      setError(String(e)); // keep the text so nothing is lost
    } finally {
      busy.current = false;
    }
  };
  const createList = async () => {
    if (busy.current || !newList?.trim()) return;
    busy.current = true;
    try {
      const made = await api.reminderListCreate(newList);
      setNewList(null);
      setListId(made.id);
      setError(null);
      await reload();
    } catch (e) {
      setError(String(e));
    } finally {
      busy.current = false;
    }
  };
  // The row stays struck through until the next reload drops it.
  const tick = async (id: string) => {
    try {
      await api.reminderSetDone(id, true);
      setDone((d) => new Set(d).add(id));
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <Card title="Reminders" meta={`${remindersLeft(reminders, done)} left`} className="rem">
      {reminders.length === 0 && <li className="card-faint">Nothing due.</li>}
      {error && !edit && (
        <li>
          <span className="sched-err">{error}</span>
        </li>
      )}
      {reminders.map((r) => {
        const due = dueLabel(r, now);
        const ticked = done.has(r.id);
        return (
          <li key={r.id} className={`rem-row${ticked ? " done" : ""}`}>
            <button className="rem-check" aria-label="Mark done" disabled={ticked} onClick={() => void tick(r.id)} />
            <button className="card-link card-grow rem-title" onClick={() => { setEdit({ ...r, completed: done.has(r.id) || r.completed }); setError(null); }}>
              {r.title}
            </button>
            {due.text && <span className={due.late ? "rem-due late" : "rem-due"}>{due.text}</span>}
          </li>
        );
      })}

      {edit && (
        <li
          className="sched-edit"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              close();
            }
          }}
        >
          <label>Title</label>
          <input
            autoFocus
            value={edit.title}
            onChange={(e) => setEdit({ ...edit, title: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              }
            }}
          />
          <label>Due</label>
          <input
            type="datetime-local"
            value={edit.due_ms === null ? "" : toInput(edit.due_ms, false)}
            onChange={(e) => setEdit({ ...edit, due_ms: e.target.value ? fromInput(e.target.value) : null, due_has_time: edit.due_ms === null || /T(?!00:00$)/.test(e.target.value) ? true : edit.due_has_time })}
          />
          <label>No time</label>
          <input type="checkbox" checked={!edit.due_has_time} onChange={(e) => setEdit({ ...edit, due_has_time: !e.target.checked })} />
          <label>List</label>
          <select value={edit.list_id} onChange={(e) => setEdit({ ...edit, list_id: e.target.value })}>
            {!lists.some((s) => s.id === edit.list_id) && <option value={edit.list_id}>{edit.list}</option>}
            {lists.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
          <label>Notes</label>
          <textarea rows={2} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
          <div className="sched-act">
            {error && <span className="sched-err">{error}</span>}
            <button className="card-link" onClick={() => confirm(remove)}>
              {armed ? "Delete?" : "Delete"}
            </button>
            <button onClick={save}>
              Save <kbd>↵</kbd>
            </button>
          </div>
        </li>
      )}

      <li className="sched-add rem-add">
        <input
          className="card-input"
          value={text}
          placeholder={'New reminder: "call mom fri 6pm"'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void add();
            } else if (e.key === "Escape") {
              setText("");
            }
          }}
        />
        {newList !== null ? (
          <input
            className="rem-list"
            autoFocus
            value={newList}
            placeholder="List name"
            aria-label="New list name"
            onChange={(e) => setNewList(e.target.value)}
            onBlur={() => setNewList(null)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void createList();
              } else if (e.key === "Escape") {
                setNewList(null);
              }
            }}
          />
        ) : (
          <select
            className="rem-list"
            aria-label="Reminder list"
            value={listId}
            onChange={(e) => (e.target.value === NEW_LIST ? setNewList("") : setListId(e.target.value))}
          >
            <option value="">Default list</option>
            {lists.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
            <option value={NEW_LIST}>New list…</option>
          </select>
        )}
        {parsed && <span className="sched-preview">{describe(parsed, now)}</span>}
      </li>
    </Card>
  );
}
