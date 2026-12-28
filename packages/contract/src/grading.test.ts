import { LineItem, type Category, type Result } from "./modules/gradebook.ts";
import { PersonId, SectionId } from "./schemas.ts";
import { describe, expect, it } from "vitest";

import { GradeInput, ownDueDates } from "./assignments.ts";
import {
  gradeMove,
  gradeWorkings,
  countedScore,
  handInStatus,
  letterFor,
  noRules,
  onTodoList,
  todoState,
  trendWithFinal,
  TURNED_IN,
  weightedPercent,
} from "./grading.ts";

const scale = [
  { label: "A", min: 90 },
  { label: "B", min: 80 },
  { label: "F", min: 0 },
];
const cat = (id: string, weight: number, dropLowest = 0) =>
  ({
    id,
    schoolId: "s",
    sectionId: SectionId.parse("x"),
    name: id,
    weight,
    dropLowest,
  }) satisfies Category;
const item = (id: string, categoryId: string, pointsPossible = 10) =>
  ({
    id,
    schoolId: "s",
    sectionId: SectionId.parse("x"),
    categoryId,
    gradingPeriodId: "q2",
    title: id,
    kind: "homework",
    assignedAt: "2026-12-01T08:00:00",
    dueAt: "2026-12-02T23:59:00",
    pointsPossible,
    source: "assignments",
  }) satisfies LineItem;
const result = (
  lineItemId: string,
  score: number | null,
  status: Result["status"] = "graded",
  submittedAt: string | null = null,
) =>
  ({
    id: `r-${lineItemId}`,
    schoolId: "s",
    lineItemId,
    studentId: PersonId.parse("st"),
    status,
    score,
    submittedAt,
    gradedAt: null,
  }) satisfies Result;

describe("weightedPercent", () => {
  const categories = [cat("hw", 0.4), cat("test", 0.6)];
  const items = [item("h1", "hw"), item("h2", "hw"), item("t1", "test", 100)];

  it("weights categories", () => {
    // hw 15/20 = 75%, test 90% → 0.4*75 + 0.6*90 = 84
    expect(
      weightedPercent(
        categories,
        items,
        [result("h1", 10), result("h2", 5), result("t1", 90)],
        noRules,
        [],
      ),
    ).toBe(84);
  });

  it("scales up when a category has nothing graded", () => {
    expect(weightedPercent(categories, items, [result("h1", 8)], noRules, [])).toBe(80);
  });

  it("counts missing work as zero and skips excused and ungraded work", () => {
    const results = [
      result("h1", 10),
      result("h2", null, "missing"),
      result("t1", null, "excused"),
    ];
    expect(weightedPercent(categories, items, results, noRules, [])).toBe(50);
    expect(
      weightedPercent(categories, items, [result("h1", null, "submitted")], noRules, []),
    ).toBeNull();
  });

  it("is null with no results, never zero", () => {
    expect(weightedPercent(categories, items, [], noRules, [])).toBeNull();
  });
});

describe("drop lowest scores (issue 204)", () => {
  const items = [item("h1", "hw"), item("h2", "hw", 20), item("h3", "hw")];
  const results = [result("h1", 2), result("h2", 18), result("h3", 9)];

  it("drops a category's lowest scores by percent", () => {
    // h1 20% is dropped: (18 + 9) / 30 = 90
    expect(weightedPercent([cat("hw", 1, 1)], items, results, noRules, [])).toBe(90);
  });

  it("always keeps one score", () => {
    // Dropping 5 of 2 keeps the best one, h2 18/20
    expect(
      weightedPercent([cat("hw", 1, 5)], items, [result("h1", 2), result("h2", 18)], noRules, []),
    ).toBe(90);
  });

  it("drops missing work like any other score", () => {
    const withMissing = [result("h1", null, "missing"), result("h3", 8)];
    expect(weightedPercent([cat("hw", 1, 1)], items, withMissing, noRules, [])).toBe(80);
  });
});

