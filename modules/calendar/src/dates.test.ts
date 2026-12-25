import { describe, expect, it } from "vitest";
import { days, isoDate, parseLocal, step, viewRange } from "./dates.ts";

describe("calendar date ranges", () => {
  it("fills whole weeks around a month", () => {
    // December 2026 starts on a Tuesday and ends on a Thursday.
    const { start, end } = viewRange("month", new Date(2026, 11, 9));
    expect(start).toEqual(new Date(2026, 10, 29));
    expect(end).toEqual(new Date(2027, 0, 3));
    expect(days(start, end)).toHaveLength(35);
  });

  it("covers Sunday to Saturday in week view", () => {
    const { start, end } = viewRange("week", new Date(2026, 11, 9, 15));
    expect(start).toEqual(new Date(2026, 11, 6));
    expect(end).toEqual(new Date(2026, 11, 13));
  });

  it("round-trips school dates and wall times in local time", () => {
    expect(isoDate(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
    expect(parseLocal("2026-12-11")).toEqual(new Date(2026, 11, 11));
    expect(parseLocal("2026-12-11T13:00:00")).toEqual(new Date(2026, 11, 11, 13));
  });

  it("steps months without skipping short ones", () => {
    expect(step("month", new Date(2027, 0, 31), 1)).toEqual(new Date(2027, 1, 1));
    expect(step("month", new Date(2027, 0, 31), -1)).toEqual(new Date(2026, 11, 1));
  });
});
