// Drop lowest scores, and late and missing rules (issue 204), on the fake school.
import { describe, expect, it } from "vitest";
import { createRouterClient } from "@orpc/server";
import { DEMO, createFakeRouter, generateDataset } from "./index.ts";

const setup = () => {
  const db = generateDataset();
  const router = createFakeRouter(db);
  const as = (viewerId: string) => createRouterClient(router, { context: { viewerId } });
  const section = db.sections.find((s) => s.teacherIds.includes(DEMO.teacher))!;
  return { db, as, section, teacher: as(DEMO.teacher) };
};

describe("grading rules", () => {
  it("counts missing work as the missing score and drops the lowest scores", async () => {
    const { db, section, teacher } = setup();
    const sectionId = section.id;
    const book = await teacher.gradebook.section({ sectionId });
    expect(book.rules).toEqual({ latePercentPerDay: 0, missingPercent: 0 });
    const studentId = book.students[0]!.id;
    const [item, other] = book.lineItems.filter(
      (li) => li.categoryId === book.lineItems[0]!.categoryId && li.dueAt.slice(0, 10) <= db.today,
    );
    await teacher.gradebook.setResult({
      lineItemId: item!.id,
      studentId,
      score: null,
      status: "missing",
    });
    await teacher.gradebook.setResult({
      lineItemId: other!.id,
      studentId,
      score: other!.pointsPossible,
    });
    const average = async () =>
      (await teacher.gradebook.section({ sectionId })).averages[studentId]!;
    const zero = await average();

    const settings = { sectionId, latePercentPerDay: 0, missingPercent: 100, dropLowest: {} };
    await teacher.gradebook.setGradingRules(settings);
    const full = await average();
    expect(full).toBeGreaterThan(zero);

    await teacher.gradebook.setGradingRules({
      ...settings,
      missingPercent: 0,
      dropLowest: { [item!.categoryId]: 1 },
    });
    // The missing zero is this category's lowest score, so it no longer counts.
    expect(await average()).toBeGreaterThan(zero);
    const after = await teacher.gradebook.section({ sectionId });
    expect(after.categories.find((c) => c.id === item!.categoryId)!.dropLowest).toBe(1);

    const changes = db.auditLog.filter((e) => e.action === "gradingRules.changed");
    expect(changes).toHaveLength(2);
    expect(changes[1]).toMatchObject({
      subjectId: sectionId,
      before: { missingPercent: 100, dropLowest: { [item!.categoryId]: 0 } },
      after: { missingPercent: 0, dropLowest: { [item!.categoryId]: 1 } },
    });
  });

  it("gives students the class's rules so their scores show as they count", async () => {
    const { db, as, teacher } = setup();
    const section = db.sections.find(
      (s) => s.teacherIds.includes(DEMO.teacher) && s.studentIds.includes(DEMO.student612),
    )!;
    await teacher.gradebook.setGradingRules({
      sectionId: section.id,
      latePercentPerDay: 5,
      missingPercent: 40,
      dropLowest: {},
    });
    const grades = await as(DEMO.student612).gradebook.studentGrades({
      studentId: DEMO.student612,
    });
    expect(grades.find((g) => g.section.id === section.id)!.rules).toEqual({
      latePercentPerDay: 5,
      missingPercent: 40,
    });
  });

  it("lets only the class's teachers and the principal change them", async () => {
    const { db, as, section } = setup();
    const input = {
      sectionId: section.id,
      latePercentPerDay: 10,
      missingPercent: 0,
      dropLowest: {},
    };
    for (const viewer of [DEMO.parent, DEMO.student612]) {
      await expect(as(viewer).gradebook.setGradingRules(input)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
    const notMine = db.sections.find((s) => !s.teacherIds.includes(DEMO.teacher))!;
    await expect(
      as(DEMO.teacher).gradebook.setGradingRules({ ...input, sectionId: notMine.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await as(DEMO.principal).gradebook.setGradingRules(input);
    expect(db.auditLog.filter((e) => e.action === "gradingRules.changed")).toHaveLength(1);
    // Saving the same rules again changes nothing, so it logs nothing, as on the server.
    await as(DEMO.principal).gradebook.setGradingRules(input);
    expect(db.auditLog.filter((e) => e.action === "gradingRules.changed")).toHaveLength(1);
  });
});
