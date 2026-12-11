// Class units (issue 193): who sees which units, and how a teacher changes them (docs/privacy.md).
import { describe, expect, it } from "vitest";
import { ShownUnit, Unit } from "@school-os/contract";
import { DEMO, createFakeClient, generateDataset } from "./index.ts";

const as = (viewerId: string) => createFakeClient({ getViewerId: () => viewerId });
const data = generateDataset();
const geometry = data.sections.find((s) => s.courseName === "Geometry")!;
const algebra = data.sections.find((s) => s.courseName === "Algebra I")!;
const page = { kind: "page" as const, title: "Notes", body: { type: "doc" as const } };

describe("units", () => {
  it("shows the teacher every unit, hidden ones too, with linked work titled", async () => {
    const units = await as(DEMO.teacher).units.list({ sectionId: geometry.id });
    for (const u of units) ShownUnit.parse(u);
    expect(units.map((u) => u.hidden)).toEqual([false, true]);
    const work = units[0]!.items.find((i) => i.kind === "assignment");
    expect(work).toMatchObject({ title: expect.any(String), dueAt: expect.any(String) });
  });

  it("shows students in the class and their parents only the visible units", async () => {
    const student = data.people.find((p) => p.id === "student-demo-10")!;
    expect(geometry.studentIds).toContain(student.id);
    for (const viewer of [student.id, DEMO.parent]) {
      const units = await as(viewer).units.list({ sectionId: geometry.id });
      expect(units.map((u) => u.title)).toEqual(["Unit 4: Triangles and congruence"]);
    }
  });

  it("keeps a class's units from people outside it", async () => {
    await expect(as(DEMO.student612).units.list({ sectionId: geometry.id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("lets the teacher add, edit, move and delete a unit, and nobody else", async () => {
    const teacher = as(DEMO.teacher);
    const draft = { sectionId: geometry.id, title: "Review", hidden: false, items: [page] };
    await expect(as("student-demo-10").units.save(draft)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const added = Unit.parse(await teacher.units.save(draft));
    const titles = async () =>
      (await teacher.units.list({ sectionId: geometry.id })).map((u) => u.title);
    expect((await titles()).at(-1)).toBe("Review");

    await teacher.units.move({ id: added.id, direction: "up" });
    expect((await titles()).at(-2)).toBe("Review");

    await teacher.units.save({ ...draft, id: added.id, title: "Final review" });
    expect(await titles()).toContain("Final review");

    await teacher.units.delete({ id: added.id });
    expect(await titles()).not.toContain("Final review");
  });

  it("refuses a link to another class's work, and moving a unit to another class", async () => {
    const teacher = as(DEMO.teacher);
    const otherWork = data.lineItems.find((li) => li.sectionId === algebra.id)!;
    await expect(
      teacher.units.save({
        sectionId: geometry.id,
        title: "Mixed",
        hidden: false,
        items: [{ kind: "assignment", assignmentId: otherWork.id }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const [unit] = await teacher.units.list({ sectionId: geometry.id });
    await expect(
      teacher.units.save({ ...unit!, sectionId: algebra.id, items: [page] }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

// The class syllabus (issue 202): the teacher writes it; the class's students and parents read it.
describe("syllabus", () => {
  it("shows the syllabus to the class's teacher, students and parents, and nobody else", async () => {
    for (const viewer of [DEMO.teacher, "student-demo-10", DEMO.parent]) {
      const { body } = await as(viewer).units.syllabus({ sectionId: geometry.id });
      expect(body?.type).toBe("doc");
    }
    await expect(
      as(DEMO.student612).units.syllabus({ sectionId: geometry.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("lets only the class's teacher change it", async () => {
    const body = { type: "doc" as const, content: [{ type: "paragraph" }] };
    await expect(
      as("student-demo-10").units.saveSyllabus({ sectionId: geometry.id, body }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // One school whose viewer changes, so the parent reads what the teacher saved.
    let viewer: string = DEMO.teacher;
    const school = createFakeClient({ getViewerId: () => viewer });
    await school.units.saveSyllabus({ sectionId: geometry.id, body });
    viewer = DEMO.parent;
    expect(await school.units.syllabus({ sectionId: geometry.id })).toEqual({ body });
  });
});

// Practice quizzes (issue 207): marked at once, stored nowhere, so they never count.
describe("practice quizzes", () => {
  const student = "student-demo-10";
  const practiceOf = async (viewer: string) => {
    const [unit] = await as(viewer).units.list({ sectionId: geometry.id });
    const practice = unit!.items.find((i) => i.kind === "practice");
    if (practice?.kind !== "practice") throw new Error("no practice quiz");
    const questionIds = practice.shown.map((q) => q.id);
    return { unit: unit!, item: practice.id, questionIds, practice };
  };

  it("hides the answers from students and parents, and shows them to the teacher", async () => {
    for (const viewer of [student, DEMO.parent]) {
      const { practice } = await practiceOf(viewer);
      expect(practice.questions).toBeNull();
      expect(JSON.stringify(practice.shown)).not.toContain("correct");
    }
    expect((await practiceOf(DEMO.teacher)).practice.questions).toHaveLength(3);
  });

  it("marks answers in the shown order, without touching the to-do list or grades", async () => {
    const client = as(student);
    const { unit, item, questionIds, practice } = await practiceOf(student);
    const before = await client.assignments.todo({ studentId: student });
    const matching = practice.shown[2];
    if (matching?.kind !== "matching") throw new Error("expected matching");
    // The rights are sorted by text, so pick each left's partner by its text.
    const partners = [
      "Three sides",
      "Two angles and the side between them",
      "Two angles and a side not between them",
    ];
    const result = await client.units.practice({
      id: unit.id,
      item,
      questionIds,
      answers: [
        { kind: "choice", picked: [1] },
        { kind: "trueFalse", value: true },
        { kind: "matching", picked: partners.map((p) => matching.rights.indexOf(p)) },
      ],
    });
    expect(result).toEqual({ right: [true, false, true], score: 2, total: 3 });
    expect(await client.assignments.todo({ studentId: student })).toEqual(before);
  });

  it("refuses answers that don't fit, and people outside the class", async () => {
    const { unit, item, questionIds } = await practiceOf(student);
    await expect(
      as(student).units.practice({ id: unit.id, item, questionIds, answers: [] }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      as(student).units.practice({ id: unit.id, item: "nope", questionIds, answers: [] }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      as(DEMO.student612).units.practice({ id: unit.id, item, questionIds, answers: [] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("finds the practice quiz by ID after items move, and refuses answers to questions since reordered (issue 307)", async () => {
    // One fake school for the teacher and the student, so the edit reaches the student.
    let viewer: string = DEMO.teacher;
    const client = createFakeClient({ getViewerId: () => viewer });
    const [unit] = await client.units.list({ sectionId: geometry.id });
    const saved = unit!.items.find((i) => i.kind === "practice");
    if (saved?.kind !== "practice") throw new Error("no practice quiz");
    const item = saved.id;
    const questionIds = saved.shown.map((q) => q.id);
    const answers = [
      { kind: "choice" as const, picked: [1] },
      { kind: "trueFalse" as const, value: false },
    ];
    const [a, b] = saved.questions!;
    // The teacher moves the practice quiz to the top and drops its matching question.
    await client.units.save({
      id: unit!.id,
      sectionId: unit!.sectionId,
      title: unit!.title,
      hidden: unit!.hidden,
      items: [{ kind: "practice", id: item, title: saved.title, questions: [a!, b!] }],
    });
    viewer = student;
    // Answers fit for the new questions, but were given to the old list: refused, not misplaced.
    await expect(
      client.units.practice({ id: unit!.id, item, questionIds, answers }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(
      await client.units.practice({
        id: unit!.id,
        item,
        questionIds: [a!.id, b!.id],
        answers,
      }),
    ).toEqual({ right: [true, true], score: 2, total: 2 });
  });

  it("refuses an essay in a practice quiz", async () => {
    const essay = { kind: "essay" as const, id: "e", prompt: "Explain why.", points: 2 };
    await expect(
      as(DEMO.teacher).units.save({
        sectionId: geometry.id,
        title: "Review",
        hidden: false,
        items: [{ kind: "practice", id: "p", title: "Try it", questions: [essay] }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
