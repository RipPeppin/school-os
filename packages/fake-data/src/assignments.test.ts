import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";
import type { SectionId } from "@school-os/contract";

import { createRouterClient } from "@orpc/server";
import { createFakeClient, createFakeRouter, DEMO, generateDataset } from "./index.ts";

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
  );

/** One fake school shared by everyone in a test, as on a real server. */
function school() {
  let viewerId: string = DEMO.teacher;
  const client = createFakeClient({ getViewerId: () => viewerId });
  return {
    as: (id: string) => {
      viewerId = id;
      return client;
    },
  };
}

async function setUp() {
  const s = school();
  const student = DEMO.student612;
  const teacher = s.as(DEMO.teacher);
  const section = (await teacher.core.sections({})).find((x) => x.studentIds.includes(student));
  if (!section) throw new Error("The demo teacher teaches the demo student.");
  const { categories } = await teacher.assignments.list({ sectionId: section.id });
  const created = await teacher.assignments.save({
    sectionId: section.id,
    categoryId: categories[0]!.id,
    title: "Fractions practice",
    kind: "homework",
    description: "Do page 12.",
    dueAt: "2099-01-10T23:59:00",
    pointsPossible: 20,
    submission: "online",
    attachments: [{ kind: "link", url: "https://example.com/sheet" }],
  });
  return { s, student, section, created, teacher };
}

