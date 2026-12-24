import { expect, test } from "vitest";
import { changeHistory } from "./changes.ts";

test("counts app changes and highlights separately across seven calendar days", () => {
  const en = { title: "Schedule the memo", detail: "Pick when to send it." };
  const { week, weeks } = changeHistory({
    activity: [
      { date: "2027-01-04", prs: [2, 3] },
      { date: "2027-01-03", prs: [1] },
      { date: "2026-12-28", prs: [4] },
    ],
    highlights: [{ date: "2027-01-04", kind: "new", prs: [2, 3], en, ar: en }],
  });
  expect(week).toHaveLength(7);
  expect(week[0]).toEqual({ date: "2026-12-29", changes: 0, highlights: 0 });
  expect(week[5]).toEqual({ date: "2027-01-03", changes: 1, highlights: 0 });
  expect(week[6]).toEqual({ date: "2027-01-04", changes: 2, highlights: 1 });
  expect([...weeks]).toEqual([
    ["2027-01-04", ["2027-01-04"]],
    ["2026-12-28", ["2027-01-03", "2026-12-28"]],
  ]);
});

test("shows no chart or week links without history", () => {
  const { week, weeks } = changeHistory({ activity: [], highlights: [] });
  expect(week).toEqual([]);
  expect(weeks.size).toBe(0);
});