describe("how a grade is worked out (issue 801)", () => {
  const rules = { latePercentPerDay: 10, missingPercent: 50 };
  const kinds = (part: { reasons: { kind: string; title: string }[] } | undefined) =>
    part?.reasons.map((r) => `${r.kind} ${r.title}`);

  it("lists each category's share and average, and says which rule changed which score", () => {
    const items = ["h1", "h2", "h3", "h4", "h5", "h6"].map((id) => item(id, "hw"));
    const book = [
      [cat("hw", 0.3, 1), cat("quiz", 0.3), cat("test", 0.4)],
      [...items, item("t1", "test")],
      [
        result("h1", 2),
        result("h2", 9, "late", "2026-12-04T08:00:00"),
        result("h3", null, "missing"),
        result("h4", null, "excused"),
        result("h5", 12),
        result("h6", null, "submitted"),
        result("t1", 8),
      ],
      rules,
      [],
    ] satisfies Parameters<typeof weightedPercent>;
    const { percent, parts } = gradeWorkings(...book);
    // hw (7 + 5 + 12) / 30 = 80%, tests 80%, and quizzes wait.
    expect(percent).toBe(80);
    expect(percent).toBe(weightedPercent(...book));
    const [hw, quiz, test] = parts;
    expect(hw).toMatchObject({ share: 0.3, points: { earned: 24, possible: 30, percent: 80 } });
    expect(hw?.shareNow).toBeCloseTo(3 / 7);
    expect(kinds(hw)).toEqual([
      "dropped h1",
      "late h2",
      "missing h3",
      "excused h4",
      "extraCredit h5",
    ]);
    expect(hw?.reasons[1]).toMatchObject({ score: 7, beforePenalty: 9, pointsPossible: 10 });
    expect(hw?.reasons[2]).toMatchObject({ score: 5 });
    expect(quiz).toMatchObject({ share: 0.3, shareNow: 0, points: null, reasons: [] });
    expect(test?.shareNow).toBeCloseTo(4 / 7);
  });

  it("gives a dropped score one reason, and one that is late with extra credit both", () => {
    const items = [item("h1", "hw"), item("h2", "hw")];
    const late = "2026-12-04T08:00:00";
    const { parts } = gradeWorkings(
      [cat("hw", 1, 1)],
      items,
      [result("h1", null, "missing"), result("h2", 14, "late", late)],
      rules,
      [],
    );
    expect(kinds(parts[0])).toEqual(["dropped h1", "late h2", "extraCredit h2"]);
  });

  it("shares weights out of their total, and leaves out a category that never counts", () => {
    const items = [item("h1", "hw"), item("x1", "extra"), item("x2", "extra")];
    const categories = [cat("hw", 0.2), cat("test", 0.3), cat("extra", 0), cat("unused", 0)];
    const results = [result("h1", 5), result("x1", 12), result("x2", 1)];
    const { percent, parts } = gradeWorkings(categories, items, results, noRules, []);
    expect(percent).toBe(50);
    expect(parts.map((p) => [p.name, p.share, p.shareNow, p.reasons.length])).toEqual([
      ["hw", 0.4, 1, 0],
      ["test", 0.6, 0, 0],
      ["extra", 0, 0, 0],
    ]);
  });

  it("has no percent, and no share so far, before anything counts", () => {
    const none = gradeWorkings([cat("hw", 1)], [item("h1", "hw")], [], noRules, []);
    expect(none).toMatchObject({ percent: null, parts: [{ share: 1, shareNow: 0, points: null }] });
    const weightless = gradeWorkings(
      [cat("hw", 0)],
      [item("h1", "hw")],
      [result("h1", 5)],
      noRules,
      [],
    );
    expect(weightless).toMatchObject({ percent: null, parts: [{ share: 0, shareNow: 0 }] });
  });
});

describe("late and missing rules (issue 204)", () => {
  const rules = { latePercentPerDay: 10, missingPercent: 50 };
  const h1 = item("h1", "hw"); // due 2026-12-02T23:59:00, out of 10

  it("gives missing work without a score the missing score", () => {
    expect(countedScore(result("h1", null, "missing"), h1, rules, [])).toBe(5);
    expect(countedScore(result("h1", null, "missing"), h1, noRules, [])).toBe(0);
  });

  it("keeps a score the teacher entered on missing work", () => {
    expect(countedScore(result("h1", 7, "missing"), h1, rules, [])).toBe(7);
  });

  it("takes off the late percent for each day or part day late", () => {
    expect(countedScore(result("h1", 9, "graded", "2026-12-02T23:00:00"), h1, rules, [])).toBe(9);
    expect(countedScore(result("h1", 9, "graded", "2026-12-03T00:30:00"), h1, rules, [])).toBe(8);
    expect(countedScore(result("h1", 9, "late", "2026-12-04T08:00:00"), h1, rules, [])).toBe(7);
    expect(countedScore(result("h1", 2, "graded", "2026-12-20T08:00:00"), h1, rules, [])).toBe(0);
  });

  it("doesn't count excused or ungraded work", () => {
    expect(countedScore(result("h1", 9, "excused"), h1, rules, [])).toBeNull();
    expect(countedScore(result("h1", null, "submitted"), h1, rules, [])).toBeNull();
  });

  it("feeds the weighted percent", () => {
    const results = [
      result("h1", 10, "graded", "2026-12-03T10:00:00"),
      result("h2", null, "missing"),
    ];
    // h1 10 - 1 = 9, h2 missing 5: 14 / 20 = 70
    expect(weightedPercent([cat("hw", 1)], [h1, item("h2", "hw")], results, rules, [])).toBe(70);
  });
});

