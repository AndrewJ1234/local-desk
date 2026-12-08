import { describe, expect, it } from "vitest";
import { calendarView } from "./CalendarCard";

describe("calendarView", () => {
  it("maps access to what the card shows", () => {
    expect(calendarView("notdetermined")).toBe("connect");
    expect(calendarView("denied")).toBe("settings");
    expect(calendarView("granted")).toBe("data");
  });
});
