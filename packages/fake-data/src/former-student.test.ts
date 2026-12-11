// A student whose enrolment ended loses the class's active work (issue 310, docs/privacy.md):
// discussions, units and conference booking. Hand-in and past work run in both adapters in
// apps/server/src/contract-suite.test.ts.
import { createRouterClient } from "@orpc/server";
import { describe, expect, it } from "vitest";
import { type PersonId } from "@school-os/contract";
import { DEMO, createFakeRouter, generateDataset } from "./index.ts";

function school() {
  const db = generateDataset();
  const router = createFakeRouter(db);
  const as = (viewerId: string) => createRouterClient(router, { context: () => ({ viewerId }) });
  const yesterday = new Date(`${db.today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  /** Ends the student's enrolment in the class yesterday, as the office's records would. */
  const leave = (sectionId: string, studentId: PersonId) => {
    const e = db.enrolments.find((x) => x.sectionId === sectionId && x.studentId === studentId);
    if (!e) throw new Error(`no enrolment ${sectionId} ${studentId}`);
    e.endsOn = yesterday.toISOString().slice(0, 10);
  };
  return { db, as, leave };
}

describe("a student whose enrolment ended yesterday", () => {
  it("can't read or join the class's discussions", async () => {
    const { db, as, leave } = school();
    const discussion = db.discussions[0]!;
    const studentId = db.sections.find((s) => s.id === discussion.sectionId)!.studentIds[0]!;
    const student = as(studentId);
    const body = {
      type: "doc" as const,
      content: [{ type: "paragraph", content: [{ type: "text", text: "word ".repeat(200) }] }],
    };
    expect(await student.discussions.list({ sectionId: discussion.sectionId })).not.toHaveLength(0);
    leave(discussion.sectionId, studentId);
    await expect(
      student.discussions.list({ sectionId: discussion.sectionId }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      student.discussions.reply({ id: discussion.id, body, attachments: [] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("can't read the class's units, nor can their parents", async () => {
    const { db, as, leave } = school();
    const geometry = db.sections.find((s) => s.courseName === "Geometry")!;
    const studentId = geometry.studentIds.find((id) => id === "student-demo-10")!;
    const parentId = db.guardianships.find((g) => g.studentId === studentId)!.guardianId;
    expect(await as(studentId).units.list({ sectionId: geometry.id })).not.toHaveLength(0);
    leave(geometry.id, studentId);
    for (const who of [studentId, parentId])
      await expect(as(who).units.list({ sectionId: geometry.id })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
  });

  it("drops out of their former teacher's conference slots", async () => {
    const { db, as, leave } = school();
    const slotsFor = async () =>
      (await as(DEMO.parent).conferences.list()).find((s) => s.teacherId === DEMO.teacher)
        ?.studentIds ?? [];
    expect(await slotsFor()).toContain(DEMO.student612);
    for (const s of db.sections)
      if (s.teacherIds.includes(DEMO.teacher) && s.studentIds.includes(DEMO.student612))
        leave(s.id, DEMO.student612);
    expect(await slotsFor()).not.toContain(DEMO.student612);
  });
});