describe("a student's own due date (issues 197, 201, 265)", () => {
  const rules = { latePercentPerDay: 10, missingPercent: 50 };
  const h1 = item("h1", "hw"); // due 2026-12-02T23:59:00 for the class
  const st = PersonId.parse("st");
  const handedIn = result("h1", 9, "graded", "2026-12-04T08:00:00"); // two days late for the class
  const teacherDate = { lineItemId: "h1", studentId: st, dueAt: "2026-12-05T23:59:00" };

  it("takes the late penalty from the student's own date", () => {
    expect(countedScore(handedIn, h1, rules, [teacherDate])).toBe(9);
    expect(weightedPercent([cat("hw", 1)], [h1], [handedIn], rules, [teacherDate])).toBe(90);
  });

  it("puts a quiz accommodation's date before the teacher's date for the student", () => {
    const quiz = {
      assignmentId: "h1",
      accommodations: [{ studentId: st, dueAt: "2026-12-03T23:59:00" }],
    };
    const own = ownDueDates([teacherDate], [quiz]);
    // One day late from the accommodation's date, not on time from the teacher's.
    expect(countedScore(handedIn, h1, rules, own)).toBe(8);
  });

  it("leaves other students on the class's date", () => {
    const other = { ...handedIn, studentId: PersonId.parse("other") };
    expect(countedScore(other, h1, rules, [teacherDate])).toBe(7);
  });
});

describe("letterFor", () => {
  it("maps percents to the school's scale", () => {
    expect(letterFor(90, scale)).toBe("A");
    expect(letterFor(89.9, scale)).toBe("B");
    expect(letterFor(12, scale)).toBe("F");
    expect(letterFor(null, scale)).toBeNull();
  });
});

