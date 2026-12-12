// Finance workspace (step 5, part 1): say or type purchases, see the month. Calm, like Habits.
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../lib/api";
import type { MoneyData } from "../lib/api";
import { iso } from "../habits/stats";
import { formatCents, parseEntries } from "./parse";
import { prevMonthRange, summarise, vsLastMonth } from "./totals";
import { on } from "../lib/events";

const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const dayLabel = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
};

export function MoneyView(props: { tabs: ReactNode }) {
  const [month, setMonth] = useState(() => monthStart(new Date()));
  const [data, setData] = useState<MoneyData>({ entries: [], accounts: [], budget_cents: null });
  const [lastCents, setLastCents] = useState(0);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const end = new Date(month.getFullYear(), month.getMonth() + 1, 0);
      const prev = prevMonthRange(month, new Date());
      const [cur, last] = await Promise.all([api.moneyData(iso(month), iso(end)), api.moneyData(prev.from, prev.to)]);
      setData(cur);
      setLastCents(summarise(last.entries, []).total);
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onLog = () => {
      setMonth(monthStart(new Date()));
      setTimeout(() => field.current?.focus(), 0); // after the workspace stops being inert
    };
    return on("money-log", onLog);
  }, []);

  const drafts = useMemo(() => parseEntries(text, data.accounts, new Date()), [text, data.accounts]);
  const ready = drafts.length > 0 && drafts.every((d) => d.cents > 0 && d.item);
  const s = summarise(data.entries, data.accounts);
  const budget = data.budget_cents;
  const over = budget !== null && s.total > budget;
  const vs = vsLastMonth(s.total, lastCents);
  const prevName = new Date(month.getFullYear(), month.getMonth() - 1, 1).toLocaleDateString("en-US", { month: "short" });
  const isThisMonth = iso(month) === iso(monthStart(new Date()));

  const save = async () => {
    if (!ready) return;
    try {
      await api.moneyAdd(drafts);
      setText("");
      await load();
    } catch (e) {
      setError(String(e));
    }
  };

  const remove = async (id: number) => {
    try {
      await api.moneyDelete(id);
      await load();
    } catch (e) {
      setError(String(e));
    }
  };

  const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));

  return (
    <>
      <header className="habits-header">
        {props.tabs}
        <div className="money-month">
          <button aria-label="Previous month" onClick={() => shift(-1)}>
            ‹
          </button>
          <span>{month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>
          <button aria-label="Next month" disabled={isThisMonth} onClick={() => shift(1)}>
            ›
          </button>
        </div>
      </header>
      {error && <p className="habits-error">{error}</p>}

      <div className="money-total">
        <span className={over ? "money-big needs" : "money-big"}>{formatCents(s.total)}</span>
        <span className="money-of">
          {budget !== null ? (
            `of ${formatCents(budget)} budget`
          ) : (
            <>
              spent ·{" "}
              <button className="habits-link" onClick={() => setSheet(true)}>
                Set a budget
              </button>
            </>
          )}
        </span>
        {vs && (
          <span className="money-of">
            {vs.up ? "↑" : "↓"} {vs.pct}% vs {prevName}
          </span>
        )}
      </div>
      {budget !== null && (
        <span className="habits-meter money-meter">
          <span
            className={over ? "needs" : "on"}
            style={{ width: `${Math.min(100, Math.round((s.total / budget) * 100))}%` }}
          />
        </span>
      )}

      <div className="habits-label">
        Log a purchase
        <button className="habits-link" onClick={() => setSheet(true)}>
          Accounts and budget
        </button>
      </div>
      <div className="habits-card money-entry">
        <input
          ref={field}
          value={text}
          placeholder="Lunch $24 on Amex, Sam owes me · click here, double-tap right ⌥, say it"
          aria-label="Purchases to log"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
            if (e.key === "Escape") setText("");
          }}
        />
        {drafts.length > 0 && (
          <ul className="money-drafts">
            {drafts.map((d, i) => (
              <li key={i}>
                <span className="money-day">{dayLabel(d.day)}</span>
                <span className={d.item ? "money-item" : "money-item needs"}>{d.item || "Needs a product"}</span>
                <span className="habits-note">{d.account}</span>
                {d.owed_by && <span className="habits-note">owed by {d.owed_by}</span>}
                <span className={d.cents ? "habits-value" : "habits-value needs"}>
                  {d.cents ? formatCents(d.cents) : "Needs a price"}
                </span>
              </li>
            ))}
            <li className="money-hint">{ready ? "Return saves." : "Fix the text above to save."}</li>
          </ul>
        )}
      </div>

      {s.byAccount.length > 0 && (
        <>
          <div className="habits-label">By account</div>
          <ul className="habits-card">
            {s.byAccount.map(([a, c]) => (
              <li key={a}>
                <span className="habits-name">{a}</span>
                <span className="habits-value">{formatCents(c)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {s.days.length === 0 ? (
        <p className="habits-focus">Nothing logged this month.</p>
      ) : (
        s.days.map(([day, es]) => (
          <div key={day}>
            <div className="habits-label">{dayLabel(day)}</div>
            <ul className="habits-card">
              {es.map((e) => (
                <li key={e.id} className="money-row">
                  <span className="money-time">{e.time}</span>
                  <span className="money-item">{e.item}</span>
                  <span className="habits-note">{e.account}</span>
                  {e.owed_by && <span className="habits-note">owed by {e.owed_by}</span>}
                  <span className="habits-value">{formatCents(e.cents)}</span>
                  <button className="money-delete" aria-label={`Delete ${e.item}`} onClick={() => void remove(e.id)}>
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {sheet && (
        <MoneySettings
          accounts={data.accounts}
          budget={budget}
          onClose={(changed) => {
            setSheet(false);
            if (changed) void load();
          }}
        />
      )}
    </>
  );
}

function MoneySettings(props: { accounts: string[]; budget: number | null; onClose: (changed: boolean) => void }) {
  const [names, setNames] = useState(props.accounts.join("\n"));
  const [budget, setBudget] = useState(props.budget === null ? "" : String(props.budget / 100));
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const dollars = budget.trim() === "" ? null : Number(budget.replace(/[$,]/g, ""));
    if (dollars !== null && !(dollars > 0)) return setError("The budget must be a number above 0, or empty.");
    try {
      await api.moneyAccountsSet(names.split("\n"));
      await api.moneyBudgetSet(dollars === null ? null : Math.round(dollars * 100));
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
        <h2>Accounts and budget</h2>
        <label>
          Accounts and cards, one per line
          <textarea
            rows={5}
            value={names}
            placeholder={"Chase checking\nAmex Gold"}
            onChange={(e) => setNames(e.target.value)}
          />
        </label>
        <label>
          Monthly budget in dollars
          <input
            value={budget}
            placeholder="Optional"
            inputMode="decimal"
            onChange={(e) => setBudget(e.target.value)}
          />
        </label>
        {error && <p className="habits-error">{error}</p>}
        <div className="sheet-actions">
          <span />
          <span>
            <button type="button" onClick={() => props.onClose(false)}>
              Cancel
            </button>
            <button type="submit" className="sheet-primary">
              Save
            </button>
          </span>
        </div>
      </form>
    </div>
  );
}
