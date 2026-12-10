// Contract test: the fake implementation must return exactly what the contract promises.
// shortcut: fake-only cases; the core rules both adapters must keep run in apps/server/src/contract-suite.test.ts. Move a case there once the server serves its procedure.
import { describe, expect, it } from "vitest";
import { Person, School } from "@school-os/contract";
import { DEMO, TODAY, createFakeClient } from "./index.ts";

describe("core follows the View as switch", () => {
  const as = (id: string) => createFakeClient({ getViewerId: () => id });

  it("signs in as the demo teacher by default", async () => {
    const client = createFakeClient();
    const { person, school, students } = await client.core.me();
    expect(Person.parse(person).id).toBe(DEMO.teacher);
    School.parse(school);
    expect(students).toEqual([]);
  });

  it("gives a parent their children and a student themself", async () => {
    const parent = await as(DEMO.parent).core.me();
    expect(parent.students.map((s) => s.id).sort()).toEqual(
      [DEMO.student612, DEMO.studentHigh, DEMO.studentK5].sort(),
    );
    const student = await as(DEMO.student612).core.me();
    expect(student.students.map((s) => s.id)).toEqual([DEMO.student612]);
  });

  it("offers every demo person, each with a valid role", async () => {
    const viewers = await createFakeClient().core.viewers();
    expect(viewers.map((v) => v.id)).toEqual(Object.values(DEMO));
    const principal = viewers.find((v) => v.id === DEMO.principal);
    expect(principal?.permissions).toEqual(["principal"]);
  });

  it("gives a teacher who is also a parent one account with both roles (issue 119)", async () => {
    const { person, students } = await as(DEMO.teacherParent).core.me();
    expect(Person.parse(person).roles).toEqual(["teacher", "parent"]);
    expect(students.length).toBeGreaterThan(0);
  });

  it("lets a teacher-parent see their child only as a parent, never edit them as staff (issue 119)", async () => {
    const client = as(DEMO.teacherParent);
    const children = (await client.core.me()).students;
    const classes = await client.core.sections({});
    const child = children.find((c) => classes.some((s) => s.studentIds.includes(c.id)));
    const shared = classes.find((s) => s.studentIds.includes(child!.id))!;
    expect(shared).toBeDefined();
    expect(await client.gradebook.studentGrades({ studentId: child!.id })).not.toEqual([]);
    const { lineItems, students } = await client.gradebook.section({ sectionId: shared.id });
    const classmate = students.find((s) => s.id !== child!.id)!;
    const lineItemId = lineItems[0]!.id;
    await expect(
      client.gradebook.setResult({ lineItemId, studentId: child!.id, score: 10 }),
    ).rejects.toThrow(/forbidden/i);
    await expect(
      client.attendance.take({
        sectionId: shared.id,
        entries: [{ studentId: child!.id, status: "present" }],
        date: TODAY,
      }),
    ).rejects.toThrow(/forbidden/i);
    await client.gradebook.setResult({ lineItemId, studentId: classmate.id, score: 10 });
  });

  it("saves the language on the account", async () => {
    const client = as(DEMO.parent);
    await client.core.setLanguage({ language: "ar" });
    expect((await client.core.me()).person.language).toBe("ar");
  });

  it("refuses a language the school doesn't offer", async () => {
    const client = createFakeClient({ getViewerId: () => DEMO.parent, englishOnly: true });
    expect((await client.core.me()).school.languages).toEqual(["en"]);
    await expect(client.core.setLanguage({ language: "ar" })).rejects.toThrow(/bad request/i);
  });

  it("refuses an unknown viewer", async () => {
    await expect(as("nobody").core.me()).rejects.toThrow(/unauthorized/i);
  });
});
