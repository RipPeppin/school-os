import { describe, expect, it } from "vitest";
import { schoolYearStart } from "./import-records.ts";

describe("schoolYearStart", () => {
  it.each([
    ["2026-12-16", "2026-08-01"],
    ["2027-07-31", "2026-08-01"],
    ["2027-08-01", "2027-08-01"],
  ])("puts %s in the year from %s", (today, start) => {
    expect(schoolYearStart(today)).toBe(start);
  });
});
