// Finance workspace (⌘5): Spending | Investing, both kept mounted so each keeps its field text.
import { useEffect, useState } from "react";
import { MoneyView } from "./MoneyView";
import { InvestView } from "./InvestView";

type Tab = "spending" | "investing";

export function FinanceView() {
  const [tab, setTab] = useState<Tab>("spending");

  useEffect(() => {
    const onLog = () => setTab("spending");
    window.addEventListener("big-app://money-log", onLog);
    return () => window.removeEventListener("big-app://money-log", onLog);
  }, []);

  return (
    <div className="habits">
      <div className="habits-column">
        <div className="seg finance-tabs" role="tablist">
          {(["spending", "investing"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "on" : ""}
              onClick={() => setTab(t)}
            >
              {t === "spending" ? "Spending" : "Investing"}
            </button>
          ))}
        </div>
        <div hidden={tab !== "spending"}>
          <MoneyView />
        </div>
        <div hidden={tab !== "investing"}>
          <InvestView active={tab === "investing"} />
        </div>
      </div>
    </div>
  );
}
