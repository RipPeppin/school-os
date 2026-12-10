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
