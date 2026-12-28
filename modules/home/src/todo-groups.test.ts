import { describe, expect, it } from "vitest";
import { SectionId, type TodoItem } from "@school-os/contract";
import { groupByDay, visibleGroups } from "./todo-groups.ts";

const TODAY = "2026-12-09";
const section = {
  id: SectionId.parse("math"),
  schoolId: "s",
  courseName: "Math 7",
  subject: "math",
  gradeLevel: 7,
  teacherIds: [],
  studentIds: [],
  room: "201",
  startsAt: 480,
  endsAt: 525,
  days: [1, 2, 3, 4, 5],
};
const item = (id: string, due: string, state: TodoItem["state"]): TodoItem => ({
  lineItem: {
    id,
    schoolId: "s",
    sectionId: SectionId.parse("math"),
    categoryId: "hw",
    gradingPeriodId: "q2",
    title: id,
    kind: "homework",
    assignedAt: "2026-10-01T08:00:00",
    dueAt: `${due}T23:59:00`,
    pointsPossible: 10,
    source: "assignments",
  },
  section,
  result: null,
  submission: "online",
  state,
});
const ids = (groups: { key: string; items: TodoItem[] }[]) =>
  groups.map((g) => [g.key, g.items.map((i) => i.lineItem.id)]);

const items = [
  item("later", "2026-12-30", "upcoming"),
  item("tomorrow-b", "2026-12-10", "upcoming"),
  item("late-new", "2026-12-08", "overdue"),
  item("today", "2026-12-09", "dueToday"),
  item("turned-in", "2026-12-09", "done"),
  item("late-old", "2026-11-01", "overdue"),
  item("tomorrow-a", "2026-12-10", "upcoming"),
];

describe("groupByDay", () => {
  it("puts missing work first, then one group per day, and drops done work", () => {
    expect(ids(groupByDay(items))).toEqual([
      ["missing", ["late-old", "late-new"]],
      ["2026-12-09", ["today"]],
      ["2026-12-10", ["tomorrow-b", "tomorrow-a"]],
      ["2026-12-30", ["later"]],
    ]);
  });

  it("returns nothing when all work is done", () => {
    expect(groupByDay([item("a", TODAY, "done")])).toEqual([]);
  });
});

describe("visibleGroups", () => {
  const all = groupByDay(items);

  it("shows missing work and the next week, and counts what it folds away", () => {
    const { groups, hidden } = visibleGroups(all, { today: TODAY, showAll: false });
    expect(groups.map((g) => g.key)).toEqual(["missing", "2026-12-09", "2026-12-10"]);
    expect(hidden).toBe(1);
  });

  it("shows everything once asked", () => {
    expect(visibleGroups(all, { today: TODAY, showAll: true })).toEqual({ groups: all, hidden: 0 });
  });

  it("cuts to a row limit across groups", () => {
    const { groups, hidden } = visibleGroups(all, { today: TODAY, limit: 3, showAll: false });
    expect(ids(groups)).toEqual([
      ["missing", ["late-old", "late-new"]],
      ["2026-12-09", ["today"]],
    ]);
    expect(hidden).toBe(0);
  });
});
