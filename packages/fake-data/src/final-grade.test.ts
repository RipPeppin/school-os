// Final grade override (issue 203): a teacher sets a quarter grade that differs from the calculated one.
import { describe, expect, it } from "vitest";
import { createRouterClient } from "@orpc/server";
import { DEMO, createFakeRouter, generateDataset } from "./index.ts";

const setup = () => {
  const db = generateDataset();
  const router = createFakeRouter(db);
  const as = (viewerId: string) => createRouterClient(router, { context: { viewerId } });
  return { db, as };
};

describe("final grade override", () => {
  it("shows students and parents the override, and the teacher both grades", async () => {
    const { db, as } = setup();
    const teacher = as(DEMO.teacher);
    const [section] = await as(DEMO.student612).gradebook.studentGrades({
      studentId: DEMO.student612,
    });
    const sectionId = section!.section.id;
    const mine = db.sections.find((s) => s.id === sectionId)!;
    const grader = mine.teacherIds.includes(DEMO.teacher) ? teacher : as(DEMO.principal);

    await grader.gradebook.setFinalGrade({ sectionId, studentId: DEMO.student612, percent: 91 });

    for (const viewer of [DEMO.student612, DEMO.parent]) {
      const grades = await as(viewer).gradebook.studentGrades({ studentId: DEMO.student612 });
      const grade = grades.find((g) => g.section.id === sectionId)!;
      expect(grade.percent).toBe(91);
      expect(grade.letter).toBe("A");
      expect(JSON.stringify(grade)).not.toMatch(/overrid/i);
    }
    // The whole trend line shows the override, so it never jumps to it on one day.
    const trend = await as(DEMO.student612).gradebook.trend({ studentId: DEMO.student612 });
    const points = trend.find((s) => s.sectionId === sectionId)!.points;
    expect(points.length).toBeGreaterThan(1);
    expect(points.every((p) => p.percent === 91)).toBe(true);

    const book = await grader.gradebook.section({ sectionId });
    expect(book.overrides[DEMO.student612]).toBe(91);
    expect(book.averages[DEMO.student612]).toBe(section!.percent);

    const [entry] = db.auditLog.filter((e) => e.action === "grade.overridden");
    expect(entry).toMatchObject({ subjectId: DEMO.student612, sectionId, before: null, after: 91 });

    await grader.gradebook.setFinalGrade({ sectionId, studentId: DEMO.student612, percent: null });
    const cleared = await as(DEMO.student612).gradebook.studentGrades({
      studentId: DEMO.student612,
    });
    expect(cleared.find((g) => g.section.id === sectionId)!.percent).toBe(section!.percent);
    expect(db.auditLog.filter((e) => e.action === "grade.overridden").at(-1)).toMatchObject({
      before: 91,
      after: null,
    });
  });

  it("lets only the class's teachers and the principal override", async () => {
    const { db, as } = setup();
    const section = db.sections.find((s) => s.studentIds.includes(DEMO.student612))!;
    const input = { sectionId: section.id, studentId: DEMO.student612, percent: 50 };
    for (const viewer of [DEMO.parent, DEMO.student612]) {
      await expect(as(viewer).gradebook.setFinalGrade(input)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
    const notMine = db.sections.find((s) => !s.teacherIds.includes(DEMO.teacher))!;
    await expect(
      as(DEMO.teacher).gradebook.setFinalGrade({ ...input, sectionId: notMine.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.auditLog.filter((e) => e.action === "grade.overridden")).toHaveLength(0);
  });
});
