import { describe, expect, it } from "vitest";
import { days, eventTimes, isoDate, parseLocal, step, viewRange } from "./dates.ts";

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

describe("a shared event's times (issue 360)", () => {
  const day = { startDate: "2026-12-14", endDate: "", startTime: "", endTime: "" };
  it("makes an event with no start time, or ticked all day, last whole days", () => {
    const whole = { allDay: true, startsAt: "2026-12-14T00:00:00", endsAt: "2026-12-14T00:00:00" };
    expect(eventTimes({ ...day, allDay: false })).toEqual(whole);
    expect(eventTimes({ ...day, allDay: true, startTime: "09:00", endTime: "08:00" })).toEqual(
      whole,
    );
  });
  it("keeps the times of a timed event, and an empty end takes the start", () => {
    expect(
      eventTimes({
        ...day,
        allDay: false,
        startTime: "09:00",
        endDate: "2026-12-15",
        endTime: "11:30",
      }),
    ).toEqual({ allDay: false, startsAt: "2026-12-14T09:00:00", endsAt: "2026-12-15T11:30:00" });
    expect(eventTimes({ ...day, allDay: false, startTime: "09:00" })).toEqual({
      allDay: false,
      startsAt: "2026-12-14T09:00:00",
      endsAt: "2026-12-14T09:00:00",
    });
  });
  it("refuses an event that ends before it starts", () => {
    expect(eventTimes({ ...day, allDay: false, startTime: "09:00", endTime: "08:00" })).toBeNull();
    expect(eventTimes({ ...day, allDay: true, endDate: "2026-12-13" })).toBeNull();
  });
});