describe("assignments", () => {
  it("creates the gradebook line item with the assignment", async () => {
    const { created, section, teacher } = await setUp();
    expect(created.lineItem).toMatchObject({
      sectionId: section.id,
      title: "Fractions practice",
      pointsPossible: 20,
      source: "assignments",
    });
    const book = await teacher.gradebook.section({ sectionId: section.id });
    expect(book.lineItems.map((li) => li.id)).toContain(created.lineItem.id);
    const listed = await teacher.assignments.list({ sectionId: section.id });
    expect(listed.assignments[0]!.assignment.lineItem.id).toBe(created.lineItem.id);
  });

  it("edits the assignment and its line item together", async () => {
    const { created, section, teacher } = await setUp();
    const { lineItem, ...rest } = created;
    const edited = await teacher.assignments.save({
      id: lineItem.id,
      sectionId: section.id,
      categoryId: lineItem.categoryId,
      title: "Fractions, part 2",
      kind: "homework",
      description: "Page 13 too.",
      dueAt: lineItem.dueAt,
      pointsPossible: 25,
      submission: rest.submission,
      attachments: [],
    });
    expect(edited.lineItem).toMatchObject({ id: lineItem.id, title: "Fractions, part 2" });
    const book = await teacher.gradebook.section({ sectionId: section.id });
    expect(book.lineItems.find((li) => li.id === lineItem.id)?.pointsPossible).toBe(25);
  });

  it("lets a student hand in work and see the score only once it is posted", async () => {
    const { s, student, created } = await setUp();
    const assignmentId = created.lineItem.id;
    const handIn = await s.as(student).assignments.submit({
      assignmentId,
      text: "My answers",
      attachments: [{ kind: "link", url: "https://example.com/my-work" }],
    });
    expect(handIn.result.status).toBe("submitted");

    const queue = await s.as(DEMO.teacher).assignments.queue({ assignmentId });
    const entry = queue.entries.find((e) => e.student.id === student)!;
    expect(entry.submission?.text).toBe("My answers");
    await s.as(DEMO.teacher).assignments.grade({
      assignmentId,
      studentId: student,
      score: 18,
      comment: "Good work",
    });

    const held = await s.as(student).assignments.get({ assignmentId });
    expect(held.result).toMatchObject({ score: null, status: "submitted" });
    expect(held.result?.comment).toBeUndefined();

    await s.as(DEMO.teacher).assignments.setPosted({ assignmentId, posted: true });
    const posted = await s.as(student).assignments.get({ assignmentId });
    expect(posted.result).toMatchObject({ score: 18, status: "graded", comment: "Good work" });
    expect(posted.submission?.text).toBe("My answers");
  });

  it("marks a student excused, missing or late from the queue", async () => {
    const { s, student, created } = await setUp();
    const result = await s.as(DEMO.teacher).assignments.grade({
      assignmentId: created.lineItem.id,
      studentId: student,
      score: null,
      status: "excused",
    });
    expect(result.status).toBe("excused");
  });

  it("refuses work handed in on paper, other people's grading, and strangers", async () => {
    const { s, student, created, section } = await setUp();
    const assignmentId = created.lineItem.id;
    expect(
      await code(
        s.as(DEMO.student612).assignments.grade({ assignmentId, studentId: student, score: 1 }),
      ),
    ).toBe("FORBIDDEN");
    expect(await code(s.as(DEMO.student612).assignments.queue({ assignmentId }))).toBe("FORBIDDEN");
    expect(
      await code(
        s.as(DEMO.office).assignments.grade({ assignmentId, studentId: student, score: 1 }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await code(s.as(DEMO.billing).assignments.get({ assignmentId, studentId: student })),
    ).toBe("FORBIDDEN");
    const { lineItem } = created;
    await s.as(DEMO.teacher).assignments.save({
      id: lineItem.id,
      sectionId: section.id,
      categoryId: lineItem.categoryId,
      title: lineItem.title,
      kind: lineItem.kind,
      description: "",
      dueAt: lineItem.dueAt,
      pointsPossible: lineItem.pointsPossible,
      submission: "paper",
      attachments: [],
    });
    expect(
      await code(s.as(student).assignments.submit({ assignmentId, text: "x", attachments: [] })),
    ).toBe("BAD_REQUEST");
  });
});

describe("a student's own due date (issue 197)", () => {
  it("moves the work on that student's to-do list and assignment page, not the class's", async () => {
    const { student, section, created, teacher, s } = await setUp();
    const assignmentId = created.lineItem.id;
    const other = section.studentIds.find((id) => id !== student)!;
    // Due yesterday for the class, in three days for this student.
    await teacher.assignments.save({
      id: assignmentId,
      sectionId: section.id,
      categoryId: created.lineItem.categoryId,
      title: created.lineItem.title,
      kind: "homework",
      description: "",
      dueAt: "2026-12-08T23:59:00",
      pointsPossible: 20,
      submission: "online",
      attachments: [],
    });
    const set = await teacher.assignments.setDueDate({
      assignmentId,
      studentId: student,
      dueAt: "2026-12-12T23:59:00",
    });
    expect(set.dueAt).toBe("2026-12-12T23:59:00");

    const todo = await s.as(student).assignments.todo({ studentId: student });
    const mine = todo.find((t) => t.lineItem.id === assignmentId);
    expect(mine).toMatchObject({ state: "upcoming", lineItem: { dueAt: "2026-12-12T23:59:00" } });
    const page = await s.as(student).assignments.get({ assignmentId });
    expect(page.assignment.lineItem.dueAt).toBe("2026-12-12T23:59:00");

    const theirs = await s.as(DEMO.teacher).assignments.get({ assignmentId, studentId: other });
    expect(theirs.assignment.lineItem.dueAt).toBe("2026-12-08T23:59:00");
    const { entries } = await s.as(DEMO.teacher).assignments.queue({ assignmentId });
    expect(entries.find((e) => e.student.id === student)?.dueAt).toBe("2026-12-12T23:59:00");
    expect(entries.find((e) => e.student.id === other)?.dueAt).toBe("2026-12-08T23:59:00");
  });

  it("marks work late from the student's own date, and back to the class's once cleared", async () => {
    const { student, section, created, teacher, s } = await setUp();
    const assignmentId = created.lineItem.id;
    await teacher.assignments.save({
      id: assignmentId,
      sectionId: section.id,
      categoryId: created.lineItem.categoryId,
      title: created.lineItem.title,
      kind: "homework",
      description: "",
      dueAt: "2020-01-01T23:59:00",
      pointsPossible: 20,
      submission: "online",
      attachments: [],
    });
    await teacher.assignments.setDueDate({
      assignmentId,
      studentId: student,
      dueAt: "2099-01-01T23:59:00",
    });
    const onTime = await s
      .as(student)
      .assignments.submit({ assignmentId, text: "a", attachments: [] });
    expect(onTime.result.status).toBe("submitted");

    const cleared = await s
      .as(DEMO.teacher)
      .assignments.setDueDate({ assignmentId, studentId: student, dueAt: null });
    expect(cleared.dueAt).toBe("2020-01-01T23:59:00");
    const late = await s
      .as(student)
      .assignments.submit({ assignmentId, text: "b", attachments: [] });
    expect(late.result.status).toBe("late");
  });

  it("moves the due date on that student's calendar only", async () => {
    const { student, section, s } = await setUp();
    const book = await s.as(DEMO.teacher).gradebook.section({ sectionId: section.id });
    const work = book.lineItems.find((li) => li.kind !== "test" && li.dueAt >= "2026-12-09")!;
    await s.as(DEMO.teacher).assignments.setDueDate({
      assignmentId: work.id,
      studentId: student,
      dueAt: "2026-12-30T23:59:00",
    });
    const range = { from: "2026-11-01", to: "2027-01-31" };
    const dayOf = async (viewerId: string) =>
      (await s.as(viewerId).calendar.events(range))
        .find((e) => e.id === `due-${work.id}`)
        ?.startsAt.slice(0, 10);
    expect(await dayOf(student)).toBe("2026-12-30");
    expect(await dayOf(DEMO.teacher)).toBe(work.dueAt.slice(0, 10));
  });

  it("lets only the class's teachers set it, for students in the class", async () => {
    const { student, created, s } = await setUp();
    const assignmentId = created.lineItem.id;
    const dueAt = "2099-02-01T23:59:00";
    expect(
      await code(s.as(student).assignments.setDueDate({ assignmentId, studentId: student, dueAt })),
    ).toBe("FORBIDDEN");
    expect(
      await code(
        s.as(DEMO.office).assignments.setDueDate({ assignmentId, studentId: student, dueAt }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await code(
        s
          .as(DEMO.teacher)
          .assignments.setDueDate({ assignmentId, studentId: DEMO.studentK5, dueAt }),
      ),
    ).toBe("NOT_FOUND");
  });
});

describe("seeded work", () => {
  it("has what each student turned in, so the grading queue shows it", async () => {
    const teacher = createFakeClient({ getViewerId: () => DEMO.teacher });
    const [section] = await teacher.core.sections({});
    if (!section) throw new Error("The demo teacher has classes.");
    const { assignments } = await teacher.assignments.list({ sectionId: section.id });
    for (const { assignment, turnedIn } of assignments) {
      const { entries } = await teacher.assignments.queue({ assignmentId: assignment.lineItem.id });
      const handedIn = entries.filter((e) => e.result?.submittedAt);
      expect(handedIn.every((e) => e.submission?.submittedAt === e.result?.submittedAt)).toBe(true);
      expect(turnedIn).toBeLessThanOrEqual(entries.length);
    }
  });
});

describe("scheduled work (issue 198)", () => {
  const draft = (sectionId: SectionId, categoryId: string, assignedAt: string | null) => ({
    sectionId,
    categoryId,
    title: "Next week's reading",
    kind: "homework" as const,
    description: "",
    dueAt: "2026-12-11T23:59:00",
    pointsPossible: 10,
    submission: "online" as const,
    attachments: [],
    assignedAt,
  });

  it("hides work from students and parents until its date, and shows it to its teachers", async () => {
    const { student, section, created, s, teacher } = await setUp();
    const saved = await teacher.assignments.save({
      ...draft(section.id, created.lineItem.categoryId, "2026-12-10T00:00:00"),
      id: created.lineItem.id,
    });
    const id = saved.lineItem.id;
    expect(saved.lineItem.assignedAt).toBe("2026-12-10T00:00:00");
    const listed = await teacher.assignments.list({ sectionId: section.id });
    expect(listed.assignments.map((a) => a.assignment.lineItem.id)).toContain(id);

    for (const viewerId of [student, DEMO.parent]) {
      const as = s.as(viewerId);
      const todo = await as.assignments.todo({ studentId: student });
      expect(todo.map((t) => t.lineItem.id)).not.toContain(id);
      expect(await code(as.assignments.get({ assignmentId: id, studentId: student }))).toBe(
        "NOT_FOUND",
      );
    }
    expect(
      await code(
        s.as(student).assignments.submit({ assignmentId: id, text: "x", attachments: [] }),
      ),
    ).toBe("NOT_FOUND");
    const grades = await s.as(student).gradebook.studentGrades({ studentId: student });
    expect(grades.flatMap((g) => g.recent.map((r) => r.lineItem.id))).not.toContain(id);

    // Back to now: students see it at once.
    await s.as(DEMO.teacher).assignments.save({
      ...draft(section.id, created.lineItem.categoryId, null),
      id,
    });
    const todo = await s.as(student).assignments.todo({ studentId: student });
    expect(todo.map((t) => t.lineItem.id)).toContain(id);
  });

  it("keeps it off students' and parents' calendars until its date", async () => {
    const { student, section, s, teacher } = await setUp();
    const book = await teacher.gradebook.section({ sectionId: section.id });
    const work = book.lineItems.find((li) => li.kind !== "test" && li.dueAt >= "2026-12-11")!;
    await teacher.assignments.save({
      ...draft(section.id, work.categoryId, "2026-12-10T00:00:00"),
      id: work.id,
      title: work.title,
      kind: work.kind,
      dueAt: work.dueAt,
    });
    const range = { from: "2026-11-01", to: "2027-01-31" };
    const shown = async (viewerId: string) =>
      (await s.as(viewerId).calendar.events(range)).some((e) => e.id === `due-${work.id}`);
    expect(await shown(student)).toBe(false);
    expect(await shown(DEMO.parent)).toBe(false);
    expect(await shown(DEMO.teacher)).toBe(true);
  });

  it("keeps a past date when an assignment students already see is edited", async () => {
    const { section, created, teacher } = await setUp();
    const before = created.lineItem.assignedAt;
    const saved = await teacher.assignments.save({
      ...draft(section.id, created.lineItem.categoryId, null),
      id: created.lineItem.id,
    });
    expect(saved.lineItem.assignedAt).toBe(before);
  });
});

describe("copying work to another class (issue 198)", () => {
  it("copies into another class the teacher teaches, without students' own due dates", async () => {
    const { student, section, created, teacher } = await setUp();
    await teacher.assignments.setDueDate({
      assignmentId: created.lineItem.id,
      studentId: student,
      dueAt: "2099-02-01T23:59:00",
    });
    const mine = await teacher.core.sections({});
    const other = mine.find((x) => x.id !== section.id && x.teacherIds.includes(DEMO.teacher))!;
    const copy = await teacher.assignments.copy({
      assignmentId: created.lineItem.id,
      sectionId: other.id,
    });
    expect(copy.lineItem).toMatchObject({
      sectionId: other.id,
      title: "Fractions practice",
      pointsPossible: 20,
      dueAt: "2099-01-10T23:59:00",
    });
    expect(copy.lineItem.id).not.toBe(created.lineItem.id);
    expect(copy).toMatchObject({ submission: "online", posted: false });
    expect(copy.attachments).toEqual(created.attachments);
    const { categories } = await teacher.assignments.list({ sectionId: other.id });
    expect(categories.map((c) => c.id)).toContain(copy.lineItem.categoryId);
    const { entries } = await teacher.assignments.queue({ assignmentId: copy.lineItem.id });
    expect(entries.every((e) => e.dueAt === "2099-01-10T23:59:00")).toBe(true);
  });

  it("refuses work from a class the teacher only reads, as office staff", async () => {
    const db = generateDataset();
    const teacher = db.people.find((p) => p.id === DEMO.teacher)!;
    // A teacher who also works in the office reads every class (isOffice).
    teacher.roles = [...teacher.roles, "admin"];
    teacher.permissions = [...teacher.permissions, "office"];
    const as = createRouterClient(createFakeRouter(db), { context: { viewerId: DEMO.teacher } });
    const notMine = db.sections.find((x) => !x.teacherIds.includes(DEMO.teacher))!;
    const mine = db.sections.find((x) => x.teacherIds.includes(DEMO.teacher))!;
    const theirs = db.lineItems.find((li) => li.sectionId === notMine.id)!;
    expect(await code(as.assignments.copy({ assignmentId: theirs.id, sectionId: mine.id }))).toBe(
      "FORBIDDEN",
    );
  });

  it("refuses a class the teacher doesn't teach", async () => {
    const { created, s } = await setUp();
    const all = await s.as(DEMO.principal).core.sections({});
    const notMine = all.find((x) => !x.teacherIds.includes(DEMO.teacher))!;
    expect(
      await code(
        s
          .as(DEMO.teacher)
          .assignments.copy({ assignmentId: created.lineItem.id, sectionId: notMine.id }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await code(
        s.as(DEMO.student612).assignments.copy({
          assignmentId: created.lineItem.id,
          sectionId: notMine.id,
        }),
      ),
    ).toBe("FORBIDDEN");
  });
});
