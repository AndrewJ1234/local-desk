import { useCallback, useEffect, useState } from "react";
import * as api from "../lib/api";
import { openPane } from "../shell/panes";
import { shell } from "../shell/actions";
import { iso } from "../habits/stats";
import { describe, parseQuickAdd } from "../calendar/quickAdd";
import { layout, nowOffset } from "../calendar/dayGrid";
import { Card, useRefresh } from "./Card";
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

const HOUR_PX = 24;
const hourLabel = (h: number, withSuffix: boolean) => `${h % 12 || 12}${withSuffix ? (h % 24 < 12 ? " am" : " pm") : ""}`;
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}`;
};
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

export function ScheduleCard({ status, view, sources, reload }: ReturnType<typeof useCalendarDay>) {
  const [now, setNow] = useState(() => new Date());
  const [edit, setEdit] = useState<api.CalEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const mode = calendarView(status);
  if (mode === "connect")
    return (
      <Card title="Schedule">
        <li>
          <span className="card-grow card-faint">Connect your Mac calendar</span>
          <button onClick={() => void api.calendarRequestAccess().then(reload, () => {})}>Allow</button>
        </li>
      </Card>
    );
  if (mode === "settings")
    return (
      <Card title="Schedule">
        <li>
          <button className="card-link card-faint" onClick={() => void api.calendarOpenSettings().catch(() => {})}>
            Calendar access is off — open System Settings
          </button>
        </li>
      </Card>
    );

  const events = view?.events ?? [];
  const byId = new Map(events.map((e) => [e.id, e]));
  const { allDay, blocks, range } = layout(events, now);
  const span = range.endHour - range.startHour;
  const line = nowOffset(now, range);
  const t = now.getTime();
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
    try {
      await write();
      close();
      await reload();
    } catch (e) {
      setError(String(e));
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
    const q = parseQuickAdd(text, new Date());
    if (q.kind === "error") return;
    try {
      if (q.kind === "event")
        await api.eventSave({ id: "", title: q.title, start_ms: q.start.getTime(), end_ms: q.end.getTime(), all_day: false, calendar_id: "", calendar: "", notes: "" });
      else
        await api.reminderSave({ id: "", title: q.title, due_ms: q.due?.getTime() ?? null, due_has_time: q.dueHasTime, completed: false, list_id: "", list: "", notes: "" });
      setText("");
      await reload();
    } catch {
      // keep the text so nothing is lost
    }
  };

  const labels: number[] = [];
  for (let h = range.startHour; h < range.endHour; h += 2) labels.push(h);
  const state = (e: api.CalEvent) => (e.end_ms <= t ? " past" : e.start_ms <= t ? " now" : "");

  return (
    <Card title="Schedule" meta={`${hourLabel(range.startHour, true)} – ${hourLabel(range.endHour, true)}`} className="sched">
      {allDay.length > 0 && (
        <li className="sched-allday">
          {allDay.map((id) => {
            const e = byId.get(id)!;
            return (
              <button key={id} className={`sched-chip${edit?.id === id ? " sel" : ""}`} onClick={() => open(e)}>
                {e.title}
              </button>
            );
          })}
        </li>
      )}
      <li className="sched-hours" style={{ height: span * HOUR_PX }}>
        {labels.map((h, i) => (
          <div key={h} className="sched-hr" style={{ top: (h - range.startHour) * HOUR_PX }}>
            <span>{hourLabel(h, i === 0 || (h >= 12 && labels[i - 1] < 12))}</span>
          </div>
        ))}
        {blocks.map((b) => {
          const e = byId.get(b.id)!;
          return (
            <button
              key={b.id}
              className={`sched-blk${state(e)}${edit?.id === b.id ? " sel" : ""}`}
              style={{
                top: `${b.top * 100}%`,
                height: `${b.height * 100}%`,
                left: `calc(6px + (100% - 10px) * ${b.col / b.cols})`,
                width: `calc((100% - 10px) / ${b.cols} - 2px)`,
              }}
              onClick={() => open(e)}
            >
              {e.title}
              <small>{clock(e.start_ms)}</small>
            </button>
          );
        })}
        {line !== null && <div className="sched-now" style={{ top: `${line * 100}%` }} />}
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
            <button className="card-link" onClick={remove}>
              Delete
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
