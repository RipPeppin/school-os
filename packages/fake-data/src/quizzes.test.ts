// Quizzes (issue 194): building, taking and marking, and who sees answers and scores.
import { describe, expect, it } from "vitest";
import { DEMO, createFakeClient, generateDataset } from "./index.ts";

const data = generateDataset();
const geometry = data.sections.find((s) => s.courseName === "Geometry")!;
const category = data.categories.find((c) => c.sectionId === geometry.id)!;
const layla = data.people.find((p) => p.id === "student-demo-10")!.id;

const questions = [
  {
    kind: "choice" as const,
    prompt: "Angles in a triangle?",
    points: 2,
    options: ["90", "180"],
    correct: [1],
  },
  { kind: "trueFalse" as const, prompt: "SSA proves congruence.", points: 1, correct: false },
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

async function quizIn(as: ReturnType<typeof school>["as"], attempts = 2) {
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
  await as(DEMO.teacher).quizzes.save({ assignmentId: id, questions, attempts });
  return id;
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
    expect(view.questions).toHaveLength(2);
    expect(JSON.stringify(view)).not.toContain("correct");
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
    const first = await as(layla).quizzes.submit({ assignmentId: id, answers: right });
    expect(first.score).toBeNull(); // new work starts held
    await as(layla).quizzes.submit({ assignmentId: id, answers: wrong });
    await expect(
      as(layla).quizzes.submit({ assignmentId: id, answers: right }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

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
      as(layla).quizzes.submit({ assignmentId: id, answers: right.slice(0, 1) }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const paper = data.lineItems.find((li) => li.sectionId === geometry.id)!;
    await expect(
      as(DEMO.teacher).quizzes.save({ assignmentId: paper.id, questions, attempts: 1 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
