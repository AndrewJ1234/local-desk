// Finance workspace (⌘6): Spending | Investing, both kept mounted so each keeps its field text.
import { useEffect, useState } from "react";
import { MoneyView } from "./MoneyView";
import { InvestView } from "./InvestView";
import { on } from "../lib/events";

type Tab = "spending" | "investing";

export function FinanceView() {
  const [tab, setTab] = useState<Tab>("spending");

  useEffect(() => {
    return on("money-log", () => setTab("spending"));
  }, []);

  // Shown in place of each view's title, so the switch names the page.
  const tabs = (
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
  );

  return (
    <div className="habits">
      <div className="habits-column">
        <div hidden={tab !== "spending"}>
          <MoneyView tabs={tabs} />
        </div>
        <div hidden={tab !== "investing"}>
          <InvestView active={tab === "investing"} tabs={tabs} />
        </div>
      </div>
    </div>
  );
}
