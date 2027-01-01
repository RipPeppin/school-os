// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Students-and-families CSV import (issues 22 and 132):
// Office previews and commits, families get guardianships, a re-run can't add the same people twice.
import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import {
  IMPORT_COLUMNS,
  SectionId,
  type ApiClient,
  type ClassroomDecisions,
} from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";
import { suiteDatabases } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

describePostgres("import on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let schoolDb: import("./db/index.ts").SchoolDb;
  const dbs = suiteDatabases("import");
  const dbUrl = dbs.url;

  beforeAll(async () => {
    const control = dbUrl("control");
    const { Client } = await import("pg");
    const pg = new Client({ connectionString: process.env["CONTROL_DATABASE_URL"] });
    await pg.connect();
    await pg.query(`CREATE DATABASE "${new URL(control).pathname.slice(1)}"`);
    await pg.end();
    process.env["CONTROL_DATABASE_URL"] = control;
    index = await import("./db/index.ts");
    ({ app } = await import("./app.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbUrl("a") });
    schoolDb = index.schoolDb(dbUrl("a"));
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = async (personId: string): Promise<ApiClient> => {
    const res = await app.fetch(
      new Request("http://localhost/auth/dev/sign-in", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ personId }),
      }),
    );
    const cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    return createORPCClient(
      new RPCLink({
        url: "http://localhost/rpc",
        fetch: (request, init) => {
          const req = new Request(request, init);
          req.headers.set("cookie", cookie);
          return Promise.resolve(app.fetch(req));
        },
      }),
    );
  };
  const code = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
    );

  // Two siblings sharing a parent's email make one family; the Arabic surname must survive.
  const csv = [
    IMPORT_COLUMNS.join(","),
    "Yusuf,النجار,3,Huda,النجار,huda.najjar@example.org,(813) 555-0142",
    "Maryam,النجار,5,Huda,النجار,huda.najjar@example.org,",
    "Idris,Okafor,1,Chidi,Okafor,chidi@example.org,813-555-0199",
  ].join("\n");

  it("lets only Principal and Office import", async () => {
    expect(await code((await as(DEMO.teacher)).imports.preview({ csv }))).toBe("FORBIDDEN");
    expect(await code((await as(DEMO.parent)).imports.commit({ csv, decisions: {} }))).toBe(
      "FORBIDDEN",
    );
    expect(await code((await as(DEMO.billing)).imports.preview({ csv }))).toBe("FORBIDDEN");
  });

  it("reviews only covered grades and keeps missing students enrolled until the office saves a last day", async () => {
    const office = await as(DEMO.office);
    const columns = ["student_id", ...IMPORT_COLUMNS].join(",");
    const grade = Array.from({ length: 14 }, (_, i) => `RG-${i},Roster${i},Review,12,,,,`);
    const file = (rows: string[]) => [columns, ...rows].join("\n");
    await office.imports.commit({
      csv: file([...grade, "RG-other,OtherGrade,Review,11,,,,"]),
      decisions: {},
    });
    const partial = file([...grade.slice(1), "RG-blank,BlankGrade,Review,,,,,"]);
    const review = (await office.imports.preview({ csv: partial })).rosterReview;
    expect(review?.kind).toBe("missing");
    if (review?.kind !== "missing") throw new Error("Expected the roster review.");
    const missing = review.students.find((student) => student.givenName === "Roster0");
    expect(missing?.gradeLevel).toBe(12);
    expect(review.students.every((student) => student.gradeLevel === 12)).toBe(true);
    // By name, as the Students list has them, and the same after every check.
    const order = review.students.map((student) => student.familyName);
    expect(order).toEqual(order.toSorted((a, b) => a.localeCompare(b)));
    expect((await office.imports.preview({ csv: file(grade.slice(0, 1)) })).rosterReview).toEqual({
      kind: "incomplete",
    });
    // A row left out may be the student who seems missing, so nobody is named.
    const faulty = file([...grade.slice(1), "RG-0,Roster0,Review,14,,,,"]);
    expect((await office.imports.preview({ csv: faulty })).rosterReview).toEqual({
      kind: "rowsSkipped",
    });
    if (!missing) throw new Error("Expected the missing student.");
    await office.imports.commit({ csv: partial, decisions: {} });
    const students = await office.students.get({ studentId: missing.id });
    expect(students.leaving).toBeUndefined();
    await office.students.setLeaving({ studentId: missing.id, lastDay: "2026-12-08" });
    const again = (await office.imports.preview({ csv: partial })).rosterReview;
    expect(again?.kind === "missing" && again.students.some(({ id }) => id === missing.id)).toBe(
      false,
    );
  });

  it("lists no student as missing whose name is in a file without student IDs", async () => {
    const office = await as(DEMO.office);
    const row = (i: number, grade: number | "") => `NoId${i},Review,${grade},,,,`;
    const rows = Array.from({ length: 30 }, (_, i) => row(i, 10));
    const file = (all: string[]) => [IMPORT_COLUMNS.join(","), ...all].join("\n");
    await office.imports.commit({ csv: file(rows), decisions: {} });
    // One grade left blank, one changed, and one student really gone.
    const next = file([row(0, ""), row(1, 11), ...rows.slice(3)]);
    const review = (await office.imports.preview({ csv: next })).rosterReview;
    if (review?.kind !== "missing") throw new Error("Expected the roster review.");
    const names = review.students.map((student) => student.givenName);
    expect(names.filter((name) => name.startsWith("NoId"))).toEqual(["NoId2"]);
  });

  it("previews families without changing anything", async () => {
    const office = await as(DEMO.office);
    const before = (await schoolDb.select().from(index.schoolSchema.person)).length;
    const preview = await office.imports.preview({ csv });
    expect(preview.rows).toHaveLength(3);
    expect(preview.families).toHaveLength(2);
    expect((await schoolDb.select().from(index.schoolSchema.person)).length).toBe(before);
  });

  it("adds students, guardians, families and guardianships in one go, then refuses duplicates", async () => {
    const office = await as(DEMO.office);
    const preview = await office.imports.preview({ csv });
    const decisions = Object.fromEntries(preview.uncertain.map((u) => [u.id, "separate" as const]));
    const report = await office.imports.commit({ csv, decisions });
    expect(report).toMatchObject({ studentsAdded: 3, guardiansAdded: 2, familiesAdded: 2 });

    const t = index.schoolSchema;
    const [huda] = await schoolDb
      .select()
      .from(t.person)
      .where(eq(t.person.email, "huda.najjar@example.org"));
    expect(huda).toMatchObject({ familyName: "النجار", roles: ["parent"] });
    const links = await schoolDb
      .select()
      .from(t.guardianship)
      .where(eq(t.guardianship.guardianId, huda!.id));
    expect(links).toHaveLength(2);

    // The same file again, with no student IDs: each row finds the student it added, so it asks nothing
    // and adds nobody twice.
    const again = await office.imports.preview({ csv });
    expect(again.uncertain).toEqual([]);
    expect(await office.imports.commit({ csv, decisions: {} })).toMatchObject({
      studentsAdded: 0,
      guardiansAdded: 0,
      familiesAdded: 0,
    });
    const najjar = await schoolDb.select().from(t.person).where(eq(t.person.familyName, "النجار"));
    expect(najjar).toHaveLength(3);
  });

  it("remembers a same student with no student ID, so a re-run doesn't ask again", async () => {
    const t = index.schoolSchema;
    const [student] = await schoolDb
      .select()
      .from(t.person)
      .where(eq(t.person.id, DEMO.studentHigh));
    const file = [
      IMPORT_COLUMNS.join(","),
      `${student!.givenName},${student!.familyName},${student!.gradeLevel},Noor,${student!.familyName},noor.same@example.org,`,
    ].join("\n");
    const office = await as(DEMO.office);
    const preview = await office.imports.preview({ csv: file });
    const dup = preview.uncertain.find((u) => u.kind === "possibleDuplicate");
    if (!dup) throw new Error("Expected a possible duplicate.");
    const decisions = Object.fromEntries(preview.uncertain.map((u) => [u.id, "separate" as const]));
    await office.imports.commit({ csv: file, decisions: { ...decisions, [dup.id]: "same" } });
    expect((await office.imports.preview({ csv: file })).uncertain).toEqual([]);
    expect(await office.imports.commit({ csv: file, decisions: {} })).toMatchObject({
      studentsAdded: 0,
    });
  });

  it("reuses a guardian already in school-os, lists a child once, and audits the import", async () => {
    const t = index.schoolSchema;
    const [teacher] = await schoolDb.select().from(t.person).where(eq(t.person.id, DEMO.teacher));
    // The teacher is also a parent; the child appears once per guardian, as office files often do,
    // and the two guardians share a home phone, so the rows are one family.
    const surname = teacher!.familyName;
    const file = [
      IMPORT_COLUMNS.join(","),
      `Zaid,${surname},4,${teacher!.givenName},${surname},${teacher!.email!.toUpperCase()},813-555-0177`,
      `Zaid,${surname},4,Omar,${surname},omar.rahman@example.org,813-555-0177`,
    ].join("\n");
    const office = await as(DEMO.office);
    const preview = await office.imports.preview({ csv: file });
    expect(preview.families).toHaveLength(1);
    const decisions = Object.fromEntries(preview.uncertain.map((u) => [u.id, "separate" as const]));
    const report = await office.imports.commit({ csv: file, decisions });
    expect(report).toMatchObject({ studentsAdded: 1, guardiansAdded: 1, familiesAdded: 1 });

    const sameEmail = await schoolDb
      .select()
      .from(t.person)
      .where(eq(t.person.email, teacher!.email!));
    expect(sameEmail).toHaveLength(1);
    expect(sameEmail[0]!.roles).toEqual([...teacher!.roles, "parent"]);
    const links = await schoolDb
      .select()
      .from(t.guardianship)
      .where(eq(t.guardianship.guardianId, DEMO.teacher));
    expect(links).toHaveLength(1);
    const [entry] = await schoolDb
      .select()
      .from(t.auditEntry)
      .where(eq(t.auditEntry.action, "people.imported"))
      .orderBy(desc(t.auditEntry.at))
      .limit(1);
    expect(entry).toMatchObject({ actorId: DEMO.office });
    expect(entry!.details).toMatchObject({
      studentsAdded: 1,
      guardiansAdded: 1,
      guardiansReused: 1,
    });
  });

  it("previews the changes, then a re-run with student_id updates instead of adding, and audits the file", async () => {
    const t = index.schoolSchema;
    const file = (grade: number) =>
      [
        `student_id,${IMPORT_COLUMNS.join(",")}`,
        `SP-77,Rayyan,الحسيني,${grade},Salma,الحسيني,salma.h@example.org,`,
        "SP-78,,Nobody,3,,,,",
      ].join("\n");
    const office = await as(DEMO.office);
    const preview = await office.imports.preview({ csv: file(2), decisions: {} });
    expect(preview.changes.map((c) => [c.record, c.action])).toEqual([
      ["family", "create"],
      ["student", "create"],
      ["guardian", "create"],
    ]);
    expect(preview.rowsSkipped).toEqual([{ line: 3, code: "noStudentName" }]);
    await office.imports.commit({ csv: file(2), decisions: {}, fileName: "students.csv" });

    const report = await office.imports.commit({
      csv: file(3),
      decisions: {},
      fileName: "again.csv",
    });
    expect(report).toMatchObject({
      studentsAdded: 0,
      studentsUpdated: 1,
      familiesAdded: 0,
      rowsSkipped: [{ line: 3, code: "noStudentName" }],
    });
    const rayyan = await schoolDb.select().from(t.person).where(eq(t.person.givenName, "Rayyan"));
    expect(rayyan).toMatchObject([{ familyName: "الحسيني", gradeLevel: 3 }]);
    const [entry] = await schoolDb
      .select()
      .from(t.auditEntry)
      .where(eq(t.auditEntry.action, "people.imported"))
      .orderBy(desc(t.auditEntry.at))
      .limit(1);
    expect(entry!.details).toMatchObject({
      source: "csv",
      fileName: "again.csv",
      studentsUpdated: 1,
      rowsSkipped: 1,
    });
  });

  it("re-runs without adding a guardian who has no email or phone, and links a same student", async () => {
    const t = index.schoolSchema;
    const office = await as(DEMO.office);
    const file = (id: string) =>
      [`student_id,${IMPORT_COLUMNS.join(",")}`, `${id},Ziyad,Qasim,5,Hamza,Qasim,,`].join("\n");
    const first = await office.imports.commit({ csv: file("SQ-1"), decisions: {} });
    expect(first).toMatchObject({ studentsAdded: 1, guardiansAdded: 1 });
    const again = await office.imports.commit({ csv: file("SQ-1"), decisions: {} });
    expect(again).toMatchObject({ studentsAdded: 0, guardiansAdded: 0, familiesAdded: 0 });

    // The same child under the school's new number: the office says it's the same student.
    const preview = await office.imports.preview({ csv: file("SQ-9"), decisions: {} });
    const dup = preview.uncertain.find((u) => u.kind === "possibleDuplicate");
    if (!dup) throw new Error("Expected a possible duplicate.");
    const decisions = { [dup.id]: "same" as const };
    // Storing the new number is work to do, so the check lists it.
    const check = await office.imports.preview({ csv: file("SQ-9"), decisions });
    expect(check.changes.filter((c) => c.action !== "skip")).toEqual([
      { line: 2, record: "student", action: "update", name: "Ziyad Qasim", reason: "matched" },
    ]);
    const linked = await office.imports.commit({ csv: file("SQ-9"), decisions });
    expect(linked).toMatchObject({ studentsAdded: 0, studentsUpdated: 1, guardiansAdded: 0 });
    expect((await office.imports.preview({ csv: file("SQ-9"), decisions: {} })).uncertain).toEqual(
      [],
    );
    const people = await schoolDb.select().from(t.person).where(eq(t.person.familyName, "Qasim"));
    expect(people).toHaveLength(2);
  });

  it("lists each new link between a parent and a child already here, and writes nothing it doesn't list", async () => {
    const t = index.schoolSchema;
    const office = await as(DEMO.office);
    const withIds = (...rows: string[]) =>
      [`student_id,${IMPORT_COLUMNS.join(",")}`, ...rows].join("\n");
    const hana = "Hana,Linkwood,hana.l@example.org,";
    const tariq = "Tariq,Linkfield,tariq.l@example.org,";
    await office.imports.commit({
      csv: withIds(`L-1,Adam,Linkwood,4,${hana}`, `L-2,Basma,Linkfield,2,${tariq}`),
      decisions: {},
    });
    const everything = async () => ({
      people: await schoolDb.select().from(t.person).orderBy(t.person.id),
      refs: await schoolDb.select().from(t.importRef).orderBy(t.importRef.sourceId),
      families: await schoolDb.select().from(t.family).orderBy(t.family.id),
      members: await schoolDb
        .select()
        .from(t.familyMember)
        .orderBy(t.familyMember.familyId, t.familyMember.personId),
      links: await schoolDb.select().from(t.guardianship).orderBy(t.guardianship.id),
    });

    // Tariq is Adam's parent too. He has another child here, so the office confirms it is him.
    const link = withIds(`L-1,Adam,Linkwood,4,${tariq}`);
    const asked = await office.imports.preview({ csv: link });
    expect(asked.uncertain.map((u) => u.kind)).toEqual(["guardianOtherChildren"]);
    const decisions = { [asked.uncertain[0]!.id]: "add" as const };
    const check = await office.imports.preview({ csv: link, decisions });
    expect(check.changes.filter((c) => c.action !== "skip")).toEqual([
      {
        line: 2,
        record: "link",
        action: "create",
        name: "Tariq Linkfield",
        child: "Adam Linkwood",
        flag: "newLink",
      },
    ]);
    const before = await everything();
    expect(await office.imports.commit({ csv: link, decisions })).toMatchObject({
      studentsAdded: 0,
      studentsUpdated: 0,
      guardiansAdded: 0,
      familiesAdded: 0,
      linksAdded: 1,
    });
    const linked = await everything();
    expect(linked.links).toHaveLength(before.links.length + 1);
    expect(linked.people).toEqual(before.people);
    const [father] = await schoolDb
      .select()
      .from(t.person)
      .where(eq(t.person.email, "tariq.l@example.org"));
    const [adam] = await schoolDb
      .select()
      .from(t.person)
      .where(eq(t.person.familyName, "Linkwood"))
      .orderBy(t.person.givenName);
    expect(linked.links).toContainEqual(
      expect.objectContaining({ guardianId: father!.id, studentId: adam!.id }),
    );

    // Again, alone and beside rows already here: nothing is listed, and a run changes nothing.
    for (const again of [
      link,
      withIds(`L-1,Adam,Linkwood,4,${hana}`, `L-2,Basma,Linkfield,2,${tariq}`),
    ]) {
      const nothing = await office.imports.preview({ csv: again, decisions: {} });
      expect(nothing.uncertain).toEqual([]);
      expect(nothing.changes.filter((c) => c.action !== "skip")).toEqual([]);
      expect(await office.imports.commit({ csv: again, decisions: {} })).toMatchObject({
        linksAdded: 0,
      });
      expect(await everything()).toEqual(linked);
    }
  });

  const withIds = (...rows: string[]) =>
    [`student_id,${IMPORT_COLUMNS.join(",")}`, ...rows].join("\n");
  const everything = async (t = index.schoolSchema) => ({
    people: await schoolDb.select().from(t.person).orderBy(t.person.id),
    refs: await schoolDb.select().from(t.importRef).orderBy(t.importRef.sourceId),
    families: await schoolDb.select().from(t.family).orderBy(t.family.id),
    members: await schoolDb
      .select()
      .from(t.familyMember)
      .orderBy(t.familyMember.familyId, t.familyMember.personId),
    links: await schoolDb.select().from(t.guardianship).orderBy(t.guardianship.id),
  });
  type Answers = Record<string, "same" | "add" | "skip" | "separate">;
  /**
   * Checks and imports a file. Returns what was asked and, from the database, the students added, who is
   * linked to whom and each new family's people.
   */
  const importOnce = async (sheet: string, answers: Answers = {}) => {
    const office = await as(DEMO.office);
    const { uncertain } = await office.imports.preview({ csv: sheet, decisions: {} });
    const decisions = Object.fromEntries(
      uncertain.flatMap((u) => (answers[u.kind] ? [[u.id, answers[u.kind]!]] : [])),
    );
    const check = await office.imports.preview({ csv: sheet, decisions });
    const before = await everything();
    const report = await office.imports.commit({ csv: sheet, decisions });
    const after = await everything();
    const fresh = <T extends { id: string }>(now: T[], then: T[]) =>
      now.filter((r) => !then.some((o) => o.id === r.id));
    const name = (id: string) => after.people.find((p) => p.id === id)!.givenName;
    const people = fresh(after.people, before.people);
    const students = people.filter((p) => p.roles.includes("student"));
    const families = fresh(after.families, before.families);

    // The check names what the database gained.
    const adds = (record: string) =>
      check.changes
        .filter((c) => c.record === record && c.action === "create")
        .map((c) => c.name)
        .sort();
    const full = (some: typeof people) => some.map((p) => `${p.givenName} ${p.familyName}`);
    expect(adds("student")).toEqual(full(students).sort());
    expect(adds("guardian")).toEqual(full(people.filter((p) => p.roles.includes("parent"))).sort());
    expect(adds("family")).toEqual(families.map((f) => f.name).sort());
    expect(report).toMatchObject({
      studentsAdded: students.length,
      familiesAdded: families.length,
    });
    return {
      check,
      people,
      newLinks: fresh(after.links, before.links),
      asked: uncertain.map((u) => u.kind),
      students: students.map((s) => `${s.givenName} ${s.gradeLevel}`).sort(),
      links: fresh(after.links, before.links)
        .map((l) => `${name(l.guardianId)}-${name(l.studentId)}`)
        .sort(),
      families: families
        .map((f) =>
          after.members
            .filter((m) => m.familyId === f.id)
            .map((m) => name(m.personId))
            .sort()
            .join(" "),
        )
        .sort(),
    };
  };
  /** `importOnce`, then the same file again: nothing to ask, list or save. */
  const runTwice = async (sheet: string, answers?: Answers) => {
    const first = await importOnce(sheet, answers);
    const after = await everything();
    const office = await as(DEMO.office);
    const again = await office.imports.preview({ csv: sheet, decisions: {} });
    expect(again.uncertain).toEqual([]);
    expect(again.changes.filter((c) => c.action !== "skip")).toEqual([]);
    await office.imports.commit({ csv: sheet, decisions: {} });
    expect(await everything()).toEqual(after);
    return first;
  };

  it("adds a child listed once per parent as one student with every parent, one family per home", async () => {
    const office = await as(DEMO.office);
    let n = 0;
    /** A parent no other row shares a surname or contact with. */
    const parent = (given: string) => `${given},Home${++n}x969,home${n}.969@example.org,`;

    // Two parents who share no contact.
    expect(
      await runTwice(
        withIds(`Z-1,Noor,Child969,5,${parent("Hala")}`, `Z-1,Noor,Child969,5,${parent("Tariq")}`),
      ),
    ).toMatchObject({
      asked: [],
      students: ["Noor 5"],
      links: ["Hala-Noor", "Tariq-Noor"],
      families: ["Hala Noor", "Noor Tariq"],
    });

    // Three rows, with a brother in one home only: the other parents don't see him.
    const samir = parent("Samir");
    expect(
      await runTwice(
        withIds(
          `Z-2,Amal,Three969,5,${parent("Dina")}`,
          `Z-2,Amal,Three969,5,${samir}`,
          `Z-3,Bilal,Three969,2,${samir}`,
          `Z-2,Amal,Three969,5,${parent("Rana")}`,
        ),
      ),
    ).toMatchObject({
      asked: [],
      students: ["Amal 5", "Bilal 2"],
      links: ["Dina-Amal", "Rana-Amal", "Samir-Amal", "Samir-Bilal"],
      families: ["Amal Bilal Samir", "Amal Dina", "Amal Rana"],
    });

    // One parent is here with another child, one is new.
    const lina = parent("Lina");
    await runTwice(withIds(`Z-4,Hadi,Older969,7,${lina}`));
    expect(
      await runTwice(
        withIds(
          `Z-4,Hadi,Older969,7,${lina}`,
          `Z-5,Mona,Younger969,3,${lina}`,
          `Z-5,Mona,Younger969,3,${parent("Karim")}`,
        ),
      ),
    ).toMatchObject({
      asked: [],
      students: ["Mona 3"],
      links: ["Karim-Mona", "Lina-Mona"],
      families: ["Karim Mona"],
    });

    // One ID, but another grade or name: asked. One student gets the last row's details.
    for (const [id, last, saved] of [
      ["Z-6", "Yara,Other969,6", "Yara 6"],
      ["Z-7", "Yasmin,Other969,5", "Yasmin 5"],
    ] as const) {
      const rows = withIds(
        `${id},Yara,Other969,5,${parent("Huda")}`,
        `${id},${last},${parent("Omar")}`,
      );
      expect(await code(office.imports.commit({ csv: rows, decisions: {} }))).toBe("BAD_REQUEST");
      expect(await importOnce(rows, { sameIdDifferentDetails: "skip" })).toMatchObject({
        asked: ["sameIdDifferentDetails"],
        students: [],
        links: [],
        families: [],
      });
      const child = saved.split(" ")[0]!;
      expect(await runTwice(rows, { sameIdDifferentDetails: "same" })).toMatchObject({
        asked: ["sameIdDifferentDetails"],
        students: [saved],
        links: [`Huda-${child}`, `Omar-${child}`],
        families: [
          [child, "Huda"],
          [child, "Omar"],
        ]
          .map((f) => f.sort().join(" "))
          .sort(),
      });
    }

    // The same name and grade with no ID: two children, or one with two homes. Only the office knows.
    const noId = (child: string) =>
      withIds(`,${child},Same969,5,${parent("Aya")}`, `,${child},Same969,5,${parent("Zaki")}`);
    expect(await runTwice(noId("Adam"), { sameNameNoId: "add" })).toMatchObject({
      asked: ["sameNameNoId"],
      students: ["Adam 5", "Adam 5"],
      links: ["Aya-Adam", "Zaki-Adam"],
      families: ["Adam Aya", "Adam Zaki"],
    });
    const adams = (await everything()).people.filter((p) => p.familyName === "Same969");
    const parents = (await everything()).links.filter((l) =>
      adams.some((a) => a.id === l.studentId),
    );
    expect(new Set(parents.map((l) => l.studentId)).size).toBe(2);
    expect(await runTwice(noId("Sami"), { sameNameNoId: "same" })).toMatchObject({
      asked: ["sameNameNoId"],
      students: ["Sami 5"],
      links: ["Aya-Sami", "Zaki-Sami"],
      families: ["Aya Sami", "Sami Zaki"],
    });
  });

  it("saves what the check shows for every order of rows with and without IDs", async () => {
    const spelled = ["Noor", "NOOR", "nOOR"];
    const ids = ["A", "B", ""];
    const orders = [2, 3].flatMap((size) =>
      Array.from({ length: ids.length ** size }, (_, n) =>
        Array.from({ length: size }, (__, i) => ids[Math.floor(n / ids.length ** i) % ids.length]!),
      ),
    );
    let file969 = 0;
    for (const order of orders)
      for (const answer of ["same", "add"] as const) {
        const surname = `Order${++file969}x970`;
        const at = `${order.map((id) => id || "-").join(" ")}, ${answer}`;
        const sheet = withIds(
          ...order.map(
            (id, i) =>
              `${id && `${surname}-${id}`},${spelled[i]},${surname},5,Parent${i},${surname}p${i},p${i}.${surname}@example.org,`,
          ),
        );
        // One ID is one student. A row without one is theirs if the office says so; of two IDs, neither.
        const named = [...new Set(order.filter(Boolean))];
        const child = order.map(
          (id, i) =>
            id || (answer === "add" ? `row ${i}` : named.length === 1 ? named[0]! : "none"),
        );
        const students = [...new Set(child)];
        const { check, people, newLinks } = await runTwice(sheet, { sameNameNoId: answer });

        const last = students.map((c) => child.lastIndexOf(c));
        const shown = (record: string) =>
          check.changes
            .filter((c) => c.record === record)
            .map((c) => `${c.line} ${c.name}`)
            .sort();
        const nameOf = new Map(people.map((p) => [p.id, p.givenName]));
        expect({
          at,
          students: shown("student"),
          saved: people
            .filter((p) => p.roles.includes("student"))
            .map((p) => p.givenName)
            .sort(),
          guardians: shown("guardian"),
          links: newLinks
            .map((l) => `${nameOf.get(l.guardianId)} ${nameOf.get(l.studentId)}`)
            .sort(),
        }).toEqual({
          at,
          // Each is saved, and shown, as the last of their rows has them.
          students: last.map((n) => `${n + 2} ${spelled[n]} ${surname}`).sort(),
          saved: last.map((n) => spelled[n]!).sort(),
          guardians: order.map((_, n) => `${n + 2} Parent${n} ${surname}p${n}`),
          // Every parent is linked to the child on their own row, and to nobody else.
          links: child.map((c, n) => `Parent${n} ${spelled[child.lastIndexOf(c)]}`).sort(),
        });
      }
  }, 60_000);

  it("asks who a child is when only a parent's name matches, and links no other child to that parent", async () => {
    const first = await runTwice(
      withIds(
        "AA,Ali,Hassan970,5,Lina,Rahman,lina-a@example.org,",
        "AB,Ali,Hassan970,5,Tariq,Nabil,tariq-b@example.org,",
      ),
    );
    expect(first.asked).toEqual([]);
    const sheet = withIds(
      ",Ali,Hassan970,5,Lina,Rahman,lina-c@example.org,",
      "AC,Layla,Hassan970,3,Lina,Rahman,lina-c@example.org,",
    );
    const linaA = first.people.find((p) => p.email === "lina-a@example.org")!.id;
    const ali = first.newLinks.find((l) => l.guardianId === linaA)!.studentId;
    const { asked, people, newLinks, check } = await runTwice(sheet, { possibleDuplicate: "same" });
    expect(asked).toEqual(["possibleDuplicate"]);
    const linaC = people.find((p) => p.email === "lina-c@example.org")!.id;
    const layla = people.find((p) => p.givenName === "Layla")!.id;
    expect(newLinks).toHaveLength(2);
    for (const studentId of [ali, layla])
      expect(newLinks).toContainEqual(expect.objectContaining({ guardianId: linaC, studentId }));
    expect(check.changes.filter((c) => c.record === "link")).toMatchObject([
      { name: "Lina Rahman", child: "Ali Hassan970", flag: "newLink" },
    ]);
    // Staff messages go to a child's whole family, so Layla isn't in lina-a's.
    const { members } = await everything();
    const family = (id: string) => members.filter((m) => m.personId === id).map((m) => m.familyId);
    expect(family(layla).filter((f) => family(linaA).includes(f))).toEqual([]);
  });

  it("saves the last row for a student already here, whichever ID or none it has", async () => {
    const office = await as(DEMO.office);
    const grades = async () =>
      (await everything()).people.filter((p) => p.familyName === "Jo970").map((p) => p.gradeLevel);
    const anne = "Anne,North970,anne970@example.org,";
    const ken = "Ken,West970,ken970@example.org,";
    await runTwice(withIds(`,Jo,Jo970,5,${anne}`));
    await runTwice(withIds(`Z-970,Jo,Jo970,5,${ken}`), { possibleDuplicate: "same" });
    await runTwice(withIds(`Y-970,Jo,Jo970,5,${ken}`), { possibleDuplicate: "same" });
    for (const [rows, grade] of [
      [[`Z-970,Jo,Jo970,6,${ken}`, `,Jo,Jo970,5,${anne}`], 5],
      [[`,Jo,Jo970,5,${anne}`, `Z-970,Jo,Jo970,6,${ken}`], 6],
      [[`Z-970,Jo,Jo970,7,${ken}`, `Y-970,Jo,Jo970,8,${ken}`], 8],
      [[`Y-970,Jo,Jo970,8,${ken}`, `Z-970,Jo,Jo970,7,${ken}`], 7],
    ] as const) {
      const check = await office.imports.preview({ csv: withIds(...rows), decisions: {} });
      await runTwice(withIds(...rows));
      expect(await grades()).toEqual([grade]);
      // Shown as saved, on the row that has it.
      const updates = check.changes.filter((c) => c.record === "student" && c.action === "update");
      expect(updates.map((c) => [c.line, c.gradeLevel])).toEqual(
        updates.length ? [[3, grade]] : [],
      );
    }
  });

  it("shows a new student on the row whose details are saved, in one family too", async () => {
    const { check, students } = await runTwice(
      withIds(
        "GG,Maya,Wolf970,5,Abe,Wolf970,a970@example.org,",
        "GG,Mya,Wolf970,6,Mary,Wolf970,a970@example.org,",
      ),
      { sameIdDifferentDetails: "same" },
    );
    expect(students).toEqual(["Mya 6"]);
    expect(check.changes.map((c) => [c.record, c.line, c.name])).toEqual([
      ["family", 2, "Wolf970 family"],
      ["student", 3, "Mya Wolf970"],
      ["guardian", 2, "Abe Wolf970"],
      ["guardian", 3, "Mary Wolf970"],
    ]);
  });

  it("brings no other child into a family here when only a new parent does", async () => {
    // Sara and Fadi share one address, so Fadi is added without it, and is found again.
    const home = await runTwice(
      withIds(
        "HA,Yusuf,Home970,5,Sara,Home970,home970@example.org,",
        "HA,Yusuf,Home970,5,Fadi,Home970,home970@example.org,",
      ),
    );
    expect(home.links).toEqual(["Fadi-Yusuf", "Sara-Yusuf"]);
    const { links, families } = await runTwice(
      withIds(
        "HA,Yusuf,Home970,5,Omar,Other970,omar970@example.org,",
        "HB,Idris,Home970,1,Omar,Other970,omar970@example.org,",
      ),
    );
    expect(links).toEqual(["Omar-Idris", "Omar-Yusuf"]);
    expect(families).toEqual(["Idris Omar Yusuf"]);
  });

  it("keeps a parent whose contact changed when the file has the child's ID, and lists who they gain", async () => {
    const maya = (contact: string) => `Maya,Homex970,${contact},`;
    const anne = (contact: string) => `KA,Anne,School970,5,${maya(contact)}`;
    await runTwice(
      withIds(anne("old970@example.org"), `KB,Bill,School970,2,${maya("old970@example.org")}`),
    );
    await runTwice(withIds("KD,Dan,Apart970,4,Rima,Apart970,rima970@example.org,"));
    const changes = (r: Awaited<ReturnType<typeof runTwice>>) =>
      r.check.changes.filter((c) => c.action !== "skip").map((c) => [c.record, c.name, c.child]);

    // Another address: still her, with the address she has here.
    const changed = await runTwice(withIds(anne("changed970@example.org")));
    expect(changes(changed)).toEqual([]);
    const mayas = async () =>
      (await everything()).people.filter((p) => p.familyName === "Homex970").map((p) => p.email);
    expect(await mayas()).toEqual(["old970@example.org"]);

    // A new sister joins her family, whichever row comes first.
    const sister = await runTwice(
      withIds(
        `KC,Cara,School970,1,${maya("changed970@example.org")}`,
        anne("changed970@example.org"),
      ),
    );
    expect(sister).toMatchObject({ students: ["Cara 1"], links: ["Maya-Cara"], families: [] });
    expect(sister.check.changes).toContainEqual(
      expect.objectContaining({ record: "guardian", name: "Maya Homex970", reason: "alreadyHere" }),
    );
    // A child here who isn't hers yet is listed as a new link.
    const dan = await runTwice(
      withIds(
        anne("changed970@example.org"),
        `KD,Dan,Apart970,4,${maya("changed970@example.org")}`,
      ),
    );
    expect(changes(dan)).toEqual([["link", "Maya Homex970", "Dan Apart970"]]);
    expect(await mayas()).toEqual(["old970@example.org"]);

    // Someone else's address, or two parents of that name: no guess, so a new parent is listed.
    const taken = await runTwice(withIds(anne("rima970@example.org")));
    expect(changes(taken)).toEqual([
      ["guardian", "Maya Homex970", undefined],
      ["link", "Maya Homex970", "Anne School970"],
    ]);
    const unsure = await runTwice(withIds(anne("third970@example.org")));
    expect(changes(unsure)).toEqual(changes(taken));
  });

  it("links nobody through a row left out", async () => {
    const result = await importOnce(
      withIds(
        "V1,Alice,Bridge970,4,Mary,West970,mwest970@example.org,",
        "V2,Bob,Bridge970,6,John,East970,,8135550188",
        "V3,Kai,Other970,6,John,East970,mwest970@example.org,8135550188",
        "V3,Leo,Other970,5,Fran,Lake970,fother970@example.org,",
      ),
      { sameIdDifferentDetails: "skip" },
    );
    expect(result).toMatchObject({
      students: ["Alice 4", "Bob 6"],
      links: ["John-Bob", "Mary-Alice"],
      families: ["Alice Mary", "Bob John"],
    });
  });

  it("asks again when leaving rows out changes a question, and links only as the last answers say", async () => {
    const office = await as(DEMO.office);
    for (const [last, links] of [
      ["same", ["Emma-Ali", "Sam-Ali", "Will-Ali"]],
      ["add", ["Emma-Ali", "Sam-Ali", "Will-Ali"]],
    ] as const) {
      const at = `${last}x970`;
      const sheet = withIds(
        `,Ali,Twins${at},4,Sam,A${at},a1${at}@example.org,`,
        `,Ali,Twins${at},4,Emma,B${at},a2${at}@example.org,`,
        `T1${at},Ali,Twins${at},4,Will,C${at},a3${at}@example.org,`,
        `T2${at},Ali,Twins${at},4,John,D${at},a4${at}@example.org,`,
        `T2${at},Bo,Other${at},5,Joy,E${at},a5${at}@example.org,`,
      );
      const first = (await office.imports.preview({ csv: sheet, decisions: {} })).uncertain;
      expect(first.map((u) => [u.kind, u.lines])).toEqual([
        ["sameIdDifferentDetails", [5, 6]],
        ["sameNameNoId", [2, 3]],
      ]);
      const answers = { [first[0]!.id]: "skip" as const, [first[1]!.id]: "same" as const };
      const check = await office.imports.preview({ csv: sheet, decisions: answers });
      const open = check.uncertain.filter((u) => !(u.id in answers));
      expect(open.map((u) => [u.kind, u.lines])).toEqual([["sameNameNoId", [2, 3, 4]]]);
      expect(check.changes).toEqual([]);
      const before = await everything();
      expect(await code(office.imports.commit({ csv: sheet, decisions: answers }))).toBe(
        "BAD_REQUEST",
      );
      expect(await everything()).toEqual(before);

      const decisions = { ...answers, [open[0]!.id]: last };
      const report = await office.imports.commit({ csv: sheet, decisions });
      const after = await everything();
      const name = (id: string) => after.people.find((p) => p.id === id)!.givenName;
      const added = after.links.filter((l) => !before.links.some((o) => o.id === l.id));
      expect(added.map((l) => `${name(l.guardianId)}-${name(l.studentId)}`).sort()).toEqual(links);
      const children = last === "same" ? 1 : 3;
      expect(new Set(added.map((l) => l.studentId)).size).toBe(children);
      expect(report).toMatchObject({ studentsAdded: children, guardiansAdded: 3 });
    }
  });

  it("names the accounts that end up linked, whatever name the file has for them", async () => {
    const t = index.schoolSchema;
    const office = await as(DEMO.office);
    const file = (...rows: string[]) =>
      [`student_id,${IMPORT_COLUMNS.join(",")}`, ...rows].join("\n");
    const links = async () => {
      const people = await schoolDb.select().from(t.person);
      const names = new Map(people.map((p) => [p.id, `${p.givenName} ${p.familyName}`]));
      const rows = await schoolDb.select().from(t.guardianship);
      return new Map(
        rows.map((l) => [l.id, [names.get(l.guardianId), names.get(l.studentId)] as const]),
      );
    };
    const run = async (sheet: string) => {
      const { uncertain } = await office.imports.preview({ csv: sheet, decisions: {} });
      const decisions = Object.fromEntries(uncertain.map((u) => [u.id, "add" as const]));
      const check = await office.imports.preview({ csv: sheet, decisions });
      const before = await links();
      await office.imports.commit({ csv: sheet, decisions });
      const added = [...(await links())].filter(([id]) => !before.has(id)).map(([, pair]) => pair);
      const listed = check.changes.filter((c) => c.record === "link").map((c) => [c.name, c.child]);
      expect(listed).toEqual(added);
      return added;
    };
    const anne = "Anne,North,anne968@example.org,";
    await office.imports.commit({
      decisions: {},
      csv: file(
        `N-A,Jo,North,4,${anne}`,
        `N-B,Beth,North,4,${anne}`,
        "N-C,Cara,North,2,Mark,South,mark968@example.org,",
        "N-D,Dana,West,2,Mark,West,west968@example.org,",
      ),
    });
    // Ordinary: the file has the names already here.
    expect(await run(file("N-D,Dana,West,2,Mark,South,mark968@example.org,"))).toEqual([
      ["Mark South", "Dana West"],
    ]);
    // The row says West, but the email is Mark South's.
    expect(await run(file("N-B,Beth,North,4,Mark,West,mark968@example.org,"))).toEqual([
      ["Mark South", "Beth North"],
    ]);
    // A later row, in another family, renames the child.
    expect(
      await run(
        file("N-A,Beth,North,4,Mark,South,mark968@example.org,", `N-A,Joseph,North,4,${anne}`),
      ),
    ).toEqual([["Mark South", "Joseph North"]]);
  });

  it("saves the value the check shows when a child's rows disagree, as one update", async () => {
    const t = index.schoolSchema;
    const office = await as(DEMO.office);
    const row = (grade: number, home: number) =>
      `R968,Jo,Rowland,${grade},Parent${home},House${home},house${home}.968@example.org,`;
    const file = (...rows: string[]) =>
      [`student_id,${IMPORT_COLUMNS.join(",")}`, ...rows].join("\n");
    await office.imports.commit({ csv: file(row(4, 1)), decisions: {} });
    // One home at a time, so the child is one person with three parents.
    for (const home of [2, 3])
      await office.imports.commit({ csv: file(row(4, home)), decisions: {} });
    for (const [grades, saved] of [
      [[5, 6, 5], 5],
      [[7, 8], 8],
    ] as const) {
      const rows = file(...grades.map((g, i) => row(g, i + 1)));
      const check = await office.imports.preview({ csv: rows, decisions: {} });
      expect(check.changes.filter((c) => c.action !== "skip")).toEqual([
        expect.objectContaining({ record: "student", action: "update", gradeLevel: saved }),
      ]);
      expect(await office.imports.commit({ csv: rows, decisions: {} })).toMatchObject({
        studentsAdded: 0,
        studentsUpdated: 1,
        linksAdded: 0,
      });
      const jo = await schoolDb.select().from(t.person).where(eq(t.person.familyName, "Rowland"));
      expect(jo.map((p) => p.gradeLevel)).toEqual([saved]);
    }
  });

  it("lists a teacher who becomes a parent of a new child, and gives only them the role", async () => {
    const t = index.schoolSchema;
    const office = await as(DEMO.office);
    const people = () => schoolDb.select().from(t.person).orderBy(t.person.id);
    const before = await people();
    const teacher = before.find((p) => p.email && String(p.roles) === "teacher")!;
    const file = [
      `student_id,${IMPORT_COLUMNS.join(",")}`,
      `T-ROLE-968,Jan,Examplechild,5,${teacher.givenName},${teacher.familyName},${teacher.email},`,
    ].join("\n");
    const check = await office.imports.preview({ csv: file, decisions: {} });
    expect(check.changes.map((c) => [c.record, c.action, c.name, c.reason])).toEqual([
      ["family", "create", `${teacher.familyName} family`, undefined],
      ["student", "create", "Jan Examplechild", undefined],
      ["guardian", "update", `${teacher.givenName} ${teacher.familyName}`, "becomesParent"],
    ]);
    await office.imports.commit({ csv: file, decisions: {} });
    const here = new Map(before.map((p) => [p.id, p]));
    const now = await people();
    expect(now.filter((p) => !here.has(p.id)).map((p) => p.givenName)).toEqual(["Jan"]);
    expect(
      now
        .filter((p) => here.has(p.id) && String(p.roles) !== String(here.get(p.id)!.roles))
        .map((p) => [p.id, p.roles]),
    ).toEqual([[teacher.id, ["teacher", "parent"]]]);
    const again = await office.imports.preview({ csv: file, decisions: {} });
    expect(again.changes.filter((c) => c.action !== "skip")).toEqual([]);
  });

  it("reads a file with its own column names through the mapping", async () => {
    const office = await as(DEMO.office);
    const file =
      "First,Last,Grade,Parent first,Parent last,Email,Phone\nNadia,عيسى,6,Reem,عيسى,reem.e@example.org,";
    const fields = ["First", "Last", "Grade", "Parent first", "Parent last", "Email", "Phone"];
    const mapping = Object.fromEntries(IMPORT_COLUMNS.map((c, i) => [c, fields[i]!]));
    expect((await office.imports.preview({ csv: file })).problems[0]?.code).toBe("missingColumns");
    const preview = await office.imports.preview({ csv: file, mapping });
    expect(preview.rows).toMatchObject([{ student: { givenName: "Nadia", familyName: "عيسى" } }]);
  });

  it("imports staff, classes, enrolment and grades, all re-runnable, grades for the principal only", async () => {
    const t = index.schoolSchema;
    const csv2 = (header: string, ...rows: string[]) => [header, ...rows].join("\n");
    const office = await as(DEMO.office);
    const staff = csv2(
      "staff_id,given_name,family_name,email,phone,title",
      "T-70,Hiba,الخطيب,hiba.k@example.org,,",
    );
    expect(
      await office.imports.commitRecords({ kind: "staff", csv: staff, fileName: "staff.csv" }),
    ).toMatchObject({ created: 1 });
    // New staff come with no role (issue 284): the principal gives the teacher role before they teach.
    const head = await as(DEMO.principal);
    const newcomer = (await head.core.permissions()).staff.find(
      (p) => p.email === "hiba.k@example.org",
    );
    expect(newcomer?.roles).toEqual([]);
    await head.core.setTeacher({ personId: newcomer!.id, teacher: true });
    const sections = csv2(
      "section_id,course_name,subject,grade_level,room,days,starts_at,ends_at,teacher_email",
      "ART7,Art 7,Art,7,3,Tue Thu,13:00,13:50,hiba.k@example.org",
    );
    expect(await office.imports.commitRecords({ kind: "sections", csv: sections })).toMatchObject({
      created: 1,
    });
    const [hiba] = await schoolDb
      .select()
      .from(t.person)
      .where(eq(t.person.email, "hiba.k@example.org"));
    expect(hiba).toMatchObject({ roles: ["teacher"], familyName: "الخطيب" });

    await office.imports.commit({
      csv: [
        `student_id,${IMPORT_COLUMNS.join(",")}`,
        "ST-71,Karim,Aziz,7,Rana,Aziz,rana.a@example.org,",
      ].join("\n"),
      decisions: {},
    });
    // An existing class with categories, found by its own ID.
    const [category] = await schoolDb.select().from(t.category).limit(1);
    const enrol = csv2(
      "section_id,student_id,starts_on",
      `${category!.sectionId},ST-71,`,
      "ART7,ST-71,",
    );
    expect(await office.imports.commitRecords({ kind: "enrolment", csv: enrol })).toMatchObject({
      created: 2,
    });

    const grades = csv2(
      "section_id,student_id,assignment_id,assignment_title,category,points_possible,due_date,score,comment",
      `${category!.sectionId},ST-71,old-hw,Old homework,${category!.name},10,2026-12-01,9,`,
    );
    expect(await code(office.imports.commitRecords({ kind: "grades", csv: grades }))).toBe(
      "FORBIDDEN",
    );
    const principal = await as(DEMO.principal);
    expect(await principal.imports.commitRecords({ kind: "grades", csv: grades })).toMatchObject({
      created: 2,
    });
    const [item] = await schoolDb
      .select()
      .from(t.lineItem)
      .where(eq(t.lineItem.title, "Old homework"));
    expect(item).toMatchObject({ source: "import", pointsPossible: 10 });
    const results = await schoolDb.select().from(t.result).where(eq(t.result.lineItemId, item!.id));
    expect(results).toMatchObject([{ score: 9, status: "graded" }]);
    // Each imported result keeps its source and score, even after a teacher changes it.
    const changed = await principal.gradebook.setResult({
      lineItemId: item!.id,
      studentId: results[0]!.studentId,
      score: 7,
    });
    expect(changed).toMatchObject({ score: 7, imported: { source: "csv", score: 9 } });
    const kept = await principal.imports.previewRecords({ kind: "grades", csv: grades });
    expect(kept.changes.at(-1)).toMatchObject({ action: "skip", reason: "editedHere" });

    // Every file again: nothing new.
    for (const [kind, file] of [
      ["staff", staff],
      ["sections", sections],
      ["enrolment", enrol],
    ] as const)
      expect(await office.imports.commitRecords({ kind, csv: file })).toMatchObject({
        created: 0,
        updated: 0,
      });
    expect(await principal.imports.commitRecords({ kind: "grades", csv: grades })).toMatchObject({
      created: 0,
      updated: 0,
    });

    const [entry] = await schoolDb
      .select()
      .from(t.auditEntry)
      .where(eq(t.auditEntry.action, "records.imported"))
      .orderBy(desc(t.auditEntry.at))
      .limit(1);
    expect(entry).toMatchObject({
      actorId: DEMO.principal,
      details: { kind: "grades", source: "csv" },
    });
  });

  it("flags someone edited in school-os since their last import, until the next import", async () => {
    const t = index.schoolSchema;
    const office = await as(DEMO.office);
    const staff = (title: string) =>
      `staff_id,given_name,family_name,email,phone,title\nT-85,Bilal,حداد,bilal.h@example.org,,${title}`;
    await office.imports.commitRecords({ kind: "staff", csv: staff("Teacher") });
    const flagOf = async (title: string) =>
      (await office.imports.previewRecords({ kind: "staff", csv: staff(title) })).changes[0]?.flag;
    expect(await flagOf("Head of maths")).toBeUndefined();

    const [bilal] = await schoolDb
      .select()
      .from(t.person)
      .where(eq(t.person.email, "bilal.h@example.org"));
    // A language change is not an edit of anything the import writes.
    await (await as(bilal!.id)).core.setLanguage({ language: "ar" });
    expect(await flagOf("Head of maths")).toBeUndefined();
    // No server path edits a person's imported fields yet; one that does sets updated_at, as here.
    await schoolDb
      .update(t.person)
      .set({ updatedAt: sql`now()` })
      .where(eq(t.person.id, bilal!.id));
    expect(await flagOf("Head of maths")).toBe("editedSinceImport");

    await office.imports.commitRecords({ kind: "staff", csv: staff("Head of maths") });
    expect(await flagOf("Head of science")).toBeUndefined();
  });

  it("imports a closed grading period's grades read-only, and the gradebook refuses to change them", async () => {
    const t = index.schoolSchema;
    const [category] = await schoolDb.select().from(t.category).limit(1);
    const [member] = await schoolDb
      .select()
      .from(t.sectionMember)
      .where(
        and(
          eq(t.sectionMember.sectionId, category!.sectionId),
          eq(t.sectionMember.kind, "student"),
        ),
      )
      .limit(1);
    await schoolDb
      .insert(t.importRef)
      .values({
        schoolId: category!.schoolId,
        kind: "person",
        source: "csv",
        sourceId: "ST-90",
        recordId: member!.personId,
      })
      .onConflictDoNothing();
    await schoolDb
      .insert(t.importRef)
      .values({
        schoolId: category!.schoolId,
        kind: "section",
        source: "csv",
        sourceId: "SEC-90",
        recordId: category!.sectionId,
      })
      .onConflictDoNothing();
    // Quarter 1 ended on 2026-10-23.
    const grades = [
      "section_id,student_id,assignment_id,assignment_title,category,points_possible,due_date,score,comment",
      `SEC-90,ST-90,q1-hw,Quarter 1 homework,${category!.name},10,2026-10-01,7,`,
    ].join("\n");
    const principal = await as(DEMO.principal);
    const preview = await principal.imports.previewRecords({ kind: "grades", csv: grades });
    expect(preview.changes.find((c) => c.record === "result")?.flag).toBe("closedPeriod");
    await principal.imports.commitRecords({ kind: "grades", csv: grades });

    const [item] = await schoolDb
      .select()
      .from(t.lineItem)
      .where(eq(t.lineItem.title, "Quarter 1 homework"));
    const studentId = member!.personId;
    const [result] = await schoolDb
      .select()
      .from(t.result)
      .where(eq(t.result.lineItemId, item!.id));
    expect(result).toMatchObject({ score: 7 });

    // Once no one may change closed grades, a re-run with a new score and new points leaves them.
    await principal.gradebook.setClosedGrades({ scores: "noOne" });
    onTestFinished(async () => {
      await principal.gradebook.setClosedGrades({ scores: "chosen" });
    });
    expect(
      await code(principal.gradebook.setResult({ lineItemId: item!.id, studentId, score: 10 })),
    ).toBe("FORBIDDEN");
    const changed = grades.replace(",10,2026-10-01,7,", ",20,2026-10-01,3,");
    const again = await principal.imports.commitRecords({ kind: "grades", csv: changed });
    expect(again.rowsSkipped).toMatchObject([
      { line: 2, code: "readOnly", detail: "Quarter 1 homework" },
    ]);
    const [kept] = await schoolDb.select().from(t.result).where(eq(t.result.lineItemId, item!.id));
    expect(kept).toMatchObject({ score: 7 });
    const draft = {
      id: item!.id,
      sectionId: SectionId.parse(item!.sectionId),
      categoryId: item!.categoryId,
      title: item!.title,
      kind: item!.kind,
      description: "",
      dueAt: item!.dueAt,
      submission: "none" as const,
      attachments: [],
      assignedAt: null,
    };
    expect(await code(principal.assignments.save({ ...draft, pointsPossible: 20 }))).toBe(
      "FORBIDDEN",
    );
    // Moving the due date into an open period first can't unlock them.
    const open = "2026-11-02T08:00:00";
    expect(
      await code(principal.assignments.save({ ...draft, dueAt: open, pointsPossible: 10 })),
    ).toBe("FORBIDDEN");
    const [same] = await schoolDb.select().from(t.lineItem).where(eq(t.lineItem.id, item!.id));
    expect(same).toMatchObject({ pointsPossible: 10, gradingPeriodId: item!.gradingPeriodId });
    // Nor can an open period's line item change its points on its way into a closed one.
    const { id: _closed, ...fresh } = draft;
    const added = await principal.assignments.save({ ...fresh, dueAt: open, pointsPossible: 10 });
    expect(
      await code(
        principal.assignments.save({ ...fresh, id: added.lineItem.id, pointsPossible: 20 }),
      ),
    ).toBe("FORBIDDEN");
  });

  it("applies a file's grades in order: the same cell twice keeps the last score and audits both", async () => {
    const t = index.schoolSchema;
    const [category] = await schoolDb.select().from(t.category).limit(1);
    const [member] = await schoolDb
      .select()
      .from(t.sectionMember)
      .where(
        and(
          eq(t.sectionMember.sectionId, category!.sectionId),
          eq(t.sectionMember.kind, "student"),
        ),
      )
      .limit(1);
    await schoolDb
      .insert(t.importRef)
      .values({
        schoolId: category!.schoolId,
        kind: "person",
        source: "csv",
        sourceId: "ST-92",
        recordId: member!.personId,
      })
      .onConflictDoNothing();
    const row = (score: number) =>
      `${category!.sectionId},ST-92,twice,Graded twice,${category!.name},10,2026-12-01,${score},`;
    await (
      await as(DEMO.principal)
    ).imports.commitRecords({
      kind: "grades",
      csv: [
        "section_id,student_id,assignment_id,assignment_title,category,points_possible,due_date,score,comment",
        row(4),
        row(6),
      ].join("\n"),
    });
    const [item] = await schoolDb
      .select()
      .from(t.lineItem)
      .where(eq(t.lineItem.title, "Graded twice"));
    const results = await schoolDb.select().from(t.result).where(eq(t.result.lineItemId, item!.id));
    expect(results).toMatchObject([{ score: 6, importedScore: 6, importSource: "csv" }]);
    const changes = await schoolDb
      .select()
      .from(t.auditEntry)
      .where(
        and(
          eq(t.auditEntry.action, "grade.changed"),
          sql`${t.auditEntry.details}->>'assignmentId' = ${item!.id}`,
        ),
      )
      .orderBy(t.auditEntry.at);
    // In file order, so the log reads as it happened.
    expect(changes.map((c) => c.details)).toMatchObject([
      { before: null, after: 4 },
      { before: 4, after: 6 },
    ]);
  });

  it("saves thousands of grades without filling PostgreSQL's lock table, or holding up another grade", async () => {
    const t = index.schoolSchema;
    const { grade, gradeMany } = await import("./gradebook.ts");
    const [item] = await schoolDb.select().from(t.lineItem).limit(1);
    const students = await schoolDb
      .select({ id: t.person.id })
      .from(t.person)
      .where(sql`'student' = any(${t.person.roles})`)
      .limit(50);
    const items = Array.from({ length: 60 }, (_, i) => ({ ...item!, id: `many-${i}` }));
    const grades = items.flatMap((i) =>
      students.map((s) => ({ lineItemId: i.id, studentId: s.id, edit: { score: 1 } })),
    );
    expect(grades.length).toBeGreaterThan(2000);
    await expect(
      schoolDb.transaction(async (tx) => {
        await tx.insert(t.lineItem).values(items);
        await gradeMany(
          tx,
          {
            schoolId: item!.schoolId,
            grader: {
              id: DEMO.principal,
              stillGrades: async () => {},
              mayChangeClosed: async () => true,
            },
            importedFrom: "csv",
          },
          grades,
        );
        const { rows } = await tx.execute<{ locks: number }>(
          sql`select count(*)::int as locks from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()`,
        );
        expect(rows[0]!.locks).toBeLessThan(10);
        // Someone else grades other work while the import is still saving.
        await schoolDb.transaction(async (other) => {
          await other.execute(sql`set local lock_timeout = '2s'`);
          const edits = students.map(({ id }) => id).slice(0, 5);
          for (const studentId of edits) {
            await grade(other, {
              grader: {
                id: DEMO.principal,
                stillGrades: async () => {},
                mayChangeClosed: async () => true,
              },
              item: item!,
              studentId,
              edit: { score: 1 },
            });
          }
        });
        throw new Error("undo");
      }),
    ).rejects.toThrow("undo");
  });

  it("audits two first grades for one student at the same moment as one after the other", async () => {
    const t = index.schoolSchema;
    const { grade } = await import("./gradebook.ts");
    const [item] = await schoolDb.select().from(t.lineItem).limit(1);
    const [student] = await schoolDb
      .select({ id: t.person.id })
      .from(t.person)
      .where(sql`'student' = any(${t.person.roles})`)
      .limit(1);
    const raced = { ...item!, id: "raced" };
    await schoolDb.insert(t.lineItem).values(raced);
    const scores = [3, 4, 5, 6];
    await Promise.all(
      scores.map((score) =>
        grade(schoolDb, {
          grader: {
            id: DEMO.principal,
            stillGrades: async () => {},
            mayChangeClosed: async () => true,
          },
          item: raced,
          studentId: student!.id,
          edit: { score },
        }),
      ),
    );
    const log = await schoolDb
      .select({ details: t.auditEntry.details })
      .from(t.auditEntry)
      .where(sql`${t.auditEntry.details}->>'assignmentId' = 'raced'`);
    const [saved] = await schoolDb.select().from(t.result).where(eq(t.result.lineItemId, "raced"));
    expect(log).toHaveLength(4);
    expect(new Set(log.map((e) => e.details["after"]))).toEqual(new Set(scores));
    // Each entry starts from the score another one left, and only the first from none.
    expect(new Set([...log.map((e) => e.details["before"]), saved!.score])).toEqual(
      new Set([null, ...scores]),
    );
  });

  it("adds the first of two staff rows sharing an email and leaves out the second", async () => {
    const office = await as(DEMO.office);
    const staff =
      "staff_id,given_name,family_name,email\nT-80,Sara,One,same.s@example.org\nT-81,Sara,Two,same.s@example.org";
    expect(await office.imports.commitRecords({ kind: "staff", csv: staff })).toMatchObject({
      created: 1,
      rowsSkipped: [{ line: 3, code: "emailTaken", detail: "same.s@example.org" }],
    });
  });

  it("refuses a file over 20 MB", async () => {
    const office = await as(DEMO.office);
    const huge = IMPORT_COLUMNS.join(",") + "\n" + "x".repeat(20 * 1024 * 1024);
    expect(await code(office.imports.preview({ csv: huge }))).not.toBe("ok");
  });

  it("adds people once when the same import is sent twice at the same moment", async () => {
    const t = index.schoolSchema;
    const file = [
      IMPORT_COLUMNS.join(","),
      "Zephyrine,Quillfeather,2,Lina,Quillfeather,lina.q@example.org,",
    ].join("\n");
    const office = await as(DEMO.office);
    const results = await Promise.all([
      code(office.imports.commit({ csv: file, decisions: {} })),
      code(office.imports.commit({ csv: file, decisions: {} })),
    ]);
    // The second waits for the first, then finds everyone already here.
    expect(results).toEqual(["ok", "ok"]);
    expect(
      await schoolDb.select().from(t.person).where(eq(t.person.email, "lina.q@example.org")),
    ).toHaveLength(1);
  });

  it("imports a teacher's own Classroom class, creating no one; the principal's run adds people", async () => {
    const t = index.schoolSchema;
    const [mine] = await schoolDb
      .select({ id: t.sectionMember.sectionId })
      .from(t.sectionMember)
      .where(and(eq(t.sectionMember.personId, DEMO.teacher), eq(t.sectionMember.kind, "teacher")));
    const [theirs] = await schoolDb
      .select({ id: t.sectionMember.sectionId })
      .from(t.sectionMember)
      .where(and(ne(t.sectionMember.personId, DEMO.teacher), eq(t.sectionMember.kind, "teacher")));
    const sectionId = SectionId.parse(mine!.id);
    const input = { courseId: `gc-${sectionId}`, sectionId };
    const teacher = await as(DEMO.teacher);

    const courses = await teacher.imports.classroomCourses();
    expect(courses.kind === "ok" && courses.courses.map((c) => c.id)).toContain(input.courseId);
    const preview = await teacher.imports.previewClassroom(input);
    if (preview.kind !== "ok") throw new Error(preview.kind);
    expect(preview.preview.unmatchedStudents.map((s) => s.name)).toEqual(["Zayd Rahman"]);
    expect(preview.preview.createsPeople).toBe(false);
    expect(await code(teacher.imports.commitClassroom(input))).toBe("BAD_REQUEST");

    // Office never imports grades; a teacher only into their own section; the principal anywhere.
    expect(await code((await as(DEMO.office)).imports.previewClassroom(input))).toBe("FORBIDDEN");
    const other = SectionId.parse(theirs!.id);
    expect(
      await code(teacher.imports.previewClassroom({ courseId: `gc-${other}`, sectionId: other })),
    ).toBe("FORBIDDEN");
    expect((await (await as(DEMO.principal)).imports.previewClassroom(input)).kind).toBe("ok");

    const decisions: ClassroomDecisions = [
      { kind: "student", userId: `gu-new-${sectionId}`, choice: "create" },
      { kind: "skipCategory", categoryId: "gk-projects" },
    ];
    // Only the office or a principal creates people (issue 284): the teacher's "create" adds no one.
    const done = await teacher.imports.commitClassroom({ ...input, decisions });
    if (done.kind !== "ok") throw new Error(done.kind);
    expect(await schoolDb.select().from(t.person).where(eq(t.person.givenName, "Zayd"))).toEqual(
      [],
    );
    const [teacherRun] = await schoolDb
      .select()
      .from(t.auditEntry)
      .where(eq(t.auditEntry.action, "records.imported"))
      .orderBy(desc(t.auditEntry.at))
      .limit(1);
    expect(teacherRun).toMatchObject({ actorId: DEMO.teacher, subjectId: sectionId });

    const principal = await as(DEMO.principal);
    const added = await principal.imports.commitClassroom({ ...input, decisions });
    if (added.kind !== "ok") throw new Error(added.kind);
    const [zayd] = await schoolDb.select().from(t.person).where(eq(t.person.givenName, "Zayd"));
    expect(zayd).toMatchObject({ roles: ["student"], familyName: "Rahman" });
    const graded = await schoolDb
      .select()
      .from(t.result)
      .where(and(eq(t.result.studentId, zayd!.id), eq(t.result.importSource, "classroom")));
    expect(graded).toHaveLength(2);
    const [entry] = await schoolDb
      .select()
      .from(t.auditEntry)
      .where(eq(t.auditEntry.action, "records.imported"))
      .orderBy(desc(t.auditEntry.at))
      .limit(1);
    expect(entry).toMatchObject({
      actorId: DEMO.principal,
      subjectId: sectionId,
      details: { source: "classroom", courseId: input.courseId },
    });

    // A re-run changes nothing.
    const again = await principal.imports.commitClassroom({ ...input, decisions });
    expect(again).toMatchObject({ kind: "ok", report: { created: 0, updated: 0 } });
  });

  it("names a Classroom problem and imports nothing when Classroom can't be read whole", async () => {
    const { classroomForTests } = await import("./classroom.ts");
    const { ClassroomError } = await import("@school-os/contract");
    const t = index.schoolSchema;
    const [mine] = await schoolDb
      .select({ id: t.sectionMember.sectionId })
      .from(t.sectionMember)
      .where(and(eq(t.sectionMember.personId, DEMO.teacher), eq(t.sectionMember.kind, "teacher")));
    const sectionId = SectionId.parse(mine!.id);
    const before = await schoolDb.select().from(t.lineItem);
    const teacher = await as(DEMO.teacher);
    try {
      for (const problem of [
        {
          kind: "missingScopes" as const,
          missing: ["https://www.googleapis.com/auth/classroom.rosters.readonly"],
        },
        { kind: "expired" as const },
        { kind: "readFailed" as const },
      ]) {
        classroomForTests.source = () => ({
          courses: () => Promise.reject(new ClassroomError(problem)),
          read: () => Promise.reject(new ClassroomError(problem)),
        });
        expect(await teacher.imports.classroomCourses()).toEqual({ kind: "problem", problem });
        expect(
          await teacher.imports.commitClassroom({ courseId: "gc-x", sectionId, decisions: [] }),
        ).toEqual({ kind: "problem", problem });
      }
    } finally {
      classroomForTests.source = undefined;
    }
    expect(await schoolDb.select().from(t.lineItem)).toHaveLength(before.length);
  });
});
