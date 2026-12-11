import { afterEach, describe, expect, it } from "vitest";

import { addDays, now, setNow, startClockAt, todayIn, wallTimeIn } from "./clock.ts";

// Issue 312: the school's day and wall time come from its own zone, not UTC or the server's.
describe("the school's day and wall time", () => {
  afterEach(() => setNow(undefined));
  const ny = "America/New_York";

  it("stays on the school's day after midnight UTC", () => {
    setNow("2026-12-10T03:30:00Z");
    expect(todayIn(ny)).toBe("2026-12-09");
    expect(wallTimeIn(ny)).toBe("2026-12-09T22:30:00");
    setNow("2026-12-10T05:00:00Z");
    expect(todayIn(ny)).toBe("2026-12-10");
    expect(wallTimeIn(ny)).toBe("2026-12-10T00:00:00");
  });

  it("follows the daylight-saving changes", () => {
    setNow("2026-03-08T06:59:59Z");
    expect(wallTimeIn(ny)).toBe("2026-03-08T01:59:59");
    setNow("2026-03-08T07:00:00Z");
    expect(wallTimeIn(ny)).toBe("2026-03-08T03:00:00");
    setNow("2026-11-01T05:30:00Z");
    expect(wallTimeIn(ny)).toBe("2026-11-01T01:30:00");
    setNow("2026-11-01T06:30:00Z");
    expect(wallTimeIn(ny)).toBe("2026-11-01T01:30:00");
  });

  it("adds whole days across a daylight-saving change and a month end", () => {
    expect(addDays("2026-03-07", 1)).toBe("2026-03-08");
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
    expect(addDays("2026-11-01", -1)).toBe("2026-10-31");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });
});

describe("a development clock started at the fake school's day (CLOCK_START)", () => {
  afterEach(() => startClockAt(new Date().toISOString()));

  it("reads that instant, then runs on", async () => {
    startClockAt("2026-12-09T15:00:00Z");
    const first = now().getTime();
    expect(Math.abs(first - Date.parse("2026-12-09T15:00:00Z"))).toBeLessThan(1000);
    await new Promise((r) => setTimeout(r, 20));
    expect(now().getTime()).toBeGreaterThan(first);
  });
});
