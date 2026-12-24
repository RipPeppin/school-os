// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Issue 946: the office's Students list and
// each student's page, and who may open them.
import { ORPCError } from "@orpc/server";
import { PersonId } from "@school-os/contract";
import { DEMO, generateDataset } from "@school-os/fake-data";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

describePostgres("the Students list and a student's page (issue 946)", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  const dbs = suiteDatabases("students");
  const data = generateDataset();
  const person = (id: string) => data.people.find((p) => p.id === id)!;
  // The child whose parents live apart, and a child of the demo parent who leaves.
  const second = data.families.find((f) => f.id === "family-second-home")!;
  const twoHomes = second.studentIds[0]!;
  const otherParent = second.guardianIds[0]!;
  const leaver = DEMO.student612;

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    app = (await import("./app.ts")).app;
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbs.url("a") });
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = serverAs(() => app);
  const code = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
    );
  const ids = async (query: string) =>
    (await as(DEMO.office).students.list({ query })).map((s) => s.id);

  it("finds a student by their own or a parent's name, in English or Arabic", async () => {
    const all = await as(DEMO.office).students.list({});
    expect(all).toHaveLength(data.people.filter((p) => p.roles.includes("student")).length);
    const child = person(leaver);
    expect(await ids(`${child.givenName} ${child.familyName}`)).toContain(leaver);
    expect(await ids(child.arabicName!)).toContain(leaver);
    const parent = person(DEMO.parent);
    expect(await ids(`${parent.givenName} ${parent.familyName}`)).toContain(leaver);
    // A parent with no Arabic name on record is found by its spelling in Arabic. The shared
    // rule needs three sounds across scripts, so "وليد" alone is too short.
    expect(await ids("وليد ناصر")).toContain(twoHomes);
    expect(await ids("Qqqq Zzzz")).toEqual([]);
    // Names only: the list never carries contact details.
    expect(JSON.stringify(all)).not.toMatch(/phone|email|custody/i);
  });

  it("keeps separate households apart and adds no custody details", async () => {
    const page = await as(DEMO.office).students.get({ studentId: twoHomes });
    expect(page.households).toHaveLength(2);
    expect(page.households.find((h) => h.some((p) => p.id === otherParent))).toHaveLength(1);
    expect(page.households.flat().find((p) => p.id === otherParent)?.phone).toBe("(813) 555-0199");
    expect(JSON.stringify(page)).not.toMatch(/custody|court|pickUp|separate/i);
    expect(page.classes.length).toBeGreaterThan(0);
    expect(page.classes[0]!.teachers.length).toBeGreaterThan(0);
    // The Office may write to families through their classes.
    expect(page.messageSectionId).toBeDefined();
  });

  it("refuses everyone who doesn't manage people, without saying whether a student exists", async () => {
    for (const who of [DEMO.teacher, DEMO.parent, DEMO.student612, DEMO.billing, DEMO.newStaff]) {
      expect(await code(as(who).students.list({}))).toBe("FORBIDDEN");
      expect(await code(as(who).students.get({ studentId: leaver }))).toBe("FORBIDDEN");
      expect(await code(as(who).students.get({ studentId: PersonId.parse("student-none") }))).toBe(
        "FORBIDDEN",
      );
    }
    const office = as(DEMO.office);
    expect(await code(office.students.get({ studentId: PersonId.parse("student-none") }))).toBe(
      "NOT_FOUND",
    );
    expect(await code(office.students.get({ studentId: DEMO.teacher }))).toBe("NOT_FOUND");
  });

  it("shows a student who left as left, with the last day and no contacts", async () => {
    const t = index.schoolSchema;
    // `leftOn` is the first day gone: the last day at school was the day before.
    await index
      .schoolDb(dbs.url("a"))
      .update(t.person)
      .set({ leftOn: "2026-12-01" })
      .where(eq(t.person.id, leaver));
    const rows = await as(DEMO.office).students.list({});
    expect(rows.find((s) => s.id === leaver)).toMatchObject({ left: true, lastDay: "2026-11-30" });
    const page = await as(DEMO.office).students.get({ studentId: leaver });
    expect(page).toMatchObject({ left: true, lastDay: "2026-11-30" });
    expect(page.households.flat().flatMap((p) => p.phone ?? p.email ?? [])).toEqual([]);
    expect(page.classes.length).toBeGreaterThan(0);
    const sibling = await as(DEMO.office).students.get({ studentId: DEMO.studentK5 });
    expect(sibling.siblings.map((s) => s.id)).not.toContain(leaver);
  });

  it("gives no last day for an account disabled before its leaving date", async () => {
    const t = index.schoolSchema;
    await index
      .schoolDb(dbs.url("a"))
      .update(t.person)
      .set({ disabled: true, leftOn: "2027-06-11" })
      .where(eq(t.person.id, twoHomes));
    const row = (await as(DEMO.office).students.list({})).find((s) => s.id === twoHomes);
    const page = await as(DEMO.office).students.get({ studentId: twoHomes });
    for (const shown of [row, page]) {
      expect(shown?.left).toBe(true);
      expect(shown?.lastDay).toBeUndefined();
    }
    expect(page.classes.length).toBeGreaterThan(0);
    await index
      .schoolDb(dbs.url("a"))
      .update(t.person)
      .set({ disabled: false, leftOn: null })
      .where(eq(t.person.id, twoHomes));
  });

  it("lets the office message the family of a student who left, with the classes they had", async () => {
    const t = index.schoolSchema;
    const page = () => as(DEMO.office).students.get({ studentId: leaver });
    const set = (values: { disabled?: boolean; leftOn: string | null }) =>
      index.schoolDb(dbs.url("a")).update(t.person).set(values).where(eq(t.person.id, leaver));
    await set({ leftOn: null });
    const before = await page();
    await set({ leftOn: "2026-12-01" });
    expect((await page()).messageSectionId).toBe(before.messageSectionId);
    expect((await page()).classes).toEqual(before.classes);
    await set({ disabled: true, leftOn: null });
    expect((await page()).messageSectionId).toBe(before.messageSectionId);
    expect((await page()).classes).toEqual(before.classes);
    await set({ disabled: false, leftOn: null });
  });

  it("shows contact details only to those who also see them on the office's absence list", async () => {
    const principal = as(DEMO.principal);
    const { roles } = await principal.core.permissions();
    await principal.core.saveRole({ name: "Registrar", abilities: ["managePeople"] });
    const role = (await principal.core.permissions()).roles.find(
      (r) => !roles.some((old) => old.id === r.id),
    )!;
    await principal.core.giveRole({
      roleId: role.id,
      personId: DEMO.newStaff,
      scope: { kind: "school" },
    });
    const page = await as(DEMO.newStaff).students.get({ studentId: twoHomes });
    expect(page.households.flat().flatMap((p) => p.phone ?? p.email ?? [])).toEqual([]);
    expect(page.households).toHaveLength(2);
    // No ability to write to families, so no button.
    expect(page.messageSectionId).toBeUndefined();
  });
});