describe("edge cases (issue 312)", () => {
  const rules = { latePercentPerDay: 10, missingPercent: 0 };

  it("counts extra credit above 100%", () => {
    expect(
      weightedPercent([cat("hw", 1)], [item("h1", "hw")], [result("h1", 12)], noRules, []),
    ).toBe(120);
  });

  it("drops a category whose work is all excused and scales the others up", () => {
    const items = [item("h1", "hw"), item("t1", "test")];
    const results = [result("h1", 9, "excused"), result("t1", 7)];
    expect(weightedPercent([cat("hw", 0.5), cat("test", 0.5)], items, results, noRules, [])).toBe(
      70,
    );
  });

  it("reads weights that don't add up to 1 as shares of their total", () => {
    const items = [item("h1", "hw"), item("t1", "test")];
    const results = [result("h1", 10), result("t1", 4)];
    // 0.2 and 0.3 are 40% and 60%: 0.4*100 + 0.6*40 = 64
    expect(weightedPercent([cat("hw", 0.2), cat("test", 0.3)], items, results, noRules, [])).toBe(
      64,
    );
    expect(
      weightedPercent([cat("hw", 0)], [item("h1", "hw")], [result("h1", 10)], noRules, []),
    ).toBeNull();
  });

  it("counts late days on the school's wall clock across a daylight-saving change", () => {
    const tz = process.env["TZ"];
    process.env["TZ"] = "America/New_York";
    try {
      const due = { ...item("h1", "hw"), dueAt: "2026-03-08T00:00:00" };
      const fallBack = { ...item("h2", "hw"), dueAt: "2026-11-01T00:00:00" };
      // Spring forward: 24.5 wall hours, so two days late, not one.
      expect(countedScore(result("h1", 10, "late", "2026-03-09T00:30:00"), due, rules, [])).toBe(8);
      // Fall back: exactly one wall day is one day late, not two.
      expect(
        countedScore(result("h2", 10, "late", "2026-11-02T00:00:00"), fallBack, rules, []),
      ).toBe(9);
    } finally {
      if (tz === undefined) delete process.env["TZ"];
      else process.env["TZ"] = tz;
    }
  });

  it("refuses negative, zero and endless points and scores at the contract", () => {
    const li = item("h1", "hw");
    for (const pointsPossible of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(LineItem.safeParse({ ...li, pointsPossible }).success).toBe(false);
    const grade = { assignmentId: "a", studentId: "st" };
    for (const score of [-1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(GradeInput.safeParse({ ...grade, score }).success).toBe(false);
    expect(GradeInput.safeParse({ ...grade, score: 0 }).success).toBe(true);
  });
});

const STATUSES: Result["status"][] = [
  "notSubmitted",
  "submitted",
  "late",
  "graded",
  "missing",
  "excused",
];

describe("handInStatus (issue 310)", () => {
  const due = "2026-12-02T23:59:00";
  it("is submitted on or before the due time and late after it", () => {
    for (const current of [undefined, "notSubmitted", "submitted", "late", "missing"] as const) {
      expect([current, handInStatus(current, due, due)]).toEqual([current, "submitted"]);
      expect([current, handInStatus(current, "2026-12-03T00:00:00", due)]).toEqual([
        current,
        "late",
      ]);
    }
  });
  it("keeps graded and excused work as it is", () => {
    for (const current of ["graded", "excused"] as const)
      expect(handInStatus(current, "2026-12-09T08:00:00", due)).toBe(current);
  });
});

describe("to-do list (issue 310)", () => {
  const today = "2026-12-10";
  const horizon = "2026-12-24";
  const of = (status: Result["status"]) => ({ status });
  it("marks work done for every status but not handed in and missing", () => {
    for (const status of STATUSES)
      expect([status, todoState(of(status), "2026-12-01", today)]).toEqual([
        status,
        status === "notSubmitted" || status === "missing" ? "overdue" : "done",
      ]);
  });
  it("places work with no result by its due day", () => {
    expect(todoState(null, "2026-12-09", today)).toBe("overdue");
    expect(todoState(null, today, today)).toBe("dueToday");
    expect(todoState(null, "2026-12-11", today)).toBe("upcoming");
  });
  it("keeps overdue work only when marked missing, and other work due up to the horizon", () => {
    expect(onTodoList("overdue", of("missing"), "2026-12-01", today, horizon)).toBe(true);
    expect(onTodoList("overdue", null, "2026-12-01", today, horizon)).toBe(false);
    expect(onTodoList("overdue", of("notSubmitted"), "2026-12-01", today, horizon)).toBe(false);
    expect(onTodoList("dueToday", null, today, today, horizon)).toBe(true);
    expect(onTodoList("upcoming", null, horizon, today, horizon)).toBe(true);
    expect(onTodoList("upcoming", null, "2026-12-25", today, horizon)).toBe(false);
    expect(onTodoList("done", of("graded"), "2026-12-12", today, horizon)).toBe(true);
    expect(onTodoList("done", of("graded"), "2026-12-01", today, horizon)).toBe(false);
  });
  it("counts submitted, late and graded work as turned in", () => {
    expect(STATUSES.filter((s) => (TURNED_IN as readonly string[]).includes(s))).toEqual([
      "submitted",
      "late",
      "graded",
    ]);
  });
});

describe("trendWithFinal (issue 203)", () => {
  const points = [
    { date: "2026-12-01", percent: 70 },
    { date: "2026-12-05", percent: 80 },
  ];
  it("keeps the calculated line without a final grade", () => {
    expect(trendWithFinal(points, undefined, "2026-12-10")).toBe(points);
  });
  it("puts the whole line at the final grade, ending today", () => {
    expect(trendWithFinal(points, 95, "2026-12-10")).toEqual([
      { date: "2026-12-01", percent: 95 },
      { date: "2026-12-05", percent: 95 },
      { date: "2026-12-10", percent: 95 },
    ]);
    expect(trendWithFinal([], 0, "2026-12-10")).toEqual([{ date: "2026-12-10", percent: 0 }]);
    expect(trendWithFinal(points, 60, "2026-12-05")).toHaveLength(2);
  });
});

describe("gradeMove (issue 799)", () => {
  const due = (id: string, date: string) => ({ ...item(id, "hw"), dueAt: `${date}T23:59:00` });
  const book = {
    categories: [cat("hw", 1)],
    lineItems: [due("old", "2026-11-20"), due("new", "2026-12-05")],
    rules: noRules,
    dueDates: [],
  };
  const today = "2026-12-09";
  it("compares with the grade from work due two weeks ago or earlier", () => {
    expect(gradeMove(book, [result("old", 9), result("new", 6)], undefined, today)).toBe(-15);
  });
  it("doesn't call a regraded old score a move", () => {
    const regraded = { ...result("old", 10), gradedAt: "2026-12-08T10:00:00" };
    expect(gradeMove(book, [regraded], undefined, today)).toBe(0);
    expect(gradeMove(book, [regraded, result("new", 10)], undefined, today)).toBe(0);
  });
  it("needs older work that counts, and a calculated grade", () => {
    expect(gradeMove(book, [result("old", 9), result("new", 6)], 95, today)).toBeNull();
    expect(gradeMove(book, [result("new", 6)], undefined, today)).toBeNull();
    expect(gradeMove(book, [result("old", null), result("new", 6)], undefined, today)).toBeNull();
  });
});
