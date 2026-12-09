// The new-model fake school (WIP port): its data and who may see what.
import { describe, expect, it } from "vitest";
import { Announcement, CalendarEvent, Section } from "@school-os/contract";
import { DEMO, createFakeClient, generateDataset } from "./index.ts";

const as = (viewerId: string) => createFakeClient({ getViewerId: () => viewerId });

describe("generateDataset", () => {
  it("is the same every run", () => {
    expect(JSON.stringify(generateDataset())).toBe(JSON.stringify(generateDataset()));
  });

  it("puts a school ID on every record", () => {
    const data = generateDataset();
    const records = [
      ...data.people,
      ...data.families,
      ...data.sections,
      ...data.lineItems,
      ...data.results,
      ...data.attendance,
      ...data.threads,
      ...data.announcements,
      ...data.events,
    ];
    expect(records.every((r) => r.schoolId === data.school.id)).toBe(true);
  });
});

describe("fake server permissions", () => {
  it("lets a parent see only their own children", async () => {
    const parent = as(DEMO.parent);
    const me = await parent.core.me();
    expect(me.students.map((s) => s.id).toSorted()).toEqual(
      [DEMO.student612, DEMO.studentHigh, DEMO.studentK5].toSorted(),
    );
    await expect(
      parent.gradebook.studentGrades({ studentId: "student-new" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(parent.assignments.todo({ studentId: "student-new" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("keeps grades and absences from the billing permission", async () => {
    const billing = as(DEMO.billing);
    await expect(
      billing.gradebook.studentGrades({ studentId: DEMO.student612 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(billing.attendance.absencesToday()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("lets a teacher read attendance only in their own classes", async () => {
    const teacher = as(DEMO.teacher);
    const mine = await teacher.core.sections({});
    expect(mine.length).toBeGreaterThan(0);
    for (const s of mine) expect(Section.parse(s).teacherIds).toContain(DEMO.teacher);
    const other = generateDataset().sections.find((s) => !s.teacherIds.includes(DEMO.teacher))!;
    await expect(teacher.attendance.sectionToday({ sectionId: other.id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("shows a person only their own conversations", async () => {
    for (const id of [DEMO.parent, DEMO.teacher, DEMO.office]) {
      const threads = await as(id).messaging.threads();
      for (const t of threads) expect(t.participantIds).toContain(id);
    }
  });
});

describe("fake school content", () => {
  it("shows a new student's grade as empty, not zero", async () => {
    const grades = await as(DEMO.principal).gradebook.studentGrades({ studentId: "student-new" });
    expect(grades.some((g) => g.percent === null)).toBe(true);
  });

  it("lists unexplained absences first for the office", async () => {
    const list = await as(DEMO.office).attendance.absencesToday();
    expect(list.length).toBeGreaterThan(2);
    expect(list[0]!.record.reason).toBeUndefined();
    expect(list.at(-1)!.record.reason).toBeDefined();
  });

  it("gives the demo 7th grader missing work and the teacher work to grade", async () => {
    const todo = await as(DEMO.parent).assignments.todo({ studentId: DEMO.student612 });
    expect(todo.some((t) => t.state === "overdue")).toBe(true);
    const toGrade = await as(DEMO.teacher).assignments.toGrade();
    expect(toGrade.length).toBeGreaterThan(0);
  });

  it("gives the demo teacher two classes with attendance already taken today", async () => {
    const teacher = as(DEMO.teacher);
    const sections = await teacher.core.sections({});
    const taken = await Promise.all(
      sections.map((s) => teacher.attendance.sectionToday({ sectionId: s.id })),
    );
    expect(taken.filter((a) => a.taken)).toHaveLength(2);
  });

  it("sends a child's family only school, grade and class notices that reach the child", async () => {
    const parent = as(DEMO.parent);
    const sections = new Set(
      (await parent.core.sections({ studentId: DEMO.studentK5 })).map((s) => s.id),
    );
    const items = await parent.announcements.list({ studentId: DEMO.studentK5 });
    expect(items.length).toBeGreaterThan(0);
    const reaches = (a: Announcement) =>
      a.audience.scope === "school" ||
      (a.audience.scope === "grade" && a.audience.gradeLevel === 0) ||
      (a.audience.scope === "section" && sections.has(a.audience.sectionId));
    expect(items.map((x) => Announcement.parse(x)).every(reaches)).toBe(true);
  });

  it("returns events in the range, soonest first, and keeps class tests off the office's list", async () => {
    const range = { from: "2026-12-09", to: "2026-12-30" };
    const office = (await as(DEMO.office).calendar.events(range)).map((e) =>
      CalendarEvent.parse(e),
    );
    expect(office.length).toBeGreaterThan(0);
    expect(office.some((e) => e.audience.scope === "section")).toBe(false);
    for (const e of office) expect(e.endsAt.slice(0, 10) >= range.from).toBe(true);
    expect(office.map((e) => e.startsAt)).toEqual(office.map((e) => e.startsAt).toSorted());
  });
});
