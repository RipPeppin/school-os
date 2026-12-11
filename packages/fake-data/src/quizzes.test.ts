// Quizzes (issues 194, 99): building, taking and marking, who sees answers and scores, and the
// cheating deterrents.
import { describe, expect, it, vi } from "vitest";
import { countedScore, type QuizAnswer } from "@school-os/contract";
import { DEMO, createFakeClient, generateDataset } from "./index.ts";

const data = generateDataset();
const geometry = data.sections.find((s) => s.courseName === "Geometry")!;
const category = data.categories.find((c) => c.sectionId === geometry.id)!;
const layla = data.people.find((p) => p.id === "student-demo-10")!.id;

const questions = [
  {
    kind: "choice" as const,
    id: "angles",
    prompt: "Angles in a triangle?",
    points: 2,
    options: ["90", "180"],
    correct: [1],
  },
  {
    kind: "trueFalse" as const,
    id: "ssa",
    prompt: "SSA proves congruence.",
    points: 1,
    correct: false,
  },
];
const right = [
  { kind: "choice" as const, picked: [1] },
  { kind: "trueFalse" as const, value: false },
];
const wrong = [
  { kind: "choice" as const, picked: [0] },
  { kind: "trueFalse" as const, value: true },
];

/** One shared fake school, so the teacher's quiz is there when students take it. */
function school() {
  let viewer: string = DEMO.teacher;
  const client = createFakeClient({ getViewerId: () => viewer });
  const as = (id: string) => ((viewer = id), client);
  return { as };
}

async function quizIn(
  as: ReturnType<typeof school>["as"],
  attempts = 2,
  settings: { timeLimit?: number; accessCode?: string } = {},
) {
  const assignment = await as(DEMO.teacher).assignments.save({
    sectionId: geometry.id,
    categoryId: category.id,
    title: "Triangles quiz",
    kind: "quiz",
    description: "",
    dueAt: "2026-12-20T23:59",
    pointsPossible: 10,
    submission: "quiz",
    attachments: [],
  });
  const id = assignment.lineItem.id;
  await as(DEMO.teacher).quizzes.save({ assignmentId: id, questions, attempts, ...settings });
  return id;
}

/** Layla starts an attempt and hands in these answers. */
async function attempt(as: ReturnType<typeof school>["as"], id: string, answers: QuizAnswer[]) {
  await as(layla).quizzes.start({ assignmentId: id });
  return as(layla).quizzes.submit({ assignmentId: id, answers });
}

