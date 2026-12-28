// Needs PostgreSQL (docs/development.md). A closed grading period keeps the grading rules it had when
// it closed (issue 897), and the school decides who may change its scores (issue 893). The fake school's Quarter 1 ends on 2026-10-23; Quarter 2 starts on the 26th.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ApiClient,
  changedVersion,
  type ClosedGrades,
  errorKind,
  IMPORT_COLUMNS,
  type SectionId,
  withNeeded,
} from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

// One teacher makes more calls here than a person may in a minute; request-guards.test.ts checks the limit.
vi.mock("./request-guards.ts", async (original) => ({
  ...(await original<typeof import("./request-guards.ts")>()),
  rateLimit: () => () => true,
}));

describePostgres("closed grading periods on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let clock: typeof import("./clock.ts");
  let setupSchool: typeof import("./setup.ts").setupSchool;
  let t: typeof import("./db/index.ts").schoolSchema;
  let db: import("./db/index.ts").SchoolDb;
  let schoolId: string;
  const dbs = suiteDatabases("closed");

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    clock = await import("./clock.ts");
    clock.setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    t = index.schoolSchema;
    ({ app } = await import("./app.ts"));
    ({ setupSchool } = await import("./setup.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbs.url("a") });
    db = index.schoolDb(dbs.url("a"));
    schoolId = (await db.select().from(t.school))[0]!.id;
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const choose = (input: Partial<ClosedGrades>) => principal.gradebook.setClosedGrades(input);
  // Most tests here are about the rules a closed quarter keeps, so its teacher may still score work in it.
  beforeEach(async () => {
    clock.setNow(FAKE_SCHOOL_NOW);
    await choose({ rules: "keep", scores: "teachers" });
  });

  const as = serverAs(() => app);
  const teacher = as(DEMO.teacher);
  const principal = as(DEMO.principal);
  const student = as(DEMO.student612);
  const parent = as(DEMO.parent);
  const studentId = DEMO.student612;
  const kind = (call: Promise<unknown>) => call.then(() => "ok", errorKind);
  const [Q1_DUE, Q2_DUE] = ["2026-10-20T15:00:00", "2026-12-08T15:00:00"];

  let made = 0;
  /** A class of the Math teacher's with one student and the school's categories: 30, 30 and 40%. */
  async function newClass() {
    const [row] = await db.select().from(t.person).where(eq(t.person.id, DEMO.teacher));
    const name = `Closed ${++made}`;
    await principal.imports.commitRecords({
      kind: "sections",
      csv: [
        "section_id,course_name,subject,grade_level,room,days,starts_at,ends_at,teacher_email",
        `CLOSED-${made},${name},Math,7,3,Tue Thu,13:00,13:50,${row!.email}`,
      ].join("\n"),
    });
    const [section] = await db.select().from(t.section).where(eq(t.section.courseName, name));
    await db.insert(t.sectionMember).values({
      sectionId: section!.id,
      personId: studentId,
      kind: "student",
      startsOn: "2026-08-12",
    });
    return section!.id;
  }
  const rules = (sectionId: SectionId) => teacher.gradebook.gradingRules({ sectionId });
  const newWork = async (sectionId: SectionId, categoryId: string, dueAt: string) =>
    (
      await teacher.assignments.save({
        sectionId,
        categoryId,
        title: "Fractions",
        kind: "homework",
        description: "",
        dueAt,
        pointsPossible: 10,
        submission: "paper",
        attachments: [],
      })
    ).lineItem;
  async function scored(
    sectionId: SectionId,
    categoryId: string,
    dueAt: string,
    score: number | null,
    submittedAt: string | null = null,
  ) {
    const item = await newWork(sectionId, categoryId, dueAt);
    await teacher.assignments.setPosted({ assignmentId: item.id, posted: true });
    await teacher.gradebook.setResult({
      lineItemId: item.id,
      studentId,
      score,
      ...(score === null && { status: "missing" as const }),
    });
    if (submittedAt)
      await db.update(t.result).set({ submittedAt }).where(eq(t.result.lineItemId, item.id));
    return item;
  }
  /** Homework 10/10 and one missing, a test 5/10 handed in two days late: (0.5 x 30 + 0.5 x 40) / 70 = 50%. */
  async function fill(sectionId: SectionId, dueAt: string) {
    const [homework, , tests] = (await rules(sectionId)).categories;
    await scored(sectionId, homework!.id, dueAt, 10);
    await scored(sectionId, homework!.id, dueAt, null);
    const day = Number(dueAt.slice(8, 10)) + 2;
    const late = `${dueAt.slice(0, 8)}${String(day).padStart(2, "0")}${dueAt.slice(10)}`;
    await scored(sectionId, tests!.id, dueAt, 5, late);
  }
  /**
   * Homework 60% with its lowest dropped, Tests 20%, late work 10% off a day, missing work 50%. The same
   * work is then 10/10 and (5 - 2)/10: (1 x 60 + 0.3 x 20) / 80 = 82.5%.
   */
  async function changeRules(sectionId: SectionId, c: ApiClient = teacher) {
    const { version, categories, closedRules } = await rules(sectionId);
    const [homework, quizzes, tests] = categories;
    await c.gradebook.setGradingRules({
      sectionId,
      version,
      closedRules,
      latePercentPerDay: 10,
      missingPercent: 50,
      categories: [
        { ...homework!, weight: 0.6, dropLowest: 1 },
        { ...quizzes!, weight: 0.2 },
        { ...tests!, weight: 0.2 },
      ],
    });
  }
  const reweigh = async (sectionId: SectionId, weights: number[]) => {
    const opened = await rules(sectionId);
    await teacher.gradebook.setGradingRules({
      ...opened,
      sectionId,
      categories: opened.categories.map((c, i) => ({ ...c, weight: weights[i]! })),
    });
  };
  const book = (sectionId: SectionId, gradingPeriodId: string) =>
    teacher.gradebook.section({ sectionId, gradingPeriodId });
  const average = async (sectionId: SectionId, gradingPeriodId: string) =>
    (await book(sectionId, gradingPeriodId)).averages[studentId];
  const kept = (sectionId: SectionId) =>
    db.select().from(t.closedGradingRules).where(eq(t.closedGradingRules.sectionId, sectionId));

  it("a change moves the open quarter only, for the teacher, the student and the parent", async () => {
    const id = await newClass();
    await fill(id, Q1_DUE);
    await fill(id, Q2_DUE);
    const opened = await rules(id);
    expect([await average(id, "q1"), await average(id, "q2")]).toEqual([50, 50]);
    expect((await book(id, "q1")).keptRules).toBeNull();
    await changeRules(id);
    expect([await average(id, "q1"), await average(id, "q2")]).toEqual([50, 82.5]);
    for (const c of [student, parent])
      for (const [gradingPeriodId, percent] of [
        ["q1", 50],
        ["q2", 82.5],
      ] as const) {
        const grades = await c.gradebook.studentGrades({ studentId, gradingPeriodId });
        expect(grades.find((g) => g.section.id === id)?.percent).toBe(percent);
      }
    // The closed quarter says which rules it used, and its scores count by them in the grid and the CSV.
    const q1 = await book(id, "q1");
    expect(q1.rules).toEqual({ latePercentPerDay: 0, missingPercent: 0 });
    expect(q1.categories.map((c) => [c.weight, c.dropLowest])).toEqual([
      [0.3, 0],
      [0.3, 0],
      [0.4, 0],
    ]);
    expect(q1.keptRules).toEqual({
      latePercentPerDay: 0,
      missingPercent: 0,
      categories: opened.categories.map(({ id: cid, name, weight, dropLowest }) => ({
        id: cid,
        name,
        weight,
        dropLowest,
      })),
    });
    const q2 = await book(id, "q2");
    expect(q2.keptRules).toBeNull();
    expect(q2.rules).toEqual({ latePercentPerDay: 10, missingPercent: 50 });
    // The audit record has the change, as before.
    const audited = await db
      .select()
      .from(t.auditEntry)
      .where(and(eq(t.auditEntry.action, "gradingRules.changed"), eq(t.auditEntry.subjectId, id)));
    expect(audited).toHaveLength(1);
    expect(audited[0]!.details).toMatchObject({
      before: {
        missingPercent: 0,
        categories: [{ weight: 0.3 }, { weight: 0.3 }, { weight: 0.4 }],
      },
      after: {
        missingPercent: 50,
        categories: [{ weight: 0.6 }, { weight: 0.2 }, { weight: 0.2 }],
      },
    });
    // Back to the same rules: nothing left to say about the closed quarter.
    await teacher.gradebook.setGradingRules({
      ...opened,
      sectionId: id,
      version: (await rules(id)).version,
    });
    expect((await book(id, "q1")).keptRules).toBeNull();
    // A second change never replaces what was kept.
    await reweigh(id, [0.1, 0.1, 0.8]);
    expect(await average(id, "q1")).toBe(50);
  });

  it("between quarters, every screen that shows the closed one stays as it was", async () => {
    const id = await newClass();
    clock.setNow("2026-10-20T16:00:00Z");
    await fill(id, "2026-10-16T15:00:00");
    // The Saturday after Quarter 1: the screens still show it, and it is closed.
    clock.setNow("2026-10-24T16:00:00Z");
    const screens = async () => ({
      book: (await teacher.gradebook.section({ sectionId: id })).averages,
      glance: await teacher.gradebook.glance({ sectionId: id }),
      home: await student.home.student(),
      families: await Promise.all(
        [student, parent].map(async (c) => ({
          grades: await c.gradebook.studentGrades({ studentId }),
          page: await c.gradebook.classPage({ studentId, sectionId: id }),
          trend: await c.gradebook.trend({ studentId }),
        })),
      ),
    });
    const before = await screens();
    expect(before.book[studentId]).toBe(50);
    expect(before.glance.struggling.map((s) => s.percent)).toEqual([50]);
    expect(before.families.map((f) => f.page.percent)).toEqual([50, 50]);
    await changeRules(id);
    expect(await screens()).toEqual(before);
  });

  it("how a grade is worked out always comes to the grade everyone else shows (issue 801)", async () => {
    const id = await newClass();
    const everywhere = async () => {
      const gradingBook = await teacher.gradebook.section({ sectionId: id });
      const pages = await Promise.all(
        [teacher, student, parent].map((c) => c.gradebook.classPage({ studentId, sectionId: id })),
      );
      const lists = await Promise.all(
        [student, parent].map(async (c) =>
          (await c.gradebook.studentGrades({ studentId })).find((g) => g.section.id === id),
        ),
      );
      return {
        average: gradingBook.averages[studentId],
        shown: [...pages, ...lists].map((p) => p?.percent),
        workings: pages.map((p) => p.workings?.percent),
        pages,
      };
    };
    const same = async (percent: number | null) => {
      const now = await everywhere();
      expect(now.average).toBe(percent);
      expect(now.shown).toEqual(Array(5).fill(percent));
      expect(now.workings).toEqual([percent, percent, percent]);
      return now.pages;
    };
    await same(null);
    await fill(id, Q2_DUE);
    await same(50);
    await changeRules(id);
    const [staff, own] = await same(82.5);
    expect(staff!.student?.heldScores).toBe(0);
    expect(own!.workings).toEqual(staff!.workings);
    // Homework drops the missing one and Tests takes 20% off: each says so. Quizzes wait.
    expect(own!.workings?.parts.map((p) => p.reasons.map((r) => r.kind))).toEqual([
      ["dropped"],
      [],
      ["late"],
    ]);

    // A held score counts for the class's staff alone, who are told so.
    const quizzes = (await rules(id)).categories[1]!;
    const quiz = await scored(id, quizzes.id, Q2_DUE, 0);
    const held = { assignmentId: quiz.id };
    await teacher.assignments.setPosted({ ...held, posted: false });
    // (60 + 0 + 6) / 100
    const holding = await everywhere();
    expect(holding.average).toBe(66);
    expect(holding.shown).toEqual([66, 82.5, 82.5, 82.5, 82.5]);
    expect(holding.workings).toEqual([66, 82.5, 82.5]);
    expect(holding.pages.map((p) => p.student?.heldScores)).toEqual([1, undefined, undefined]);
    expect(JSON.stringify(holding.pages.slice(1))).not.toContain(quiz.id);
    await teacher.assignments.setPosted({ ...held, posted: true });
    await same(66);

    // A final grade the teacher typed: a family isn't told that the scores come to another one (issue 203).
    const final = { sectionId: id, studentId, gradingPeriodId: "q2" };
    await teacher.gradebook.setFinalGrade({ ...final, percent: 91 });
    const typed = await everywhere();
    expect(typed.shown).toEqual(Array(5).fill(91));
    expect(typed.workings).toEqual([66, undefined, undefined]);
    // The family then sees the typed grade whatever is held, so no held score makes theirs differ.
    await teacher.assignments.setPosted({ ...held, posted: false });
    const both = await everywhere();
    expect(both.shown).toEqual(Array(5).fill(91));
    expect(both.pages[0]!.student?.heldScores).toBe(0);
    await teacher.assignments.setPosted({ ...held, posted: true });
    // The same number as the scores hides nothing.
    await teacher.gradebook.setFinalGrade({ ...final, percent: 66 });
    await same(66);
  });

  it("a quarter closes when its last day ends in the school's time zone", async () => {
    const id = await newClass();
    await fill(id, Q1_DUE);
    // 23:59 on October 23 in New York, already the 24th in UTC.
    clock.setNow("2026-10-24T03:59:00Z");
    await changeRules(id);
    expect(await average(id, "q1")).toBe(82.5);
    expect(await kept(id)).toEqual([]);
    clock.setNow("2026-10-24T04:01:00Z");
    // Homework 1 and Tests 0.3 at 20 and 80: 44%.
    await reweigh(id, [0.2, 0, 0.8]);
    expect(await average(id, "q1")).toBe(82.5);
    expect((await kept(id)).map((k) => k.gradingPeriodId)).toEqual(["q1"]);
  });

  it("late work and typed final grades in a closed quarter count as they did", async () => {
    const id = await newClass();
    await fill(id, Q1_DUE);
    const [homework, quizzes] = (await rules(id)).categories;
    await changeRules(id);
    // Quizzes 0/10 at the kept 30%: (15 + 0 + 20) / 100.
    const quiz = await scored(id, quizzes!.id, Q1_DUE, 0);
    expect(await average(id, "q1")).toBe(35);
    await teacher.gradebook.setResult({ lineItemId: quiz.id, studentId, score: 10 });
    expect(await average(id, "q1")).toBe(65);
    const final = { sectionId: id, studentId, gradingPeriodId: "q1" };
    await teacher.gradebook.setFinalGrade({ ...final, percent: 91 });
    await reweigh(id, [0.8, 0.1, 0.1]);
    const [grade] = (
      await parent.gradebook.studentGrades({ studentId, gradingPeriodId: "q1" })
    ).filter((g) => g.section.id === id);
    expect(grade?.percent).toBe(91);
    await teacher.gradebook.setFinalGrade({ ...final, percent: null });
    expect(await average(id, "q1")).toBe(65);
    // A category with work in the closed quarter still can't go.
    const { categories, ...opened } = await rules(id);
    expect(
      await kind(
        teacher.gradebook.setGradingRules({
          ...opened,
          sectionId: id,
          categories: categories.filter((c) => c.id !== homework!.id),
        }),
      ),
    ).toBe("categoryInUse");
  });

  it("a category added later weighs nothing in the closed quarter, and takes no work there", async () => {
    const id = await newClass();
    await fill(id, Q1_DUE);
    const opened = await rules(id);
    await teacher.gradebook.setGradingRules({
      ...opened,
      sectionId: id,
      categories: [...opened.categories, { name: "Projects", weight: 0.5, dropLowest: 0 }],
    });
    const projects = (await rules(id)).categories.at(-1)!;
    expect((await book(id, "q1")).categories.at(-1)).toMatchObject({ name: "Projects", weight: 0 });
    expect(await kind(newWork(id, projects.id, Q1_DUE))).toBe("categoryNotInPeriod");
    // Nor by an import, a graded discussion, or a move of work from the open quarter.
    await db.insert(t.importRef).values({
      schoolId,
      kind: "person",
      source: "csv",
      sourceId: "CLOSED-S",
      recordId: studentId,
    });
    expect(
      await kind(
        principal.imports.commitRecords({
          kind: "grades",
          csv: [
            "section_id,student_id,assignment_id,assignment_title,category,points_possible,due_date,score,comment",
            `CLOSED-${made},CLOSED-S,p1,Poster,Projects,10,2026-10-20,9,`,
          ].join("\n"),
        }),
      ),
    ).toBe("categoryNotInPeriod");
    expect(
      await kind(
        teacher.discussions.create({
          sectionId: id,
          title: "Which poster?",
          prompt: { type: "doc", content: [{ type: "paragraph" }] },
          minWords: 0,
          postFirst: false,
          graded: { categoryId: projects.id, pointsPossible: 10, dueAt: Q1_DUE },
        }),
      ),
    ).toBe("categoryNotInPeriod");
    const item = await newWork(id, projects.id, Q2_DUE);
    const move = (dueAt: string, categoryId: string) =>
      kind(
        teacher.assignments.save({
          id: item.id,
          sectionId: id,
          categoryId,
          title: item.title,
          kind: item.kind,
          description: "",
          dueAt,
          pointsPossible: 10,
          submission: "paper",
          attachments: [],
        }),
      );
    expect(await move(Q1_DUE, projects.id)).toBe("categoryNotInPeriod");
    expect(await average(id, "q1")).toBe(50);
    expect(await move(Q1_DUE, opened.categories[1]!.id)).toBe("ok");
  });

  it("a class with no work in a closed quarter can change its rules, then bring that work in", async () => {
    const id = await newClass();
    const opened = await rules(id);
    await teacher.gradebook.setGradingRules({
      ...opened,
      sectionId: id,
      categories: [{ name: "Projects", weight: 1, dropLowest: 0 }],
    });
    expect(await kept(id)).toEqual([]);
    const [projects] = (await rules(id)).categories;
    await scored(id, projects!.id, Q1_DUE, 9);
    expect(await average(id, "q1")).toBe(90);
  });

  it("two people change the rules at once: one is told, and the closed quarter keeps the first rules", async () => {
    const id = await newClass();
    await fill(id, Q1_DUE);
    const opened = await rules(id);
    const save = (c: ApiClient, latePercentPerDay: number) =>
      c.gradebook.setGradingRules({ ...opened, sectionId: id, latePercentPerDay }).then(
        () => "ok",
        (e: unknown) => (changedVersion(e) ? "changed" : "failed"),
      );
    const both = await Promise.all([save(teacher, 5), save(principal, 7)]);
    expect(both.toSorted()).toEqual(["changed", "ok"]);
    expect((await kept(id)).map((k) => k.rules.latePercentPerDay)).toEqual([0]);
    expect(await average(id, "q1")).toBe(50);
  });

  it("the setup file keeps a closed quarter's rules too, and opening one again drops them for good", async () => {
    const id = await newClass();
    await fill(id, Q1_DUE);
    await fill(id, Q2_DUE);
    const [[row], [person]] = await Promise.all([
      db.select().from(t.section).where(eq(t.section.id, id)),
      db.select().from(t.person).where(eq(t.person.id, DEMO.teacher)),
    ]);
    const time = (m: number) =>
      `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const sections = (homework: number, tests: number) => [
      {
        id,
        courseName: row!.courseName,
        subject: row!.subject,
        gradeLevel: row!.gradeLevel,
        room: row!.room,
        startsAt: time(row!.startsAt),
        endsAt: time(row!.endsAt),
        days: row!.days,
        teachers: [person!.email],
        categories: [
          { name: "Homework", weight: homework },
          { name: "Tests", weight: tests },
        ],
      },
    ];
    const q1 = (endsOn: string) => [
      { id: "q1", name: "Quarter 1", startsOn: "2026-08-12", endsOn },
    ];
    // The same weights change nothing, so nothing is kept.
    await setupSchool(db, schoolId, {
      sections: sections(30, 40).map((s) => ({ ...s, categories: [] })),
    });
    expect(await kept(id)).toEqual([]);
    // Homework 0.5 and Tests 0.5 average 50 whatever they weigh, so score the test 9/10 first.
    const items = (await book(id, "q1")).lineItems;
    const testOf = async (period: string) => {
      const { lineItems, categories } = await book(id, period);
      const tests = categories.find((c) => c.name === "Tests")!.id;
      return lineItems.find((li) => li.categoryId === tests)!.id;
    };
    expect(items).toHaveLength(3);
    for (const period of ["q1", "q2"])
      await teacher.gradebook.setResult({ lineItemId: await testOf(period), studentId, score: 9 });
    // (15 + 36) / 70 before; (45 + 9) / 100 after 90 and 10.
    expect([await average(id, "q1"), await average(id, "q2")]).toEqual([72.9, 72.9]);
    await setupSchool(db, schoolId, { sections: sections(90, 10) });
    expect([await average(id, "q1"), await average(id, "q2")]).toEqual([72.9, 54]);
    // A date moved but still past keeps them.
    await setupSchool(db, schoolId, { gradingPeriods: q1("2026-10-24") });
    expect(await average(id, "q1")).toBe(72.9);
    try {
      // Open again: today's rules, before and after it closes once more.
      await setupSchool(db, schoolId, { gradingPeriods: q1("2026-12-09") });
      expect(await kept(id)).toEqual([]);
      expect(await average(id, "q1")).toBe(54);
      clock.setNow("2026-12-10T15:00:00Z");
      expect(await average(id, "q1")).toBe(54);
      // It keeps the rules it had at its second close: (5 + 81) / 100 would be 10 and 90.
      await setupSchool(db, schoolId, { sections: sections(10, 90) });
      expect([await average(id, "q1"), await average(id, "q2")]).toEqual([54, 86]);
    } finally {
      await setupSchool(db, schoolId, { gradingPeriods: q1("2026-10-23") });
    }
  });

  it("the full export and a restored backup carry the kept rules", async () => {
    const id = await newClass();
    await fill(id, Q1_DUE);
    await changeRules(id);
    const stored = await kept(id);
    expect(stored).toHaveLength(1);
    const files = await principal.exports.full();
    expect(JSON.parse(files["closed_grading_rules.json"]!)).toContainEqual(stored[0]);
    const admin = await import("./admin.ts");
    const dir = await mkdtemp(join(tmpdir(), "school-os-closed-"));
    try {
      const backup = await admin.backup({ school: schoolId, dir });
      await db.delete(t.closedGradingRules);
      expect(await average(id, "q1")).toBe(82.5);
      await admin.restore({ file: backup.schools[0]!.file, yes: true });
      expect(await kept(id)).toEqual(stored);
      expect(await average(id, "q1")).toBe(50);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it("reordering the categories moves no closed grade, not even one on a rounding boundary", async () => {
    const id = await newClass();
    const [homework, quizzes, tests] = (await rules(id)).categories;
    // 1 x 30 + 0.625 x 30 + 0.25 x 40 is exactly 58.75%, so the order of adding decides the last digit.
    await scored(id, homework!.id, Q1_DUE, 10);
    await scored(id, quizzes!.id, Q1_DUE, 6.25);
    await scored(id, tests!.id, Q1_DUE, 2.5);
    expect(await average(id, "q1")).toBe(58.8);
    const opened = await rules(id);
    await teacher.gradebook.setGradingRules({
      ...opened,
      sectionId: id,
      categories: opened.categories.toReversed(),
    });
    expect(await average(id, "q1")).toBe(58.8);
    const grades = await student.gradebook.studentGrades({ studentId, gradingPeriodId: "q1" });
    expect(grades.find((g) => g.section.id === id)?.percent).toBe(58.8);
  });

  it("a renamed category stands under the name it had, so no name is listed twice", async () => {
    const id = await newClass();
    await fill(id, Q1_DUE);
    const opened = await rules(id);
    const [homework, , tests] = opened.categories;
    await teacher.gradebook.setGradingRules({
      ...opened,
      sectionId: id,
      categories: [
        { ...homework!, weight: 0.5 },
        { ...tests!, name: "Quizzes", weight: 0.5 },
      ],
    });
    expect((await book(id, "q1")).keptRules?.categories.map((c) => [c.name, c.weight])).toEqual([
      ["Homework", 0.3],
      ["Quizzes", 0.3],
      ["Tests", 0.4],
    ]);
  });

  it("swapped names leave a closed quarter's work under the names its rules have", async () => {
    const id = await newClass();
    await fill(id, Q1_DUE);
    const names = async (period: string) =>
      (await book(id, period)).categories.map((c) => [c.id, c.name]);
    const before = await names("q1");
    const opened = await rules(id);
    const [homework, quizzes, tests] = opened.categories;
    await teacher.gradebook.setGradingRules({
      ...opened,
      sectionId: id,
      categories: [{ ...homework!, name: "Tests" }, quizzes!, { ...tests!, name: "Homework" }],
    });
    await reweigh(id, [0.5, 0.3, 0.2]);
    const q1 = await book(id, "q1");
    expect(await names("q1")).toEqual(before);
    expect(q1.keptRules?.categories.map((c) => [c.id, c.name])).toEqual(before);
    expect(q1.averages[studentId]).toBe(50);
    // The open quarter and the rules editor have today's names.
    const today = [
      [homework!.id, "Tests"],
      [quizzes!.id, "Quizzes"],
      [tests!.id, "Homework"],
    ];
    expect(await names("q2")).toEqual(today);
    expect((await rules(id)).categories.map((c) => [c.id, c.name])).toEqual(today);
  });

  /** A class with `fill`'s work in the closed quarter, and one try at each way to change its grades. */
  async function closedClass() {
    const id = await newClass();
    await fill(id, Q1_DUE);
    const [homework, quizzes] = (await rules(id)).categories;
    const { lineItems, results } = await book(id, "q1");
    const item = lineItems.find((li) =>
      results.some((r) => r.lineItemId === li.id && r.score === 10),
    );
    const paper = {
      sectionId: id,
      categoryId: homework!.id,
      title: item!.title,
      kind: item!.kind,
      description: "",
      dueAt: item!.dueAt,
      pointsPossible: 10,
      submission: "paper" as const,
      attachments: [],
    };
    const save = teacher.assignments.save;
    const quiz = await save({ ...paper, title: "Quiz", kind: "quiz", submission: "quiz" });
    const later = await save({ ...paper, title: "Later", dueAt: Q2_DUE });
    const cell = { studentId, lineItemId: item!.id };
    const work = { studentId, assignmentId: item!.id };
    await db.insert(t.importRef).values([
      {
        schoolId,
        kind: "person",
        source: "csv",
        sourceId: `WAYS-${made}`,
        recordId: studentId,
      },
      {
        schoolId,
        kind: "lineItem",
        source: "csv",
        sourceId: `CLOSED-${made}/hw`,
        recordId: item!.id,
      },
    ]);
    const files = {
      kind: "grades" as const,
      csv: [
        "section_id,student_id,assignment_id,assignment_title,category,points_possible,due_date,score,comment",
        `CLOSED-${made},WAYS-${made},hw,Fractions,Homework,10,2026-10-20,4,`,
      ].join("\n"),
    };
    const essay = { kind: "essay" as const, id: "q1", prompt: "Why?", points: 10 };
    const level = (title: string, points: number) => ({ title, points });
    const ways: Record<string, (c: ApiClient) => Promise<unknown>> = {
      "a score": (c) => c.gradebook.setResult({ ...cell, score: 3 }),
      "no score": (c) => c.gradebook.setResult({ ...cell, score: null }),
      missing: (c) => c.gradebook.setResult({ ...cell, score: null, status: "missing" }),
      excused: (c) => c.gradebook.setResult({ ...cell, score: null, status: "excused" }),
      "the grading page": (c) => c.assignments.grade({ ...work, score: 4 }),
      "a due date of their own": (c) =>
        c.assignments.setDueDate({ ...work, dueAt: "2026-10-22T15:00:00" }),
      "holding scores back": (c) =>
        c.assignments.setPosted({ assignmentId: item!.id, posted: false }),
      "a final grade": (c) =>
        c.gradebook.setFinalGrade({ sectionId: id, studentId, gradingPeriodId: "q1", percent: 88 }),
      points: (c) => c.assignments.save({ ...paper, id: item!.id, pointsPossible: 20 }),
      "the category": (c) =>
        c.assignments.save({ ...paper, id: item!.id, categoryId: quizzes!.id }),
      "the due date": (c) =>
        c.assignments.save({ ...paper, id: item!.id, dueAt: "2026-10-21T15:00:00" }),
      "taking work out": (c) => c.assignments.save({ ...paper, id: item!.id, dueAt: Q2_DUE }),
      "hiding work": (c) =>
        c.assignments.save({ ...paper, id: item!.id, assignedAt: "2026-12-20T08:00:00" }),
      "bringing work in": (c) => c.assignments.save({ ...paper, id: later.lineItem.id }),
      "new work": (c) => c.assignments.save({ ...paper, title: "New" }),
      "copied work": (c) => c.assignments.copy({ assignmentId: item!.id, sectionId: id }),
      "a graded discussion": (c) =>
        c.discussions.create({
          sectionId: id,
          title: "New",
          prompt: { type: "doc", content: [{ type: "paragraph" }] },
          minWords: 0,
          postFirst: false,
          graded: { categoryId: homework!.id, pointsPossible: 10, dueAt: Q1_DUE },
        }),
      "a quiz's questions": (c) =>
        c.quizzes.save({
          assignmentId: quiz.lineItem.id,
          questions: [essay],
          attempts: 1,
          accommodations: [],
        }),
      "a rubric": (c) =>
        c.rubrics.save({
          assignmentId: item!.id,
          criteria: [{ title: "Neat", levels: [level("Yes", 10), level("No", 0)] }],
        }),
      "a rubric's picks": (c) => c.rubrics.assess({ ...work, picks: [0] }),
    };
    const tryAll = async (c: ApiClient) => {
      const said: Record<string, string> = {};
      for (const [name, way] of Object.entries(ways)) {
        said[name] = await kind(way(c));
        // Each way starts from the same class.
        if (name === "holding scores back")
          await db.update(t.lineItem).set({ posted: true }).where(eq(t.lineItem.id, item!.id));
        if (name === "taking work out" || name === "hiding work")
          await db.update(t.lineItem).set(item!).where(eq(t.lineItem.id, item!.id));
      }
      return said;
    };
    const every = (answer: string) =>
      Object.fromEntries(Object.keys(ways).map((name) => [name, answer]));
    const rows = async () => ({
      items: await db
        .select()
        .from(t.lineItem)
        .where(eq(t.lineItem.sectionId, id))
        .orderBy(t.lineItem.id),
      results: await db
        .select()
        .from(t.result)
        .innerJoin(t.lineItem, eq(t.lineItem.id, t.result.lineItemId))
        .where(eq(t.lineItem.sectionId, id))
        .orderBy(t.result.id),
      dueDates: await db.select().from(t.dueDate).where(eq(t.dueDate.lineItemId, item!.id)),
      finals: await db.select().from(t.finalGrade).where(eq(t.finalGrade.sectionId, id)),
      rubrics: await db.select().from(t.rubric).where(eq(t.rubric.lineItemId, item!.id)),
    });
    return { id, item: item!, paper, cell, files, ways, tryAll, every, rows };
  }

  it("the people the school picks change closed grades every way, and a class's teacher none", async () => {
    await choose({ scores: "teachers" });
    const c = await closedClass();
    await choose({ scores: "chosen" });
    const before = await c.rows();
    expect(await c.tryAll(teacher)).toEqual(c.every("periodClosed"));
    expect(await c.rows()).toEqual(before);
    expect(await average(c.id, "q1")).toBe(50);
    expect(await c.tryAll(principal)).toEqual(c.every("ok"));
    const { mayChange, names } = await teacher.gradebook.closedAccess({ sectionId: c.id });
    const { person } = await principal.core.me();
    expect([mayChange, names]).toEqual([false, [`${person.givenName} ${person.familyName}`]]);
    expect((await principal.gradebook.closedAccess({ sectionId: c.id })).mayChange).toBe(true);
    // The words, files and open work of the class stay the teacher's.
    expect(await kind(teacher.assignments.save({ ...c.paper, title: "x", dueAt: Q2_DUE }))).toBe(
      "ok",
    );
    const work = (await db.select().from(t.lineItem).where(eq(t.lineItem.id, c.item.id)))[0]!;
    expect(
      await kind(
        teacher.assignments.save({
          ...c.paper,
          id: work.id,
          categoryId: work.categoryId,
          dueAt: work.dueAt,
          pointsPossible: work.pointsPossible,
          title: "Fractions again",
          description: "Bring a ruler.",
        }),
      ),
    ).toBe("ok");
  });

  it("no one changes them when the school says no one, and the class's teachers do when it says so", async () => {
    await choose({ scores: "teachers" });
    const c = await closedClass();
    await choose({ scores: "noOne" });
    const before = await c.rows();
    for (const who of [teacher, principal]) {
      expect(await c.tryAll(who)).toEqual(c.every("periodClosed"));
      expect(await who.gradebook.closedAccess({ sectionId: c.id })).toEqual({
        mayChange: false,
        names: [],
      });
    }
    expect((await principal.imports.commitRecords(c.files)).rowsSkipped).toMatchObject([
      { line: 2, code: "readOnly" },
    ]);
    expect(await c.rows()).toEqual(before);
    await choose({ scores: "teachers" });
    expect(await c.tryAll(teacher)).toEqual(c.every("ok"));
    const { names } = await teacher.gradebook.closedAccess({ sectionId: c.id });
    expect(names).toHaveLength(2);
  });

  it("a role with the ability lets someone correct closed grades in its classes only", async () => {
    const [mine, other] = [await newClass(), await newClass()];
    const items = await Promise.all(
      [mine, other].map(async (id) => scored(id, (await rules(id)).categories[0]!.id, Q1_DUE, 5)),
    );
    await choose({ scores: "chosen" });
    const role = await principal.core.saveRole({
      name: "Registrar",
      abilities: withNeeded(["changeClosedGrades"]),
      confirmed: true,
    });
    const grant = { roleId: role.id, personId: DEMO.homeroomTeacher };
    await principal.core.giveRole({
      ...grant,
      scope: { kind: "classes", sectionIds: [mine] },
    });
    const registrar = as(DEMO.homeroomTeacher);
    const correct = (lineItemId: string) =>
      kind(registrar.gradebook.setResult({ lineItemId, studentId, score: 6 }));
    expect(await correct(items[0]!.id)).toBe("ok");
    expect(await correct(items[1]!.id)).not.toBe("ok");
    expect((await teacher.gradebook.closedAccess({ sectionId: mine })).names).toHaveLength(2);
    expect((await teacher.gradebook.closedAccess({ sectionId: other })).names).toHaveLength(1);
    // Without the ability the same role grades open work only.
    await principal.core.saveRole({
      id: role.id,
      name: role.name,
      abilities: withNeeded(["changeGrades"]),
      confirmed: true,
    });
    expect(await correct(items[0]!.id)).toBe("periodClosed");
    await principal.core.takeRole(grant);
  });

  it("a correction counts by the rules the quarter closed with, reaches the family and is audited", async () => {
    await choose({ scores: "teachers" });
    const { id, item, cell, files } = await closedClass();
    // The 10 came from a file, so the next file may change it.
    await db
      .update(t.result)
      .set({ importSource: "csv", importedScore: 10 })
      .where(eq(t.result.lineItemId, item.id));
    await changeRules(id);
    await choose({ scores: "chosen" });
    const logged = async (action: "closedWork.changed" | "closedGrades.changed", about: string) => {
      const { action: a, subjectId } = t.auditEntry;
      const entries = await db
        .select()
        .from(t.auditEntry)
        .where(and(eq(a, action), eq(subjectId, about)))
        .orderBy(t.auditEntry.at);
      return entries.at(-1);
    };
    // Homework 4/10 and one missing, a test at 50%: (0.2 x 30 + 0.5 x 40) / 70, by the old weights.
    expect(await principal.imports.commitRecords(files)).toMatchObject({ rowsSkipped: [] });
    const familySees = async () =>
      (await parent.gradebook.studentGrades({ studentId, gradingPeriodId: "q1" })).find(
        (g) => g.section.id === id,
      )?.percent;
    expect(await familySees()).toBe(37.1);
    await principal.gradebook.setResult({ ...cell, score: 10 });
    expect(await familySees()).toBe(50);
    const { person } = await principal.core.me();
    const scores = await db
      .select()
      .from(t.auditEntry)
      .where(sql`${t.auditEntry.details}->>'assignmentId' = ${item.id}`)
      .orderBy(t.auditEntry.at);
    expect(
      scores.filter((e) => e.actorId === person.id).map((e) => [e.action, e.details["after"]]),
    ).toEqual([
      ["grade.changed", 4],
      ["grade.changed", 10],
    ]);
    await principal.assignments.setPosted({ assignmentId: item.id, posted: false });
    expect(await logged("closedWork.changed", item.id)).toMatchObject({
      actorId: person.id,
      details: {
        before: { posted: true, gradingPeriodId: "q1" },
        after: { posted: false, gradingPeriodId: "q1" },
      },
    });
    expect(await logged("closedGrades.changed", schoolId)).toMatchObject({
      actorId: person.id,
      details: {
        before: { rules: "keep", scores: "teachers" },
        after: { rules: "keep", scores: "chosen" },
      },
    });
  });

  it("work handed in after the quarter closed is kept, says when, and moves no closed grade", async () => {
    const id = await newClass();
    const [homework, quizzes] = (await rules(id)).categories;
    const paper = {
      sectionId: id,
      categoryId: homework!.id,
      kind: "homework" as const,
      description: "",
      dueAt: Q1_DUE,
      pointsPossible: 10,
      attachments: [],
    };
    clock.setNow("2026-10-21T16:00:00Z");
    const make = async (title: string, submission: "online" | "quiz") =>
      (
        await teacher.assignments.save({
          ...paper,
          title,
          submission,
          ...(submission === "quiz" && { kind: "quiz" as const, categoryId: quizzes!.id }),
        })
      ).lineItem.id;
    const [essay, again, never, quiz] = [
      await make("Essay", "online"),
      await make("Again", "online"),
      await make("Never graded", "online"),
      await make("Quiz", "quiz"),
    ];
    await teacher.quizzes.save({
      assignmentId: quiz,
      questions: [{ kind: "trueFalse", id: "q1", prompt: "Is 2 even?", points: 10, correct: true }],
      attempts: 1,
      accommodations: [],
    });
    const missing = { studentId, score: null, status: "missing" as const };
    for (const lineItemId of [essay, quiz])
      await teacher.gradebook.setResult({ ...missing, lineItemId });
    await student.assignments.submit({ assignmentId: again, text: "one", attachments: [] });
    await teacher.gradebook.setResult({ studentId, lineItemId: again, score: 8 });
    // Handed in, then marked missing by the teacher: that still counts as not turned in.
    const undone = await make("Undone", "online");
    await student.assignments.submit({ assignmentId: undone, text: "", attachments: [] });
    await teacher.gradebook.setResult({ ...missing, lineItemId: undone });
    clock.setNow(FAKE_SCHOOL_NOW);
    await choose({ scores: "chosen" });
    const todo = async () =>
      (await student.assignments.todo({ studentId })).map((x) => x.lineItem.id);
    expect(await todo()).toEqual(expect.arrayContaining([essay, quiz]));
    const before = await average(id, "q1");
    // Homework (0 + 8 + 0) / 30 and Quizzes 0: the missing work counts as 0.
    expect(before).toBe(13.3);

    for (const assignmentId of [essay, again, never])
      await student.assignments.submit({ assignmentId, text: "late", attachments: [] });
    await student.quizzes.start({ assignmentId: quiz });
    await student.quizzes.submit({
      assignmentId: quiz,
      answers: [{ kind: "trueFalse", value: true }],
    });
    expect(await average(id, "q1")).toBe(before);
    const results = new Map((await book(id, "q1")).results.map((r) => [r.lineItemId, r] as const));
    const now = "2026-12-09T10:00:00";
    expect(results.get(essay)).toMatchObject({ status: "missing", score: null, submittedAt: now });
    expect(results.get(quiz)).toMatchObject({ status: "missing", score: null, submittedAt: now });
    // A scored piece keeps the hand-in its late penalty counts from.
    expect(results.get(again)).toMatchObject({ score: 8 });
    expect(results.get(again)?.submittedAt).toMatch(/^2026-10-21/);
    expect(results.get(never)).toMatchObject({ score: null, submittedAt: now });
    // Nothing is lost: the teacher reads the work, and the student has nothing left to do.
    const { entries } = await teacher.assignments.queue({ assignmentId: essay });
    expect(entries.find((e) => e.student.id === studentId)?.submission?.text).toBe("late");
    const taken = await teacher.quizzes.take({ assignmentId: quiz, studentId });
    expect(taken.attempts).toHaveLength(1);
    expect(await todo()).not.toEqual(expect.arrayContaining([essay]));
    expect(await todo()).not.toEqual(expect.arrayContaining([quiz]));
    const { assignments } = await teacher.assignments.list({ sectionId: id });
    const turnedIn = Object.fromEntries(
      assignments.map((a) => [a.assignment.lineItem.id, a.turnedIn]),
    );
    expect(turnedIn).toEqual({ [essay]: 1, [again]: 1, [never]: 1, [quiz]: 1, [undone]: 0 });
    // Saving the form again with nothing new, or only a comment, doesn't make it outstanding again.
    for (const comment of [undefined, "Seen."])
      await principal.assignments.grade({
        assignmentId: essay,
        studentId,
        score: null,
        status: "missing",
        ...(comment && { comment }),
      });
    expect(await todo()).not.toEqual(expect.arrayContaining([essay]));
    const after = await teacher.assignments.list({ sectionId: id });
    expect(after.assignments.find((a) => a.assignment.lineItem.id === essay)?.turnedIn).toBe(1);
    // The people the school picked can still count it.
    await principal.gradebook.setResult({ studentId, lineItemId: essay, score: 9 });
    expect(await average(id, "q1")).toBeGreaterThan(before!);
  });

  it("an essay in a closed quiz is marked by the people the school picks", async () => {
    const id = await newClass();
    clock.setNow("2026-10-21T16:00:00Z");
    const [, quizzes] = (await rules(id)).categories;
    const { lineItem } = await teacher.assignments.save({
      sectionId: id,
      categoryId: quizzes!.id,
      title: "Essay quiz",
      kind: "quiz",
      description: "",
      dueAt: Q1_DUE,
      pointsPossible: 10,
      submission: "quiz",
      attachments: [],
    });
    const assignmentId = lineItem.id;
    await teacher.quizzes.save({
      assignmentId,
      questions: [{ kind: "essay", id: "q1", prompt: "Why?", points: 10 }],
      attempts: 1,
      accommodations: [],
    });
    await student.quizzes.start({ assignmentId });
    await student.quizzes.submit({ assignmentId, answers: [{ kind: "essay", text: "Because." }] });
    clock.setNow(FAKE_SCHOOL_NOW);
    await choose({ scores: "chosen" });
    const mark = (c: ApiClient) =>
      kind(
        c.quizzes.mark({
          assignmentId,
          studentId,
          attempt: 0,
          points: [{ questionId: "q1", points: 7 }],
        }),
      );
    expect(await mark(teacher)).toBe("periodClosed");
    const [attempt] = (await teacher.quizzes.take({ assignmentId, studentId })).attempts;
    expect(attempt?.score ?? null).toBeNull();
    expect(await average(id, "q1")).toBeNull();
    expect(await mark(principal)).toBe("ok");
    expect(await average(id, "q1")).toBe(70);
  });

  it("changing the setting moves no grade; the next rules change then reaches closed quarters, or not", async () => {
    const id = await newClass();
    await fill(id, Q1_DUE);
    await changeRules(id);
    expect(await average(id, "q1")).toBe(50);
    const opened = await rules(id);
    expect(opened.closedRules).toBe("keep");
    await choose({ rules: "change" });
    expect(await average(id, "q1")).toBe(50);
    expect((await rules(id)).closedRules).toBe("change");
    // An editor opened before the switch said closed quarters keep theirs: it is told to look again.
    const late = { ...opened, sectionId: id, latePercentPerDay: 5 };
    const refusal = async (input: typeof late) =>
      teacher.gradebook.setGradingRules(input).then(() => undefined, changedVersion);
    const version = await refusal(late);
    expect(version).toBeDefined();
    // With the version it was given too, until it says what the person now sees.
    expect(await refusal({ ...late, version: version! })).toBeDefined();
    expect(await average(id, "q1")).toBe(50);
    // Homework 1 and Tests 0.3 at 20 and 80: 44%, by today's rules in the closed quarter too.
    await reweigh(id, [0.2, 0, 0.8]);
    expect(await average(id, "q1")).toBe(44);
    expect(await kept(id)).toEqual([]);
    await choose({ rules: "keep" });
    expect(await average(id, "q1")).toBe(44);
    await reweigh(id, [0.6, 0.2, 0.2]);
    expect(await average(id, "q1")).toBe(44);
  });

  /** An online quiz with one essay, due in Quarter 2 unless `dueAt` says otherwise, posted. */
  async function essayQuiz(id: SectionId, dueAt = Q2_DUE) {
    const { lineItem } = await teacher.assignments.save({
      sectionId: id,
      categoryId: (await rules(id)).categories[1]!.id,
      title: "Essay quiz",
      kind: "quiz",
      description: "",
      dueAt,
      pointsPossible: 10,
      submission: "quiz",
      attachments: [],
    });
    const assignmentId = lineItem.id;
    await teacher.quizzes.save({
      assignmentId,
      questions: [{ kind: "essay", id: "q1", prompt: "Why?", points: 10 }],
      attempts: 3,
      accommodations: [],
    });
    await teacher.assignments.setPosted({ assignmentId, posted: true });
    const take = async () => {
      await student.quizzes.start({ assignmentId });
      await student.quizzes.submit({ assignmentId, answers: [{ kind: "essay", text: "So." }] });
    };
    const mark = (c: ApiClient, attempt: number, points: number) =>
      c.quizzes.mark({
        assignmentId,
        studentId,
        attempt,
        points: [{ questionId: "q1", points }],
      });
    const result = async (period: string) =>
      (await book(id, period)).results.find((r) => r.lineItemId === assignmentId);
    return { assignmentId, take, mark, result };
  }

  // Longer than the usual second: on a busy computer a call takes a while to reach its lock.
  const WAIT = { timeout: 15_000 };
  /** Runs `starts` while `change` is made but not saved yet: each one waits for it, or is done without waiting. */
  async function during<T>(
    change: (tx: import("./db/index.ts").SchoolDb) => Promise<unknown>,
    ...starts: ((over: () => boolean) => Promise<T>)[]
  ) {
    let settled = 0;
    let over = false;
    let started: Promise<T>[] = [];
    await db.transaction(async (tx) => {
      await change(tx);
      started = starts.map((start) => start(() => over).finally(() => settled++));
      await expect
        .poll(async () => {
          const { rows } = await db.execute<{ n: number }>(
            sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
          );
          return settled + rows[0]!.n;
        }, WAIT)
        .toBeGreaterThanOrEqual(starts.length);
      over = true;
    });
    return Promise.all(started);
  }

  it("whatever waits while the school chooses no one, or takes a role away, is refused", async () => {
    const c = await closedClass();
    const { lockClosedAccessToChange } = await import("./access.ts");
    const before = await c.rows();
    const names = Object.keys(c.ways);
    const chooseNoOne = async (tx: import("./db/index.ts").SchoolDb) => {
      await lockClosedAccessToChange(tx);
      await tx.update(t.school).set({ closedGrades: { rules: "keep", scores: "noOne" } });
    };
    const said: Record<string, string> = {};
    for (let i = 0; i < names.length; i += 4) {
      const some = names.slice(i, i + 4);
      const answers = await during(
        chooseNoOne,
        ...some.map((n) => () => kind(c.ways[n]!(principal))),
      );
      some.forEach((n, k) => (said[n] = answers[k]!));
      await choose({ scores: "teachers" });
    }
    expect(said).toEqual(c.every("periodClosed"));
    const [report] = await during(chooseNoOne, () => principal.imports.commitRecords(c.files));
    expect(report?.rowsSkipped).toMatchObject([{ line: 2, code: "readOnly" }]);
    expect(await c.rows()).toEqual(before);

    // The same for someone whose role goes while their save waits.
    await choose({ scores: "chosen" });
    const role = await principal.core.saveRole({
      name: "Corrector",
      abilities: withNeeded(["changeClosedGrades"]),
      confirmed: true,
    });
    const grant = { roleId: role.id, personId: DEMO.homeroomTeacher };
    await principal.core.giveRole({ ...grant, scope: { kind: "school" } });
    const corrector = as(DEMO.homeroomTeacher);
    const [answer] = await during(
      async (tx) => {
        await lockClosedAccessToChange(tx);
        await tx
          .update(t.staffRole)
          .set({ abilities: withNeeded(["changeGrades"]) })
          .where(eq(t.staffRole.id, role.id));
      },
      () => kind(corrector.gradebook.setResult({ ...c.cell, score: 1 })),
    );
    expect(answer).toBe("periodClosed");
    expect(await c.rows()).toEqual(before);
    await db.delete(t.roleGrant).where(eq(t.roleGrant.roleId, role.id));
  });

  it("whatever a role allows is refused when the role goes while it waits", async () => {
    const c = await closedClass();
    const { lockClosedAccessToChange } = await import("./access.ts");
    const [section] = await db
      .select()
      .from(t.sectionMember)
      .where(and(eq(t.sectionMember.personId, DEMO.teacher), eq(t.sectionMember.kind, "teacher")));
    const taught = section!.sectionId;
    const { categories, version, latePercentPerDay, missingPercent } = await rules(c.id);
    const open = await newWork(c.id, categories[0]!.id, Q2_DUE);
    const helper = as(DEMO.homeroomTeacher);
    const person = "New,Person,3,Some,Parent,some.parent@example.org,(813) 555-0142";
    const waits: Record<string, () => Promise<unknown>> = {
      "the setting": () => helper.gradebook.setClosedGrades({ scores: "noOne" }),
      "a grade in an open quarter": () =>
        helper.gradebook.setResult({ lineItemId: open.id, studentId, score: 9 }),
      "an open assignment": () =>
        helper.assignments.save({ ...c.paper, id: open.id, title: "Renamed", dueAt: Q2_DUE }),
      "the grading rules": () =>
        helper.gradebook.setGradingRules({
          sectionId: c.id,
          version,
          categories: categories.map((x) => ({ ...x, name: `${x.name} 2` })),
          latePercentPerDay,
          missingPercent,
          closedRules: "keep",
        }),
      "a file of grades": () => helper.imports.commitRecords(c.files),
      "a Classroom class": () =>
        helper.imports.commitClassroom({
          courseId: `gc-${taught}`,
          sectionId: taught,
          decisions: [],
        }),
      "a file of people": () =>
        helper.imports.commit({
          csv: [IMPORT_COLUMNS.join(","), person].join("\n"),
          decisions: {},
        }),
    };
    const stored = async () => ({
      ...(await c.rows()),
      rules: await rules(c.id),
      school: await db.select().from(t.school),
      people: await db.$count(t.person),
      results: await db.$count(t.result),
      audited: await db.$count(t.auditEntry, eq(t.auditEntry.actorId, DEMO.homeroomTeacher)),
    });
    const role = await principal.core.saveRole({
      name: "Helper",
      abilities: withNeeded([
        "changeSchoolSettings",
        "changeGrades",
        "importGrades",
        "managePeople",
      ]),
      confirmed: true,
    });
    // Every way to change a grade too, in a quarter still open: nothing else refuses those.
    clock.setNow("2026-10-21T16:00:00Z");
    for (const [name, way] of Object.entries(c.ways)) waits[name] = () => way(helper);
    const said: Record<string, string> = {};
    const before = await stored();
    for (const [name, call] of Object.entries(waits)) {
      await principal.core.giveRole({
        roleId: role.id,
        personId: DEMO.homeroomTeacher,
        scope: { kind: "school" },
      });
      const [answer] = await during(
        async (tx) => {
          await lockClosedAccessToChange(tx);
          await tx.delete(t.roleGrant).where(eq(t.roleGrant.roleId, role.id));
        },
        () => kind(call()),
      );
      said[name] = answer!;
    }
    expect(said).toEqual(Object.fromEntries(Object.keys(waits).map((n) => [n, "forbidden"])));
    expect(await stored()).toEqual(before);
  });

  it("a copy waiting while the role over the class it comes from goes is refused", async () => {
    const c = await closedClass();
    const { lockClosedAccessToChange } = await import("./access.ts");
    const open = await newWork(c.id, (await rules(c.id)).categories[0]!.id, Q2_DUE);
    const target = await newClass();
    await db.insert(t.sectionMember).values({
      sectionId: target,
      personId: DEMO.homeroomTeacher,
      kind: "teacher",
      startsOn: "2026-08-12",
    });
    const role = await principal.core.saveRole({
      name: "Source grader",
      abilities: withNeeded(["changeGrades"]),
      confirmed: true,
    });
    const copier = as(DEMO.homeroomTeacher);
    const giveRole = () =>
      principal.core.giveRole({
        roleId: role.id,
        personId: DEMO.homeroomTeacher,
        scope: { kind: "classes", sectionIds: [c.id] },
      });
    const copies = () => db.$count(t.lineItem, eq(t.lineItem.sectionId, target));
    for (const assignmentId of [open.id, c.item.id]) {
      const copy = () => kind(copier.assignments.copy({ assignmentId, sectionId: target }));
      await giveRole();
      const [answer] = await during(async (tx) => {
        await lockClosedAccessToChange(tx);
        await tx.delete(t.roleGrant).where(eq(t.roleGrant.roleId, role.id));
      }, copy);
      expect(answer).toBe("forbidden");
      expect(await copies()).toBe(0);
    }
    // With the role it goes through, so nothing else refused it.
    await giveRole();
    expect(await kind(copier.assignments.copy({ assignmentId: open.id, sectionId: target }))).toBe(
      "ok",
    );
    await db.delete(t.roleGrant).where(eq(t.roleGrant.roleId, role.id));
  });

  it("names someone who may correct closed grades only through a staff group", async () => {
    const id = await newClass();
    await choose({ scores: "chosen" });
    const role = await principal.core.saveRole({
      name: "Group corrector",
      abilities: withNeeded(["changeClosedGrades"]),
      confirmed: true,
    });
    const names = async () => (await teacher.gradebook.closedAccess({ sectionId: id })).names;
    const before = await names();
    // A parent with no staff role of their own.
    const [helper] = await db.select().from(t.person).where(eq(t.person.id, DEMO.parent));
    expect(helper!.roles).toEqual(["parent"]);
    const group = await principal.core.saveGroup({
      name: "Closed correctors",
      members: { kind: "people", personIds: [DEMO.parent] },
      roles: [{ roleId: role.id, scope: { kind: "classes", sectionIds: [id] } }],
    });
    try {
      expect((await parent.gradebook.closedAccess({ sectionId: id })).mayChange).toBe(true);
      expect((await names()).toSorted()).toEqual(
        [...before, `${helper!.givenName} ${helper!.familyName}`].toSorted(),
      );
    } finally {
      await principal.core.deleteGroup({ groupId: group.id });
    }
  });

  it("work handed in and marked missing in the same second goes by which came last", async () => {
    const id = await newClass();
    const [homework] = (await rules(id)).categories;
    const paper = {
      sectionId: id,
      categoryId: homework!.id,
      kind: "homework" as const,
      description: "",
      dueAt: Q1_DUE,
      pointsPossible: 10,
      attachments: [],
    };
    // Set while the quarter was open; the clock then stands still, so every time below is the same.
    clock.setNow("2026-10-21T16:00:00Z");
    const essay = async () =>
      (await teacher.assignments.save({ ...paper, title: "Essay", submission: "online" })).lineItem
        .id;
    const handIn = (assignmentId: string) =>
      student.assignments.submit({ assignmentId, text: "Here.", attachments: [] });
    const quiz = async () => {
      const { lineItem } = await teacher.assignments.save({
        ...paper,
        title: "Quiz",
        kind: "quiz",
        submission: "quiz",
      });
      await teacher.quizzes.save({
        assignmentId: lineItem.id,
        questions: [
          { kind: "trueFalse", id: "q1", prompt: "Is 2 even?", points: 10, correct: true },
        ],
        attempts: 2,
        accommodations: [],
      });
      return lineItem.id;
    };
    const take = async (assignmentId: string) => {
      await student.quizzes.start({ assignmentId });
      await student.quizzes.submit({ assignmentId, answers: [{ kind: "trueFalse", value: true }] });
    };
    const work = [
      { lineItemId: await essay(), again: await essay(), send: handIn },
      { lineItemId: await quiz(), again: await quiz(), send: take },
    ];
    clock.setNow(FAKE_SCHOOL_NOW);
    const mark = (lineItemId: string, status: "missing" | "excused", score: number | null = null) =>
      teacher.gradebook.setResult({ lineItemId, studentId, score, status });
    const said = async (lineItemId: string) => {
      const todo = await student.assignments.todo({ studentId });
      const { assignments } = await teacher.assignments.list({ sectionId: id });
      return {
        todo: todo.some((x) => x.lineItem.id === lineItemId),
        turnedIn: assignments.find((a) => a.assignment.lineItem.id === lineItemId)?.turnedIn,
      };
    };
    const outstanding = { todo: true, turnedIn: 0 };
    const handedIn = { todo: false, turnedIn: 1 };
    for (const { lineItemId, again, send } of work) {
      await mark(lineItemId, "missing");
      expect(await said(lineItemId)).toEqual(outstanding);
      await send(lineItemId);
      expect(await said(lineItemId)).toEqual(handedIn);
      // Another mark between them makes the second "missing" a new one.
      await mark(lineItemId, "excused");
      await mark(lineItemId, "missing");
      expect(await said(lineItemId)).toEqual(outstanding);

      await send(again);
      await mark(again, "missing");
      expect(await said(again)).toEqual(outstanding);
      // A missing mark that keeps a typed score hears of a hand-in too.
      await mark(again, "missing", 5);
      await send(again);
      expect(await said(again)).toEqual(handedIn);
    }
  });

  it("the choice and the roles wait for a grade being saved, but not for a student handing in", async () => {
    const c = await closedClass();
    const { closedAccessLock } = await import("./access.ts");
    const { lockWork } = await import("./gradebook.ts");
    const saving = (tx: import("./db/index.ts").SchoolDb) =>
      tx.execute(sql`select ${closedAccessLock}`);
    const reader = { name: "Reader", abilities: withNeeded(["viewWork"]), confirmed: true };
    // Each is done only once the save is over.
    const calls = [() => choose({ scores: "noOne" }), () => principal.core.saveRole(reader)];
    for (const call of calls)
      expect(await during(saving, (over) => call().then(over))).toEqual([true]);
    await db.transaction(async (tx) => {
      await lockWork(tx, c.item.id, null);
      await choose({ scores: "teachers" });
    });
  });

  it("an import that waited for a teacher's correction keeps it and says so", async () => {
    const c = await closedClass();
    const [category] = (await rules(c.id)).categories;
    const file = (score: number) => ({
      kind: "grades" as const,
      csv: [
        "section_id,student_id,assignment_id,assignment_title,category,points_possible,due_date,score",
        `${c.id},${studentId},raced,Raced,${category!.name},10,2026-12-08,${score}`,
      ].join("\n"),
    });
    await db
      .insert(t.importRef)
      .values({ schoolId, kind: "person", source: "csv", sourceId: studentId, recordId: studentId })
      .onConflictDoNothing();
    expect((await principal.imports.commitRecords(file(10))).rowsSkipped).toEqual([]);
    const [item] = (await book(c.id, "q2")).lineItems.filter((li) => li.title === "Raced");
    const cell = eq(t.result.lineItemId, item!.id);
    const [report] = await during(
      (tx) => tx.update(t.result).set({ score: 7 }).where(cell),
      () => principal.imports.commitRecords(file(4)),
    );
    expect(report).toMatchObject({
      created: 0,
      updated: 0,
      rowsSkipped: [{ line: 2, code: "editedHere" }],
    });
    expect((await db.select().from(t.result).where(cell))[0]).toMatchObject({
      score: 7,
      importedScore: 10,
    });
    // The same answer when the correction came first.
    expect((await principal.imports.commitRecords(file(4))).rowsSkipped).toMatchObject([
      { line: 2, code: "editedHere" },
    ]);
  });

  it("a repeated import keeps a mark that took its score away", async () => {
    const c = await closedClass();
    const marks = [
      { score: null, status: "excused" as const },
      { score: null, status: "missing" as const },
      { score: null },
    ];
    for (const mark of marks) {
      // As the file left it.
      await db
        .update(t.result)
        .set({ score: 4, status: "graded", importSource: "csv", importedScore: 4 })
        .where(eq(t.result.lineItemId, c.item.id));
      await teacher.gradebook.setResult({ ...c.cell, ...mark });
      const cell = () => db.select().from(t.result).where(eq(t.result.lineItemId, c.item.id));
      const stays = await cell();
      for (const csv of [c.files.csv, c.files.csv.replace(",4,", ",6,")]) {
        const report = await principal.imports.commitRecords({ kind: "grades", csv });
        expect(report).toMatchObject({
          rowsSkipped: [{ line: 2, code: "editedHere" }],
        });
        expect(await cell()).toEqual(stays);
      }
    }
  });

  it("a grade saved while its work moves into a closed quarter is refused, every way", async () => {
    const id = await newClass();
    await fill(id, Q1_DUE);
    const item = await scored(id, (await rules(id)).categories[0]!.id, Q2_DUE, 9);
    const work = { studentId, assignmentId: item.id };
    await teacher.rubrics.save({
      assignmentId: item.id,
      criteria: [{ title: "Neat", levels: [{ title: "Yes", points: 10 }] }],
    });
    const quiz = await essayQuiz(id);
    await quiz.take();
    await choose({ scores: "chosen" });
    const { gradeMany } = await import("./gradebook.ts");
    const ways: [string, string, () => Promise<unknown>][] = [
      [
        item.id,
        "score",
        () => teacher.gradebook.setResult({ ...work, lineItemId: item.id, score: 3 }),
      ],
      [item.id, "grading page", () => teacher.assignments.grade({ ...work, score: 4 })],
      [
        item.id,
        "own due date",
        () => teacher.assignments.setDueDate({ ...work, dueAt: "2026-12-09T15:00:00" }),
      ],
      [item.id, "rubric picks", () => teacher.rubrics.assess({ ...work, picks: [0] })],
      [
        item.id,
        "import",
        () =>
          db
            .transaction((tx) =>
              gradeMany(
                tx,
                {
                  schoolId,
                  grader: {
                    id: DEMO.teacher,
                    stillGrades: async () => {},
                    mayChangeClosed: async () => false,
                  },
                  importedFrom: "csv",
                },
                [{ lineItemId: item.id, studentId, edit: { score: 2 } }],
              ),
            )
            // An import leaves the grade out and says so; the rest of the file goes in.
            .then((left) => left.map((x) => x?.reason).join()),
      ],
      [quiz.assignmentId, "quiz marks", () => quiz.mark(teacher, 0, 1)],
    ];
    const where = (lineItemId: string) => eq(t.lineItem.id, lineItemId);
    const said: Record<string, unknown> = {};
    for (const [lineItemId, name, way] of ways) {
      let saving: Promise<unknown> | undefined;
      let settled = false;
      await db.transaction(async (tx) => {
        await tx.update(t.lineItem).set({ gradingPeriodId: "q1" }).where(where(lineItemId));
        saving = way()
          .catch(errorKind)
          .finally(() => (settled = true));
        // Until the save waits for this move, or is done without waiting.
        await expect
          .poll(async () => {
            const { rows } = await db.execute<{ n: number }>(
              sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
            );
            return settled || rows[0]!.n > 0;
          })
          .toBe(true);
      });
      said[name] = await saving;
      await db.update(t.lineItem).set({ gradingPeriodId: "q2" }).where(where(lineItemId));
    }
    expect(said).toEqual({
      ...Object.fromEntries(ways.map(([, name]) => [name, "periodClosed"])),
      import: "readOnly",
    });
    const [stored] = await db.select().from(t.result).where(eq(t.result.lineItemId, item.id));
    expect(stored?.score).toBe(9);
    expect((await quiz.result("q2"))?.score).toBeNull();
  });

  it("grades and changes to the same work at the same moment all go through, whatever their order", async () => {
    const id = await newClass();
    const categories = (await rules(id)).categories;
    const item = await scored(id, categories[0]!.id, Q2_DUE, 9);
    const quiz = await essayQuiz(id);
    await quiz.take();
    const work = { studentId, assignmentId: item.id };
    const criteria = [{ title: "Neat", levels: [{ title: "Yes", points: 10 }] }];
    await teacher.rubrics.save({ assignmentId: item.id, criteria });
    const saveWork = (c: ApiClient, n: number) =>
      c.assignments.save({
        id: item.id,
        sectionId: id,
        categoryId: categories[n % 2]!.id,
        title: "Fractions",
        kind: "homework",
        description: "",
        dueAt: n % 3 ? Q2_DUE : Q1_DUE,
        pointsPossible: 10,
        submission: "paper",
        attachments: [],
      });
    const said: string[] = [];
    for (let n = 0; n < 12; n++)
      said.push(
        ...(await Promise.all(
          [
            saveWork(principal, n),
            saveWork(teacher, n + 1),
            teacher.gradebook.setResult({ studentId, lineItemId: item.id, score: n }),
            principal.assignments.grade({ ...work, score: n }),
            principal.assignments.setDueDate({ ...work, dueAt: n % 2 ? Q2_DUE : null }),
            teacher.assignments.setPosted({ assignmentId: item.id, posted: n % 2 === 0 }),
            teacher.rubrics.save({ assignmentId: item.id, criteria }),
            principal.rubrics.assess({ ...work, picks: [0] }),
            quiz.mark(teacher, 0, (n % 10) + 1),
            teacher.assignments.setPosted({ assignmentId: quiz.assignmentId, posted: n % 2 === 0 }),
          ].map(kind),
        )),
      );
    expect(new Set(said)).toEqual(new Set(["ok"]));
  });

  it("a worse attempt later leaves the grade and its hand-in time, and a mark that moves the time is audited", async () => {
    const id = await newClass();
    await changeRules(id);
    clock.setNow("2026-12-08T17:00:00Z");
    const quiz = await essayQuiz(id);
    await quiz.take();
    await quiz.mark(teacher, 0, 8);
    expect(await average(id, "q2")).toBe(80);
    const first = (await quiz.result("q2"))!.submittedAt!;
    // A day late, which takes 10% off.
    clock.setNow("2026-12-09T17:00:00Z");
    await quiz.take();
    await quiz.mark(teacher, 1, 2);
    expect(await quiz.result("q2")).toMatchObject({
      score: 8,
      status: "graded",
      submittedAt: first,
    });
    expect(await average(id, "q2")).toBe(80);
    const logged = async () =>
      (
        await db
          .select({ details: t.auditEntry.details })
          .from(t.auditEntry)
          .where(sql`${t.auditEntry.details}->>'assignmentId' = ${quiz.assignmentId}`)
          .orderBy(t.auditEntry.at)
      ).map((e) => e.details);
    expect(await logged()).toHaveLength(1);
    // Now the second counts, and the time its penalty is worked out from comes with it.
    await quiz.mark(teacher, 1, 10);
    const later = (await quiz.result("q2"))!.submittedAt!;
    expect(later > first).toBe(true);
    expect(await average(id, "q2")).toBe(90);
    expect((await logged()).at(-1)).toMatchObject({
      before: 8,
      after: 10,
      submittedAt: { before: first, after: later },
    });
    // The same score from the earlier attempt: only the time changes, and that is audited too.
    await quiz.mark(teacher, 0, 10);
    expect(await average(id, "q2")).toBe(100);
    expect((await logged()).at(-1)).toMatchObject({
      before: 10,
      after: 10,
      submittedAt: { before: later, after: first },
    });
  });

  it("an attempt after the quarter closed, marked worse, moves nothing", async () => {
    const id = await newClass();
    await changeRules(id);
    clock.setNow("2026-10-20T16:00:00Z");
    const quiz = await essayQuiz(id, Q1_DUE);
    await quiz.take();
    await quiz.mark(teacher, 0, 10);
    clock.setNow(FAKE_SCHOOL_NOW);
    await choose({ scores: "chosen" });
    const before = await quiz.result("q1");
    expect(await average(id, "q1")).toBe(100);
    await quiz.take();
    await quiz.mark(principal, 1, 2);
    expect(await quiz.result("q1")).toMatchObject({ score: 10, submittedAt: before?.submittedAt });
    expect(await average(id, "q1")).toBe(100);
  });

  /** A posted quiz of two five-point essays, and what each reader says of it. */
  async function twoEssays(due: string, quarter: "q1" | "q2") {
    const id = await newClass();
    const { lineItem } = await teacher.assignments.save({
      sectionId: id,
      categoryId: (await rules(id)).categories[1]!.id,
      title: "Two essays",
      kind: "quiz",
      description: "",
      dueAt: due,
      pointsPossible: 10,
      submission: "quiz",
      attachments: [],
    });
    const assignmentId = lineItem.id;
    await teacher.quizzes.save({
      assignmentId,
      questions: ["a", "b"].map((q) => ({ kind: "essay", id: q, prompt: "Why?", points: 5 })),
      attempts: 3,
      accommodations: [],
    });
    await teacher.assignments.setPosted({ assignmentId, posted: true });
    const isIt = (x: { lineItem: { id: string } }) => x.lineItem.id === assignmentId;
    const result = async () =>
      (await book(id, quarter)).results.find((r) => r.lineItemId === assignmentId);
    return {
      result,
      take: async () => {
        await student.quizzes.start({ assignmentId });
        const answer = { kind: "essay" as const, text: "So." };
        await student.quizzes.submit({ assignmentId, answers: [answer, answer] });
      },
      points: (attempt: number, points: Record<string, number>) =>
        principal.quizzes.mark({
          assignmentId,
          studentId,
          attempt,
          points: Object.entries(points).map(([questionId, n]) => ({ questionId, points: n })),
        }),
      set: (score: number | null, status?: "missing" | "excused" | "late") =>
        principal.gradebook.setResult({ lineItemId: assignmentId, studentId, score, status }),
      says: async () => {
        const grades = await parent.gradebook.studentGrades({
          studentId,
          gradingPeriodId: quarter,
        });
        const family = grades.find((g) => g.section.id === id);
        return {
          averages: [await average(id, quarter), family?.percent],
          missing: family?.missingCount,
          toGrade: (await teacher.assignments.toGrade()).find(isIt)?.waiting ?? 0,
          todo: (await student.assignments.todo({ studentId })).some(isIt),
          status: (await result())?.status,
        };
      },
    };
  }

  it("part of an essay quiz's points moves no closed grade: the score does, once every essay has points", async () => {
    const quiz = await twoEssays(Q1_DUE, "q1");
    await quiz.set(null, "missing");
    await choose({ scores: "chosen" });
    const owed = { averages: [0, 0], missing: 1, toGrade: 0, todo: true, status: "missing" };
    expect(await quiz.says()).toEqual(owed);
    await quiz.take();
    const waiting = { ...owed, toGrade: 1, todo: false };
    expect(await quiz.says()).toEqual(waiting);
    const before = await quiz.result();
    expect(before?.handedInSince).toBe(true);
    // The page is told that the result is as it was.
    expect(await quiz.points(0, { a: 4 })).toMatchObject({ score: null, result: null });
    expect(await quiz.result()).toEqual(before);
    expect(await quiz.says()).toEqual(waiting);
    await quiz.points(0, { b: 4 });
    const done = { averages: [80, 80], missing: 0, toGrade: 0, todo: false, status: "late" };
    expect(await quiz.says()).toEqual(done);
  });

  it("only a score or a mark someone saves changes a closed quiz's grade, whatever came before", async () => {
    type Quiz = Awaited<ReturnType<typeof twoEssays>>;
    const full = (a: number) => ({ a, b: 4 });
    /** `before` sets the grade up, `part` may not move it, `score` may. */
    const cases: Record<
      string,
      {
        before: (q: Quiz) => Promise<unknown>;
        part: (q: Quiz) => Promise<unknown>;
        score: (q: Quiz) => Promise<unknown>;
        then: { score: number | null; status: string };
      }
    > = {
      "a second attempt handed in, the first still without all its points": {
        before: async (q) => [
          await q.set(null, "missing"),
          await q.take(),
          await q.points(0, { a: 4 }),
        ],
        part: async (q) => [await q.take(), await q.points(1, { a: 5 })],
        score: (q) => q.points(1, { b: 5 }),
        then: { score: 10, status: "late" },
      },
      "one attempt scored, another in part": {
        before: async (q) => [await q.take(), await q.points(0, full(4))],
        part: async (q) => [await q.take(), await q.points(1, { a: 5 })],
        score: (q) => q.points(1, { b: 5 }),
        then: { score: 10, status: "late" },
      },
      "marked missing over a scored attempt": {
        before: async (q) => [
          await q.take(),
          await q.points(0, full(4)),
          await q.set(null, "missing"),
        ],
        part: async (q) => [await q.take(), await q.points(1, { a: 5 })],
        score: (q) => q.points(1, { b: 5 }),
        then: { score: 10, status: "late" },
      },
      "a score cleared, over a scored attempt": {
        // Handing in again puts it on the to-grade list: still no score, so still no grade.
        before: async (q) => {
          await q.take();
          await q.points(0, full(4));
          await q.set(null);
          expect((await q.says()).averages).toEqual([null, null]);
          await q.take();
          expect(await q.says()).toMatchObject({ averages: [null, null], missing: 0, toGrade: 1 });
        },
        part: (q) => q.points(1, { a: 5 }),
        score: (q) => q.points(1, { b: 5 }),
        then: { score: 10, status: "late" },
      },
      "a late mark without a score": {
        before: async (q) => [await q.take(), await q.set(null, "late")],
        part: (q) => q.points(0, { a: 4 }),
        score: (q) => q.points(0, { b: 4 }),
        then: { score: 8, status: "late" },
      },
      "a score typed over the quiz's": {
        before: async (q) => [await q.take(), await q.points(0, full(4)), await q.set(3)],
        part: async (q) => [await q.take(), await q.points(1, { a: 5 })],
        score: (q) => q.points(1, { b: 5 }),
        then: { score: 3, status: "graded" },
      },
      excused: {
        before: async (q) => [await q.set(null, "excused"), await q.take()],
        part: (q) => q.points(0, { a: 4 }),
        score: (q) => q.points(0, { b: 4 }),
        then: { score: null, status: "excused" },
      },
      // Points can be lowered, never emptied, so a marked attempt keeps a score.
      "points lowered after they were complete": {
        before: async (q) => [await q.take(), await q.points(0, full(4))],
        part: (q) => q.take(),
        score: (q) => q.points(0, { a: 0 }),
        then: { score: 4, status: "late" },
      },
    };
    const grade = async (q: Quiz) => {
      const { averages, missing } = await q.says();
      const r = await q.result();
      return { averages, missing, score: r?.score, status: r?.status, gradedAt: r?.gradedAt };
    };
    for (const [name, c] of Object.entries(cases)) {
      const quiz = await twoEssays(Q1_DUE, "q1");
      await c.before(quiz);
      const before = await grade(quiz);
      await c.part(quiz);
      expect.soft(await grade(quiz), name).toEqual(before);
      await c.score(quiz);
      expect.soft(await quiz.result(), name).toMatchObject(c.then);
    }
  }, 120_000);

  it("in an open quarter, part of the points still puts missing work back to waiting", async () => {
    const quiz = await twoEssays(Q2_DUE, "q2");
    await quiz.take();
    await quiz.set(null, "missing");
    await quiz.points(0, { a: 4 });
    expect(await quiz.result()).toMatchObject({ score: null, status: "submitted" });
  });

  it("families never get the score a file brought, held or posted after a correction", async () => {
    const id = await newClass();
    const item = await scored(id, (await rules(id)).categories[0]!.id, Q2_DUE, 5);
    const assignmentId = item.id;
    await db
      .update(t.result)
      .set({ importSource: "csv", importedScore: 5 })
      .where(eq(t.result.lineItemId, item.id));
    await teacher.assignments.setPosted({ assignmentId, posted: false });
    await teacher.gradebook.setResult({ studentId, lineItemId: item.id, score: 8 });
    const answers = async (c: ApiClient) => {
      const got = await c.assignments.get({ assignmentId, studentId });
      const grades = await c.gradebook.studentGrades({ studentId });
      const page = await c.gradebook.classPage({ studentId, sectionId: id });
      const home = c === student && (await c.home.student({ studentId }));
      const todo = await c.assignments.todo({ studentId });
      return { result: got.result, all: JSON.stringify([got, grades, page, home, todo]) };
    };
    for (const posted of [false, true]) {
      await teacher.assignments.setPosted({ assignmentId, posted });
      for (const c of [student, parent]) {
        const { result, all } = await answers(c);
        expect(result?.score).toBe(posted ? 8 : null);
        expect(all).not.toContain('"imported"');
      }
    }
    // The class's staff still see where it came from.
    expect((await teacher.assignments.get({ assignmentId, studentId })).result?.imported).toEqual({
      source: "csv",
      score: 5,
    });
  });

  it("the upgrade starts with the school's defaults, and a hand-in after a missing mark still counts", async () => {
    const file = new URL("../drizzle/school/0076_closed_grades.sql", import.meta.url);
    const statements = (await readFile(file, "utf8")).split("--> statement-breakpoint");
    const id = await newClass();
    const [homework] = (await rules(id)).categories;
    const [before, after, unmarked] = [
      await scored(id, homework!.id, Q1_DUE, null),
      await scored(id, homework!.id, Q1_DUE, null),
      await scored(id, homework!.id, Q1_DUE, 5),
    ];
    const times = { submittedAt: "2026-10-21T10:00:00", gradedAt: "2026-10-22T10:00:00" };
    const rollback = new Error("rollback");
    const attempt = db.transaction(async (tx) => {
      const set = (lineItemId: string, values: Partial<typeof times>) =>
        tx.update(t.result).set(values).where(eq(t.result.lineItemId, lineItemId));
      await set(before.id, times);
      await set(after.id, { ...times, submittedAt: "2026-10-23T10:00:00" });
      await set(unmarked.id, { ...times, submittedAt: "2026-10-23T10:00:00" });
      await tx.execute(sql`alter table result drop column handed_in_since`);
      await tx.execute(sql`alter table school drop column closed_grades`);
      for (const statement of statements) await tx.execute(sql.raw(statement));
      const [row] = await tx.select().from(t.school);
      expect(row!.closedGrades).toEqual({ rules: "keep", scores: "chosen" });
      const since = await tx.select().from(t.result).where(eq(t.result.handedInSince, true));
      const ours = [before.id, after.id, unmarked.id];
      expect(since.map((r) => r.lineItemId).filter((x) => ours.includes(x))).toEqual([after.id]);
      throw rollback;
    });
    await expect(attempt).rejects.toBe(rollback);
  });

  it("the upgrade of a filled school moves no average", async () => {
    // Last: it takes this school back to before the migration.
    const id = await newClass();
    await fill(id, Q1_DUE);
    // Before this version, a change moved closed quarters too: this class already shows 82.5.
    await changeRules(id);
    await db.execute(sql`drop table closed_grading_rules`);
    const file = new URL("../drizzle/school/0072_closed_grading_rules.sql", import.meta.url);
    const averages = async () => {
      const all = [];
      for (const { id: sectionId } of await db.select({ id: t.section.id }).from(t.section))
        for (const gradingPeriodId of ["q1", "q2"])
          all.push((await principal.gradebook.section({ sectionId, gradingPeriodId })).averages);
      return all;
    };
    // What the version before showed: every quarter by the class's current rules.
    const { weightedPercent } = await import("@school-os/contract");
    const { gradebookRecords } = await import("./gradebook.ts");
    const records = await gradebookRecords(db);
    const dueDates = await db.select().from(t.dueDate);
    const allRules = await db.select().from(t.gradingRules);
    const old = [];
    for (const { id: sectionId } of await db.select({ id: t.section.id }).from(t.section))
      for (const gradingPeriodId of ["q1", "q2"]) {
        const items = records.lineItems.filter(
          (li) => li.sectionId === sectionId && li.gradingPeriodId === gradingPeriodId,
        );
        const own = new Set(items.map((li) => li.id));
        const { students } = await principal.gradebook
          .section({ sectionId, gradingPeriodId: "q2" })
          .catch(() => ({ students: [] }));
        old.push(
          Object.fromEntries(
            students.map((s) => [
              s.id,
              weightedPercent(
                records.categories.filter((c) => c.sectionId === sectionId),
                items,
                records.results.filter((r) => r.studentId === s.id && own.has(r.lineItemId)),
                allRules.find((r) => r.sectionId === sectionId) ?? {
                  latePercentPerDay: 0,
                  missingPercent: 0,
                },
                dueDates,
              ),
            ]),
          ),
        );
      }
    for (const statement of (await readFile(file, "utf8")).split("--> statement-breakpoint"))
      await db.execute(sql.raw(statement));
    expect(await db.select().from(t.closedGradingRules)).toEqual([]);
    const now = await averages();
    expect(now.length).toBeGreaterThan(100);
    expect(now).toEqual(old);
    expect(await average(id, "q1")).toBe(82.5);
    // From here on, the closed quarter keeps what it showed at the upgrade.
    await reweigh(id, [0, 0, 1]);
    expect(await average(id, "q1")).toBe(82.5);
  }, 60_000);
});
