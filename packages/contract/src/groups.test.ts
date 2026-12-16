import { describe, expect, it } from "vitest";
import { meetsOn } from "./modules/groups.ts";

describe("meetsOn (issue 511)", () => {
  // 2026-12-14 is a Monday, 2026-12-20 a Sunday.
  const schedule = {
    days: [1, 7],
    startsAt: 900,
    endsAt: 960,
    startsOn: "2026-12-14",
    endsOn: "2026-12-20",
  };
  it("is true on the group's days within its dates, and any day with no schedule", () => {
    expect(meetsOn(schedule, "2026-12-14")).toBe(true);
    expect(meetsOn(schedule, "2026-12-20")).toBe(true);
    expect(meetsOn(schedule, "2026-12-15")).toBe(false);
    expect(meetsOn(schedule, "2026-12-07")).toBe(false);
    expect(meetsOn(schedule, "2026-12-21")).toBe(false);
    expect(meetsOn(null, "2026-12-15")).toBe(true);
  });
});