describe("quizzes", () => {
  it("sets the assignment's points to the questions' total", async () => {
    const { as } = school();
    const id = await quizIn(as);
    const work = await as(DEMO.teacher).assignments.get({ assignmentId: id });
    expect(work.assignment.lineItem.pointsPossible).toBe(3);
    expect(await as(DEMO.teacher).quizzes.get({ assignmentId: id })).toMatchObject({ attempts: 2 });
  });

  it("shows students the questions without answers, and keeps the quiz from other people", async () => {
    const { as } = school();
    const id = await quizIn(as);
    const view = await as(layla).quizzes.take({ assignmentId: id });
    expect(view).toMatchObject({ questionCount: 2, open: null, needsCode: false });
    const started = await as(layla).quizzes.start({ assignmentId: id });
    expect(started.questions).toHaveLength(2);
    expect(JSON.stringify(started)).not.toContain("correct");
    await expect(as(layla).quizzes.get({ assignmentId: id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(as(DEMO.student612).quizzes.take({ assignmentId: id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("marks each attempt, keeps the best, holds the score until posted, and stops at the limit", async () => {
    const { as } = school();
    const id = await quizIn(as);
    const first = await attempt(as, id, right);
    expect(first.score).toBeNull(); // new work starts held
    await attempt(as, id, wrong);
    await expect(as(layla).quizzes.start({ assignmentId: id })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });

    const queue = await as(DEMO.teacher).assignments.queue({ assignmentId: id });
    expect(queue.entries.find((e) => e.student.id === layla)?.result).toMatchObject({
      score: 3,
      status: "graded",
    });

    await as(DEMO.teacher).assignments.setPosted({ assignmentId: id, posted: true });
    const posted = await as(layla).quizzes.take({ assignmentId: id });
    expect(posted.attempts.map((a) => a.score)).toEqual([3, 0]);
    expect(posted.attempts[0]?.right).toEqual([true, true]);
  });

  it("refuses answers that don't match the questions, and quizzes on other work", async () => {
    const { as } = school();
    const id = await quizIn(as);
    await expect(
      as(layla).quizzes.submit({ assignmentId: id, answers: right }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" }); // not started
    await as(layla).quizzes.start({ assignmentId: id });
    await expect(
      as(layla).quizzes.submit({ assignmentId: id, answers: right.slice(0, 1) }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const paper = data.lineItems.find((li) => li.sectionId === geometry.id)!;
    await expect(
      as(DEMO.teacher).quizzes.save({ assignmentId: paper.id, questions, attempts: 1 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("needs the access code to start, and hides the questions until then", async () => {
    const { as } = school();
    const id = await quizIn(as, 1, { accessCode: "Falcon" });
    const view = await as(layla).quizzes.take({ assignmentId: id });
    expect(view.needsCode).toBe(true);
    expect(JSON.stringify(view)).not.toContain("Angles");
    await expect(as(layla).quizzes.start({ assignmentId: id })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      as(layla).quizzes.start({ assignmentId: id, accessCode: "eagle" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const started = await as(layla).quizzes.start({ assignmentId: id, accessCode: " falcon " });
    expect(started.questions).toHaveLength(2);
  });

  it("keeps a started attempt and its clock when the student comes back", async () => {
    const { as } = school();
    const id = await quizIn(as, 1, { timeLimit: 10 });
    const started = await as(layla).quizzes.start({ assignmentId: id });
    expect(started.secondsLeft).toBeGreaterThan(590);
    expect(started.secondsLeft).toBeLessThanOrEqual(600);
    const back = await as(layla).quizzes.take({ assignmentId: id });
    expect(back.timeLimit).toBe(10);
    expect(back.open?.questions).toEqual(started.questions);
    expect(await as(layla).quizzes.start({ assignmentId: id })).toMatchObject({
      questions: started.questions,
    });
  });

  it("keeps a hand-in after the time limit and its extra time, and marks it late (issue 282)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { as } = school();
      const id = await quizIn(as, 2, { timeLimit: 10 });
      const quiz = (await as(DEMO.teacher).quizzes.get({ assignmentId: id }))!;
      await as(DEMO.teacher).quizzes.save({
        ...quiz,
        assignmentId: id,
        accommodations: [{ studentId: layla, extraMinutes: 5, extraAttempts: 0, dueAt: null }],
      });
      const handIn = async (minutes: number) => {
        await as(layla).quizzes.start({ assignmentId: id });
        vi.setSystemTime(Date.now() + minutes * 60_000);
        return as(layla).quizzes.submit({ assignmentId: id, answers: right });
      };
      expect(await handIn(14)).toMatchObject({ late: false }); // inside the extra time
      expect(await handIn(16)).toMatchObject({ late: true });
      const seen = await as(DEMO.teacher).quizzes.take({ assignmentId: id, studentId: layla });
      expect(seen.attempts.map((a) => a.late)).toEqual([false, true]);
      const book = await as(DEMO.teacher).gradebook.section({ sectionId: geometry.id });
      const result = book.results.find((r) => r.lineItemId === id && r.studentId === layla)!;
      expect(result.status).toBe("late");
      // Before the due date, so the per-day late penalty takes nothing.
      const item = book.lineItems.find((li) => li.id === id)!;
      const rules = { latePercentPerDay: 10, missingPercent: 0 };
      expect(countedScore(result, item, rules, book.dueDates)).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows when the student left the tab to the class's staff only", async () => {
    const { as } = school();
    const id = await quizIn(as);
    const log = [{ kind: "leftTab" as const, at: "2026-12-10T09:05:00.000Z" }];
    await as(layla).quizzes.start({ assignmentId: id });
    const sent = await as(layla).quizzes.submit({
      assignmentId: id,
      answers: right,
      log: log.map((e) => ({ ...e, id: "e1" })),
      logDropped: 4,
    });
    expect(sent).toMatchObject({ log: null, logDropped: 0 });
    expect((await as(layla).quizzes.take({ assignmentId: id })).attempts[0]?.log).toBeNull();
    const seen = await as(DEMO.teacher).quizzes.take({ assignmentId: id, studentId: layla });
    expect(seen.attempts[0]).toMatchObject({ log, logDropped: 4, score: 3 });
    expect(seen.open).toBeNull();
  });

  it("keeps the leave-tab log sent during an attempt through a reload, once per entry (issue 308)", async () => {
    const { as } = school();
    const id = await quizIn(as);
    const at = (minute: number) => `2026-12-10T09:0${minute}:00.000Z`;
    const first = { id: "a", kind: "leftTab" as const, at: at(1) };
    const second = { id: "b", kind: "leftFullScreen" as const, at: at(2) };
    const started = await as(layla).quizzes.start({ assignmentId: id });
    await as(layla).quizzes.log({ assignmentId: id, events: [first] });
    // A reload carries on the same attempt; the retry resends `first`, which counts once.
    const again = await as(layla).quizzes.start({ assignmentId: id });
    expect(again.startedAt).toBe(started.startedAt);
    await as(layla).quizzes.log({ assignmentId: id, events: [first, second] });
    const third = { id: "c", kind: "leftTab" as const, at: at(3) };
    await as(layla).quizzes.submit({ assignmentId: id, answers: right, log: [second, third] });
    const seen = await as(DEMO.teacher).quizzes.take({ assignmentId: id, studentId: layla });
    expect(seen.attempts[0]?.log).toEqual([
      { kind: "leftTab", at: at(1) },
      { kind: "leftFullScreen", at: at(2) },
      { kind: "leftTab", at: at(3) },
    ]);
  });

  it("refuses leave-tab entries for a handed-in attempt or anyone but the student taking it (issue 308)", async () => {
    const { as } = school();
    const id = await quizIn(as);
    const events = [{ id: "a", kind: "leftTab" as const, at: "2026-12-10T09:01:00.000Z" }];
    await expect(as(layla).quizzes.log({ assignmentId: id, events })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await as(layla).quizzes.start({ assignmentId: id });
    // A classmate's entries go to their own attempt, which they haven't started.
    const roster = await as(DEMO.teacher).core.roster({ sectionId: geometry.id });
    const classmate = roster.find((s) => s.id !== layla)!.id;
    await expect(as(classmate).quizzes.log({ assignmentId: id, events })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    for (const outsider of [DEMO.teacher, DEMO.student612])
      await expect(as(outsider).quizzes.log({ assignmentId: id, events })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    await as(layla).quizzes.submit({ assignmentId: id, answers: right });
    await expect(as(layla).quizzes.log({ assignmentId: id, events })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    const seen = await as(DEMO.teacher).quizzes.take({ assignmentId: id, studentId: layla });
    expect(seen.attempts[0]?.log).toEqual([]);
  });

  it("gives one student extra time, attempts and a later due date, and tells no one else (issue 201)", async () => {
    const { as } = school();
    const roster = await as(DEMO.teacher).core.roster({ sectionId: geometry.id });
    const classmate = roster.find((s) => s.id !== layla)!.id;
    const assignment = await as(DEMO.teacher).assignments.save({
      sectionId: geometry.id,
      categoryId: category.id,
      title: "Overdue quiz",
      kind: "quiz",
      description: "",
      dueAt: "2020-01-01T23:59",
      // Its period is closed, so the points already match the questions' total.
      pointsPossible: 3,
      submission: "quiz",
      attachments: [],
    });
    const id = assignment.lineItem.id;
    const accommodations = [
      { studentId: layla, extraMinutes: 5, extraAttempts: 1, dueAt: "2099-01-01T23:59" },
    ];
    await as(DEMO.teacher).quizzes.save({
      assignmentId: id,
      questions,
      attempts: 1,
      timeLimit: 10,
      accommodations,
    });
    expect(await as(DEMO.teacher).quizzes.get({ assignmentId: id })).toMatchObject({
      accommodations,
    });

    const own = await as(layla).quizzes.take({ assignmentId: id });
    expect(own).toMatchObject({ attemptsAllowed: 2, timeLimit: 15, dueAt: "2099-01-01T23:59" });
    expect((await as(layla).quizzes.start({ assignmentId: id })).secondsLeft).toBeGreaterThan(890);
    await as(layla).quizzes.submit({ assignmentId: id, answers: right });
    await attempt(as, id, wrong); // the extra attempt
    const queue = await as(DEMO.teacher).assignments.queue({ assignmentId: id });
    expect(queue.entries.find((e) => e.student.id === layla)?.result?.status).toBe("graded");

    const other = await as(classmate).quizzes.take({ assignmentId: id });
    expect(other).toMatchObject({ attemptsAllowed: 1, timeLimit: 10, dueAt: null });
    expect(JSON.stringify(other)).not.toContain(layla);
  });

  it("moves an accommodation's due date onto the student's to-do, calendar and late penalty (issues 201, 265)", async () => {
    const { as } = school();
    const assignment = await as(DEMO.teacher).assignments.save({
      sectionId: geometry.id,
      categoryId: category.id,
      title: "Extended quiz",
      kind: "quiz",
      description: "",
      dueAt: `${data.today}T00:01`, // already past for the class
      pointsPossible: 10,
      submission: "quiz",
      attachments: [],
    });
    const id = assignment.lineItem.id;
    const dueAt = "2026-12-20T23:59";
    await as(DEMO.teacher).quizzes.save({
      assignmentId: id,
      questions,
      attempts: 1,
      accommodations: [{ studentId: layla, extraMinutes: 0, extraAttempts: 0, dueAt }],
    });

    const todo = await as(layla).assignments.todo({ studentId: layla });
    expect(todo.find((t) => t.lineItem.id === id)?.lineItem.dueAt).toBe(dueAt);

    await as(DEMO.teacher).gradebook.setGradingRules({
      sectionId: geometry.id,
      latePercentPerDay: 50,
      missingPercent: 0,
      dropLowest: {},
    });
    await attempt(as, id, right);
    const book = await as(DEMO.teacher).gradebook.section({ sectionId: geometry.id });
    const handedIn = book.results.find((r) => r.lineItemId === id && r.studentId === layla)!;
    const item = book.lineItems.find((li) => li.id === id)!;
    // On time from the student's own date: full marks, no late penalty.
    expect(countedScore(handedIn, item, book.rules, book.dueDates)).toBe(3);
  });

  it("moves an accommodation's due date on that student's calendar (issue 201)", async () => {
    const { as } = school();
    const seeded = data.quizzes[0]!;
    const work = data.lineItems.find((li) => li.id === seeded.assignmentId)!;
    const teacher = data.sections.find((x) => x.id === work.sectionId)!.teacherIds[0]!;
    const [student] = await as(teacher).core.roster({ sectionId: work.sectionId });
    await as(teacher).quizzes.save({
      ...seeded,
      accommodations: [
        { studentId: student!.id, extraMinutes: 0, extraAttempts: 0, dueAt: "2026-12-28T23:59" },
      ],
    });
    const range = { from: "2026-11-01", to: "2027-01-31" };
    const dayOf = async (viewerId: string) =>
      (await as(viewerId).calendar.events(range))
        .find((e) => e.id === `due-${work.id}`)
        ?.startsAt.slice(0, 10);
    expect(await dayOf(student!.id)).toBe("2026-12-28");
    expect(await dayOf(teacher)).toBe(work.dueAt.slice(0, 10));
  });

  it("keeps accommodations to students in the class, one entry each", async () => {
    const { as } = school();
    const id = await quizIn(as);
    const base = { assignmentId: id, questions, attempts: 1 };
    const one = { extraMinutes: 5, extraAttempts: 0, dueAt: null };
    await expect(
      as(DEMO.teacher).quizzes.save({
        ...base,
        accommodations: [{ studentId: DEMO.student612, ...one }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      as(DEMO.teacher).quizzes.save({
        ...base,
        accommodations: [
          { studentId: layla, ...one },
          { studentId: layla, ...one },
        ],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("essay questions (issue 199)", () => {
  it("holds the score until the teacher marks the essay, then counts it", async () => {
    const { as } = school();
    const id = await quizIn(as);
    const withEssay = [
      ...questions,
      { kind: "essay" as const, id: "explain", prompt: "Explain SSA.", points: 4 },
    ];
    await as(DEMO.teacher).quizzes.save({ assignmentId: id, questions: withEssay, attempts: 2 });
    await as(DEMO.teacher).assignments.setPosted({ assignmentId: id, posted: true });
    await as(layla).quizzes.start({ assignmentId: id });
    const essay = {
      kind: "essay" as const,
      text: "Two sides and an angle can make two triangles.",
    };
    const handedIn = await as(layla).quizzes.submit({
      assignmentId: id,
      answers: [...right, essay],
    });
    expect(handedIn).toMatchObject({
      score: null,
      right: [true, true, null],
      points: [2, 1, null],
    });

    const queued = async () =>
      (await as(DEMO.teacher).assignments.queue({ assignmentId: id })).entries.find(
        (e) => e.student.id === layla,
      )?.result;
    expect(await queued()).toMatchObject({ score: null, status: "submitted" });

    const mark = (points: number, questionId = "explain") =>
      as(DEMO.teacher).quizzes.mark({
        assignmentId: id,
        studentId: layla,
        attempt: 0,
        points: [{ questionId, points }],
      });
    await expect(mark(5)).rejects.toMatchObject({ code: "BAD_REQUEST" }); // over its points
    await expect(mark(1, "angles")).rejects.toMatchObject({ code: "BAD_REQUEST" }); // not an essay
    await expect(
      as(layla).quizzes.mark({ assignmentId: id, studentId: layla, attempt: 0, points: [] }),
    ).rejects.toBeDefined();

    expect(await mark(3)).toMatchObject({ score: 6, points: [2, 1, 3] });
    expect(await queued()).toMatchObject({ score: 6, status: "graded" });
    expect((await as(layla).quizzes.take({ assignmentId: id })).attempts[0]?.score).toBe(6);
  });

  it("marks the essay by its ID after the teacher reorders and deletes questions mid-attempt (issue 307)", async () => {
    const { as } = school();
    const id = await quizIn(as);
    const essayQ = { kind: "essay" as const, id: "explain", prompt: "Explain SSA.", points: 4 };
    await as(DEMO.teacher).quizzes.save({
      assignmentId: id,
      questions: [...questions, essayQ],
      attempts: 2,
    });
    await as(layla).quizzes.start({ assignmentId: id });
    // The teacher moves the essay first and deletes the true/false question while Layla works.
    await as(DEMO.teacher).quizzes.save({
      assignmentId: id,
      questions: [essayQ, questions[0]!],
      attempts: 2,
    });
    await as(layla).quizzes.submit({
      assignmentId: id,
      answers: [...right, { kind: "essay", text: "Two triangles can fit." }],
    });
    const marked = await as(DEMO.teacher).quizzes.mark({
      assignmentId: id,
      studentId: layla,
      attempt: 0,
      points: [{ questionId: "explain", points: 3 }],
    });
    expect(marked).toMatchObject({
      questionIds: ["angles", "ssa", "explain"],
      score: 6,
      points: [2, 1, 3],
    });

    const stats = await as(DEMO.teacher).quizzes.stats({ assignmentId: id });
    // In the quiz's new order; the deleted question drops out instead of shifting the rest.
    expect(stats.questions).toEqual([
      { kind: "essay", marked: 1, unmarked: 0 },
      { kind: "auto", answered: 1, right: 1, wrong: null },
    ]);
  });
});

describe("a score the teacher typed (issue 307)", () => {
  it("stays when the student hands in again or an essay is marked, and is shown to staff", async () => {
    const { as } = school();
    const id = await quizIn(as);
    const essayQ = { kind: "essay" as const, id: "explain", prompt: "Explain SSA.", points: 4 };
    await as(DEMO.teacher).quizzes.save({
      assignmentId: id,
      questions: [...questions, essayQ],
      attempts: 2,
    });
    const essay = { kind: "essay" as const, text: "Because." };
    await attempt(as, id, [...right, essay]);
    const mark = (attemptN: number) =>
      as(DEMO.teacher).quizzes.mark({
        assignmentId: id,
        studentId: layla,
        attempt: attemptN,
        points: [{ questionId: "explain", points: 4 }],
      });
    await mark(0);
    const result = async () =>
      (await as(DEMO.teacher).gradebook.section({ sectionId: geometry.id })).results.find(
        (r) => r.lineItemId === id && r.studentId === layla,
      );
    expect(await result()).toMatchObject({ score: 7 });
    const view = () => as(DEMO.teacher).quizzes.take({ assignmentId: id, studentId: layla });
    expect((await view()).typedScore).toBeNull();

    await as(DEMO.teacher).gradebook.setResult({ lineItemId: id, studentId: layla, score: 5 });
    await attempt(as, id, [...wrong, essay]);
    expect(await result()).toMatchObject({ score: 5 });
    await mark(1);
    expect(await result()).toMatchObject({ score: 5 });
    expect((await view()).typedScore).toBe(5);
    expect((await as(layla).quizzes.take({ assignmentId: id })).typedScore).toBeNull();

    // Clearing the typed score hands the result back to the quiz.
    await as(DEMO.teacher).gradebook.setResult({ lineItemId: id, studentId: layla, score: null });
    await mark(1);
    expect(await result()).toMatchObject({ score: 7 });
  });
});

describe("quiz statistics (issue 200)", () => {
  it("counts each student's latest attempt, for the class's staff only", async () => {
    const { as } = school();
    const id = await quizIn(as);
    expect(await as(DEMO.teacher).quizzes.stats({ assignmentId: id })).toMatchObject({
      students: 0,
    });
    await attempt(as, id, wrong);
    await attempt(as, id, right);
    expect(await as(DEMO.teacher).quizzes.stats({ assignmentId: id })).toEqual({
      students: 1,
      questions: [
        { kind: "auto", answered: 1, right: 1, wrong: null },
        { kind: "auto", answered: 1, right: 1, wrong: null },
      ],
    });
    await expect(as(layla).quizzes.stats({ assignmentId: id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
