import { describe, expect, it } from "vitest";
import type { UsageRow } from "../lib/api";
import { dailySeconds, lastDays, topSites } from "./newTab";

const row = (day: string, domain: string, seconds: number, app = "big-app · Browser"): UsageRow => ({ day, app, domain, seconds });

describe("new-tab home data", () => {
  it("ranks big-app browser sites by total time, skipping other apps and empty domains", () => {
    const rows = [
      row("2026-12-12", "github.com", 600),
      row("2026-12-13", "github.com", 600),
      row("2026-12-13", "youtube.com", 900),
      row("2026-12-13", "", 5000),
      row("2026-12-13", "reddit.com", 9000, "Google Chrome"),
    ];
    expect(topSites(rows, 5)).toEqual(["github.com", "youtube.com"]);
    expect(topSites(rows, 1)).toEqual(["github.com"]);
  });

  it("sums big-app browser seconds per day, zero for days without rows", () => {
    const rows = [row("2026-12-13", "github.com", 60), row("2026-12-13", "", 30), row("2026-12-11", "a.com", 10), row("2026-12-13", "x.com", 99, "Safari")];
    expect(dailySeconds(rows, ["2026-12-11", "2026-12-12", "2026-12-13"])).toEqual([10, 0, 90]);
  });

  it("lists the last n local days, oldest first, ending today", () => {
    expect(lastDays(new Date(2026, 0, 2, 23, 30), 3)).toEqual(["2025-12-31", "2026-01-01", "2026-01-02"]);
  });

  it("topSites skips IP leftovers the log keeps, which are not sites", () => {
    const rows = [
      { day: "2026-01-01", app: "big-app · Browser", domain: "1.10", seconds: 900 },
      { day: "2026-01-01", app: "big-app · Browser", domain: "docs.rs", seconds: 10 },
    ];
    expect(topSites(rows, 5)).toEqual(["docs.rs"]);
  });
});
