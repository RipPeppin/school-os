// Contract tests for per-student guardianships: split households and custody (docs/privacy.md).
import { describe, expect, it } from "vitest";
import { Guardianship } from "@school-os/contract";
import { createRouterClient } from "@orpc/server";
import { DEMO, createFakeRouter, generateDataset } from "./index.ts";

const db = generateDataset();
const router = createFakeRouter(db);
const as = (viewerId: string) => createRouterClient(router, { context: { viewerId } });
const split = db.guardianships.find((g) => g.separateHousehold)!;
const otherHome = db.guardianships.filter(
  (g) => g.studentId === split.studentId && !g.separateHousehold,
);

describe("guardianships", () => {
  it("the fake school has a split-household student with a custody limit", () => {
    for (const g of db.guardianships) Guardianship.parse(g);
    expect(split).toBeDefined();
    expect(split.canPickUp).toBe(false);
    expect(otherHome.length).toBeGreaterThan(0);
  });

  it("a guardian without seesGrades cannot read that child's grades or work", async () => {
    expect(split.seesGrades).toBe(false);
    const client = as(split.guardianId);
    const me = await client.core.me();
    expect(me.students.map((s) => s.id)).toContain(split.studentId);
    await expect(client.gradebook.studentGrades({ studentId: split.studentId })).rejects.toThrow(
      "Forbidden",
    );
    await expect(client.assignments.todo({ studentId: split.studentId })).rejects.toThrow(
      "Forbidden",
    );
    // A guardian with seesGrades still can.
    await expect(
      as(otherHome[0]!.guardianId).gradebook.studentGrades({ studentId: split.studentId }),
    ).resolves.toBeDefined();
  });

  it("a separate household never sees the other household's threads or contact details", async () => {
    const homeIds = new Set(otherHome.map((g) => g.guardianId));
    // A teacher writes to the child's families: one conversation per household.
    const teacher = as(DEMO.principal);
    const classes = await teacher.messaging.recipients();
    const section = classes.find((c) => c.students.some((s) => s.student.id === split.studentId))!;
    await teacher.messaging.start({
      sectionId: section.section.id,
      studentIds: [split.studentId],
      subject: "Field trip",
      body: "Details inside.",
    });
    const threads = await as(split.guardianId).messaging.threads();
    expect(threads.length).toBeGreaterThan(0);
    for (const t of threads) expect(t.participants.filter((p) => homeIds.has(p.id))).toEqual([]);
    for (const id of homeIds)
      for (const t of await as(id).messaging.threads())
        expect(t.participantIds).not.toContain(split.guardianId);
  });

  it("teachers see a custody flag pointing to the office, never the custody notes", async () => {
    const section = db.sections.find(
      (s) => s.studentIds.includes(split.studentId) && s.teacherIds.length > 0,
    )!;
    const roster = await as(section.teacherIds[0]!).core.roster({ sectionId: section.id });
    const entry = roster.find((p) => p.id === split.studentId)!;
    expect(entry.custody).toBe("askOffice");
    expect(JSON.stringify(roster)).not.toContain(split.custodyNote!);
    expect(roster.filter((p) => p.custody).map((p) => p.id)).toEqual([split.studentId]);
  });
});
