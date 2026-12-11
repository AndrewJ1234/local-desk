import type { CalEvent } from "../lib/api";
import { dayBlocks, dayWindow, hourSpan, onDay, timeText, type SchedView } from "./schedule";

const PX = 34; // one hour, in pixels
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const hourLabel = (h: number) => (h === 0 || h === 24 ? "12 am" : h === 12 ? "noon" : `${h % 12} ${h < 12 ? "am" : "pm"}`);

interface Props {
  view: SchedView;
  days: Date[];
  events: CalEvent[];
  now: Date;
  selected?: string;
  onOpen: (e: CalEvent) => void;
}

/** The schedule as an hour grid (day, week) or a month of day cells; clicking an event opens the editor. */
export function ScheduleGrid({ view, days, events, now, selected, onOpen }: Props) {
  const t = now.getTime();
  const cls = (e: CalEvent) => `sg-ev${e.end_ms <= t ? " past" : ""}${selected === e.id ? " sel" : ""}`;

  if (view === "month") {
    const month = days[10].getMonth(); // a day well inside the month
    return (
      <div className="sg-month">
        {WEEKDAYS.map((w) => (
          <div key={w} className="sg-wd">
            {w}
          </div>
        ))}
        {days.map((d) => {
          const list = onDay(events, d);
          return (
            <div key={d.getTime()} className={`sg-cell${d.getMonth() === month ? "" : " out"}${sameDay(d, now) ? " today" : ""}`}>
              <span className="sg-num">{d.getDate()}</span>
              {list.slice(0, 2).map((e) => (
                <button key={e.id} className={cls(e)} onClick={() => onOpen(e)}>
                  {e.title}
                </button>
              ))}
              {list.length > 2 && <span className="sg-more">{list.length - 2} more</span>}
            </div>
          );
        })}
      </div>
    );
  }

  const timed = events.filter((e) => !e.all_day);
  const allDay = events.filter((e) => e.all_day);
  const [lo, hi] = view === "day" ? dayWindow(now) : hourSpan(timed, days);
  // Day view hides events after the window; name the next one so nothing is lost.
  const end = new Date(now).setHours(hi, 0, 0, 0);
  const later = view === "day" ? timed.filter((e) => e.start_ms >= end && sameDay(new Date(e.start_ms), now)) : [];
  const cols = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };
  const nowH = now.getHours() + now.getMinutes() / 60;

  return (
    <div className="sg">
      {view === "week" && (
        <div className="sg-head" style={cols}>
          {days.map((d, i) => (
            <span key={i} className={sameDay(d, now) ? "today" : ""}>
              {WEEKDAYS[i]} {d.getDate()}
            </span>
          ))}
        </div>
      )}
      {allDay.length > 0 && (
        <div className="sg-allday" style={cols}>
          {days.map((d) => (
            <div key={d.getTime()}>
              {onDay(allDay, d).map((e) => (
                <button key={e.id} className={cls(e)} onClick={() => onOpen(e)}>
                  {e.title}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="sg-body" style={{ height: (hi - lo) * PX }}>
        {Array.from({ length: hi - lo - 1 }, (_, i) => (
          <span key={i} className="sg-hour" style={{ top: (i + 1) * PX }}>
            {hourLabel(lo + i + 1)}
          </span>
        ))}
        <div className="sg-cols" style={cols}>
          {days.map((d) => (
            <div key={d.getTime()} className="sg-col">
              {dayBlocks(timed, d)
                .filter((b) => b.end > lo && b.start < hi)
                .map((b) => ({ ...b, start: Math.max(b.start, lo), end: Math.min(b.end, hi) }))
                .map((b) => (
                <button
                  key={b.event.id}
                  className={cls(b.event)}
                  title={b.event.title}
                  style={{
                    top: (b.start - lo) * PX + 1,
                    height: (b.end - b.start) * PX - 2,
                    left: `${(b.lane / b.lanes) * 100}%`,
                    width: `${100 / b.lanes}%`,
                  }}
                  onClick={() => onOpen(b.event)}
                >
                  {b.event.title}
                  {view === "day" && (
                    <small>
                      {timeText(new Date(b.event.start_ms))} – {timeText(new Date(b.event.end_ms))}
                      {b.event.calendar && ` · ${b.event.calendar}`}
                    </small>
                  )}
                </button>
              ))}
              {sameDay(d, now) && nowH >= lo && nowH <= hi && <div className="sg-now" style={{ top: (nowH - lo) * PX }} />}
            </div>
          ))}
        </div>
      </div>
      {later.length > 0 && (
        <button className="sg-later" onClick={() => onOpen(later[0])}>
          Later: {timeText(new Date(later[0].start_ms))} {later[0].title}
          {later.length > 1 && ` +${later.length - 1} more`}
        </button>
      )}
    </div>
  );
}
