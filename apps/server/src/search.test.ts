// Palette search (issue 476) on PostgreSQL: set CONTROL_DATABASE_URL (CI does). Each person
// finds exactly the students and classes the older procedures already show them (me, sections,
// roster), and no one else (docs/privacy.md). The name matching is tested in search-key.test.ts.
import { ORPCError } from "@orpc/client";
import {
  type ApiClient,
  hasRole,
  searchKey,
  type Person,
  type PersonId,
} from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

describePostgres("palette search on PostgreSQL", () => {
  let as: (personId?: string) => ApiClient;
  let index: typeof import("./db/index.ts");
  const dbs = suiteDatabases("search");
  let students: Person[];
  let courseNames: string[];

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    const { app } = await import("./app.ts");
    const { seed } = await import("./db/seed.ts");
    const data = await seed({ hostname: "localhost", databaseUrl: dbs.url("school") });
    as = serverAs(() => app);
    students = data.people.filter((p) => hasRole(p, "student"));
    courseNames = [...new Set(data.sections.map((s) => s.courseName))];
  }, 120_000);
  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const search = (who: string, query: string) => as(who).core.search({ query });
  it("folds supported spellings the same way in ranking and in the database indexes", async () => {
    const p = index.schoolSchema.person;
    const db = index.schoolDb(dbs.url("school"));
    const values = [
      "  José ÉMILE  ",
      "مُحَمَّد",
      "مـحـمد",
      "أحمد",
      "آحمد",
      "إحمد",
      "ٱحمد",
      "فَاطِمَة",
      " الصفّ  ٨",
      "أَلِف\t ياء",
      "سارة Mansour",
      "حسن ٩",
    ];
    const [result] = await db
      .select({
        keys: sql<
          string[]
        >`array(select search_norm(value) from jsonb_array_elements_text(${JSON.stringify(values)}::jsonb))`,
      })
      .from(p)
      .limit(1);
    expect(result?.keys).toEqual(values.map(searchKey));
  });
  const ids = (found: { id: string }[]) => found.map((f) => f.id).toSorted();

  /** Every student found by searching each student's full name, and every class by each class name. */
  async function everythingFound(who: string) {
    const people = new Set<string>();
    const classes = new Set<string>();
    for (const s of students) {
      for (const r of await search(who, `${s.givenName} ${s.familyName}`))
        (r.kind === "student" ? people : classes).add(r.id);
    }
    for (const name of courseNames) {
      for (const r of await search(who, name)) (r.kind === "student" ? people : classes).add(r.id);
    }
    return { people: [...people].toSorted(), classes: [...classes].toSorted() };
  }

  /** What the person sees already: their own children or self, and their classes' rosters. */
  async function alreadySeen(who: string) {
    const api = as(who);
    const me = await api.core.me();
    const staff = hasRole(me.person, "teacher") || hasRole(me.person, "admin");
    const sections = staff ? await api.core.sections({}) : [];
    const rosters = await Promise.all(
      sections.map((s) => api.core.roster({ sectionId: s.id }).catch(() => [])),
    );
    return {
      people: [...new Set([...me.students, ...rosters.flat()].map((p) => p.id))].toSorted(),
      classes: sections.map((s) => s.id).toSorted(),
    };
  }

  it.each([
    ["principal", DEMO.principal],
    ["office", DEMO.office],
    ["teacher", DEMO.teacher],
    ["teacher who is also a parent", DEMO.teacherParent],
    ["teaching assistant", DEMO.assistant],
    ["parent", DEMO.parent],
  ])("a %s finds exactly the students and classes they already see", async (_, who) => {
    const seen = await alreadySeen(who);
    expect(seen.people.length).toBeGreaterThan(0);
    expect(await everythingFound(who)).toEqual(seen);
  });

  it("only finds approved names and rechecks access even for a recent record", async () => {
    const principal = as(DEMO.principal).core;
    const teacher = as(DEMO.teacher).core;
    const course = (await teacher.sections({})).find((s) => s.courseName === "Geometry")!;
    const target = { kind: "section", id: course.id } as const;
    const name = "Emerald circle";
    await expect(teacher.changeName({ kind: "add", target, name })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const { id } = await principal.changeName({ kind: "suggest", target, name });
    const absent = { kind: "NOT_FOUND", items: [], next: "refine" };
    expect(await teacher.find({ query: name })).toEqual(absent);
    expect(await principal.names(target)).toEqual([{ id, name, approved: false }]);
    await principal.changeName({ kind: "approve", id });
    const result = await teacher.find({ query: "type:class " + name, includeMap: true });
    expect(result).toMatchObject({
      map: expect.arrayContaining([expect.objectContaining({ kind: "section", names: [name] })]),
    });
    expect(result.items[0]).toMatchObject({ id: course.id, title: course.courseName });
    expect(await teacher.answer({ query: "Who teaches the " + name + "?" })).toMatchObject({
      kind: "FOUND",
      items: [{ id: course.id, answer: { kind: "teachers", names: [expect.any(String)] } }],
    });
    expect(
      await as(DEMO.parent).core.find({
        query: name,
        includeMap: true,
        recent: [{ kind: "class", id: course.id }],
      }),
    ).toEqual(absent);
    const recent = [{ kind: "class", id: course.id }] as const;
    expect((await teacher.find({ query: "", recent: [...recent] })).items.map((r) => r.id)).toEqual(
      [course.id],
    );
    expect(await as(DEMO.parent).core.find({ query: "", recent: [...recent] })).toEqual(absent);
    expect(await principal.find({ query: "" })).toEqual(absent);
    await principal.changeName({ kind: "revoke", id });
    expect(await teacher.find({ query: name, recent: [{ kind: "class", id: course.id }] })).toEqual(
      absent,
    );
    const table = index.schoolSchema.auditEntry;
    expect(
      await index.schoolDb(dbs.url("school")).select().from(table).where(eq(table.subjectId, id)),
    ).toHaveLength(3);
  });

  it("joins an approved cohort name to the live teaching assignment", async () => {
    const head = as(DEMO.principal).core;
    const math = await head.answer({ query: "Who teaches Math 7?" });
    expect(math.items.map((s) => s.title)).toEqual(["Math 7"]);
    const course = (await head.sections({})).find((s) => s.courseName === "Math 8")!;
    const { id } = await head.changeName({
      kind: "add",
      target: { kind: "section", id: course.id },
      name: "Gr. 8 boys",
    });
    try {
      expect(
        await as(DEMO.teacher).core.answer({ query: "Who teaches Grade 8 boys maths?" }),
      ).toMatchObject({
        kind: "FOUND",
        items: [{ title: "Math 8", answer: { kind: "teachers", names: ["Sara Mansour"] } }],
      });
      expect(await head.answer({ query: "من يدرس الرياضيات الصف ٨؟" })).toMatchObject({
        items: [{ id: course.id, answer: { kind: "teachers", names: ["Sara Mansour"] } }],
      });
    } finally {
      await head.changeName({ kind: "revoke", id });
    }
  });

  it("accepts a personal nickname and hides it from people who cannot open the student", async () => {
    const target = { kind: "person", id: DEMO.student612 } as const;
    const name = "نَجْمة الشمال";
    const student = as(DEMO.student612).core;
    const { id } = await student.changeName({ kind: "add", target, name });
    expect(await student.find({ query: "نجمه الشمال" })).toMatchObject({
      items: [{ id: target.id, href: "/" }],
    });
    expect((await as(DEMO.billing).core.find({ query: name })).items).toEqual([]);
    await expect(as(DEMO.teacher).core.changeName({ kind: "revoke", id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await student.changeName({ kind: "revoke", id });
  });

  it("matches household authors and exclusive dates and rechecks the exact message on open", async () => {
    const parent = as(DEMO.parent);
    const filter = 'from:"Sara Mansour" before:2026-12-05 "Friday the 18th"';
    const result = await parent.core.find({ query: filter });
    const threadId = "thread-geometry",
      anchor = threadId + "-m1";
    expect(result.items).toMatchObject([
      {
        kind: "thread",
        id: anchor,
        title: "Geometry project question",
        href: "/inbox?c=" + threadId + "&message=" + anchor,
      },
    ]);
    expect((await parent.messaging.history({ threadId, anchor })).messages.at(-1)?.id).toBe(anchor);
    expect((await parent.core.find({ query: filter.replace("12-05", "12-04") })).items).toEqual([]);
    expect(
      (await parent.core.find({ query: filter.replace("Sara Mansour", "Nadia") })).items,
    ).toEqual([]);
    const stranger = as(DEMO.office);
    expect((await stranger.core.find({ query: filter })).items).toEqual([]);
    expect(
      (await stranger.core.find({ query: "", recent: [{ kind: "thread", id: anchor }] })).items,
    ).toEqual([]);
    await expect(stranger.messaging.history({ threadId, anchor })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      parent.messaging.history({ threadId, anchor: "thread-office-absence-m0" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("uses the record's own audience for module entries, including an exact notice link", async () => {
    const allowed = as(DEMO.teacher).core;
    const family = as(DEMO.parent);
    for (const [query, kind, who, blocked] of [
      ["type:project Confirm the hall booking", "project", DEMO.teacher, DEMO.parent],
      ["type:discussion Congruent shapes", "discussion", DEMO.studentHigh, DEMO.parent],
      ["type:meal Chicken wrap", "meal", DEMO.parent, DEMO.student612],
      ["type:note First aid refresher", "note", DEMO.teacher, DEMO.parent],
      ["type:event museum trip", "event", DEMO.parent, DEMO.homeroomTeacher],
      ["type:document two-column proof", "document", DEMO.studentHigh, DEMO.homeroomTeacher],
      ["type:document unit tests 50%", "document", DEMO.parent, DEMO.homeroomTeacher],
      ["type:group Reading intervention", "group", DEMO.parent, DEMO.teacher],
    ] as const) {
      const [hit] = (await as(who).core.find({ query })).items;
      expect(hit?.kind).toBe(kind);
      if (!hit) throw new Error(query);
      const recent = [{ kind, id: hit.id }];
      expect((await as(who).core.find({ query: "", recent })).items.map((r) => r.id)).toEqual([
        hit.id,
      ]);
      const denied = as(blocked).core;
      expect(await denied.find({ query, includeMap: true })).toEqual({
        kind: "NOT_FOUND",
        items: [],
        next: "refine",
      });
      expect((await denied.find({ query: "", recent })).items).toEqual([]);
    }
    expect(
      (await family.core.find({ query: "type:document Notes go up in January" })).items,
    ).toEqual([]);
    expect(
      (await allowed.find({ query: "type:document Notes go up in January" })).items[0]?.title,
    ).toBe("Coming after the break");
    const notice = "ann-trip";
    expect(
      (await family.core.find({ query: 'type:announcement "slip in the backpack"' })).items,
    ).toMatchObject([{ id: notice, href: "/?announcement=" + notice }]);
    expect(
      (await family.announcements.list({ announcementId: notice })).map((row) => row.id),
    ).toEqual([notice]);
    expect(await as(DEMO.studentK5).announcements.list({ announcementId: notice })).toEqual([]);
  });

  it("handles typos and filters without broadening malformed requests", async () => {
    const api = as(DEMO.principal).core;
    expect((await api.find({ query: "geomtry" })).items.some((i) => i.title === "Geometry")).toBe(
      true,
    );
    expect((await api.find({ query: "سارة منصور" })).items[0]?.id).toBe(DEMO.teacher);
    const found = await api.find({ query: "type:student grade:8" });
    expect(found.items.length).toBeGreaterThan(0);
    expect(found.items.every((i) => i.kind === "student" && i.gradeLevel === 8)).toBe(true);
    for (const query of [
      "type:secret",
      "before:2026-02-30",
      "from:",
      "grade:4 grade:3",
      "grade:7 from:Ali",
    ]) {
      expect(await api.find({ query })).toEqual({
        kind: "INVALID_FILTER",
        items: [],
        next: "edit",
      });
    }
    expect((await api.find({ query: "\u064B\u064B" })).items).toEqual([]);
  });

  const fullName = (id: PersonId) => {
    const s = students.find((p) => p.id === id)!;
    return `${s.givenName} ${s.familyName}`;
  };

  it("opens a child on the parent's home page, a student's own on Home, staff's on a class", async () => {
    expect(await search(DEMO.parent, fullName(DEMO.studentK5))).toEqual([
      expect.objectContaining({ id: DEMO.studentK5, href: `/?student=${DEMO.studentK5}` }),
    ]);
    expect(await search(DEMO.student612, fullName(DEMO.student612))).toEqual([
      expect.objectContaining({ id: DEMO.student612, href: "/" }),
    ]);
    const geometry = (await as(DEMO.teacher).core.sections({})).find(
      (s) => s.courseName === "Geometry",
    )!;
    const pupil = geometry.studentIds[0]!;
    expect((await search(DEMO.teacher, fullName(pupil))).find((r) => r.id === pupil)).toEqual(
      expect.objectContaining({
        kind: "student",
        href: expect.stringMatching(/^\/classes\/[^/]+\/people$/),
      }),
    );
    expect((await search(DEMO.teacher, "Geometry")).find((r) => r.id === geometry.id)).toEqual(
      expect.objectContaining({ kind: "class", href: `/classes/${geometry.id}` }),
    );
  });

  it("a parent searching a classmate of their child finds nothing", async () => {
    const children = (await as(DEMO.parent).core.me()).students.map((s) => s.id);
    const sections = await as(DEMO.principal).core.sections({});
    const classOfChild = sections.find((s) => s.studentIds.includes(DEMO.student612))!;
    const classmate = students.find(
      (s) => classOfChild.studentIds.includes(s.id) && !children.includes(s.id),
    )!;
    expect(await search(DEMO.parent, `${classmate.givenName} ${classmate.familyName}`)).toEqual([]);
    // The principal finds the same name, so the empty answer is the rule, not a typo.
    expect(
      ids(await search(DEMO.principal, `${classmate.givenName} ${classmate.familyName}`)),
    ).toContain(classmate.id);
  });

  it("a second household's guardian finds only their own child", async () => {
    const t = index.schoolSchema;
    const [split] = await index
      .schoolDb(dbs.url("school"))
      .select()
      .from(t.guardianship)
      .where(eq(t.guardianship.separateHousehold, true));
    expect(await everythingFound(split!.guardianId)).toEqual({
      people: [split!.studentId],
      classes: [],
    });
  });

  it("opens work for the permitted sibling in a shared class and rechecks recent links", async () => {
    const { parent: guardian, student612: student } = DEMO;
    const db = index.schoolDb(dbs.url("school"));
    const { guardianship: g, sectionMember: m } = index.schoolSchema;
    const family = as(guardian);
    const sectionId = (await as(DEMO.studentHigh).core.sections({})).find(
      (row) => row.courseName === "Biology",
    )!.id;
    const member = and(eq(m.sectionId, sectionId), eq(m.personId, student));
    const grant = (child: PersonId) => and(eq(g.guardianId, guardian), eq(g.studentId, child));
    const settings = await db.select().from(g).where(eq(g.guardianId, guardian));
    await db
      .insert(m)
      .values({ sectionId, personId: student, kind: "student", startsOn: "2026-12-08" });
    try {
      await db.update(g).set({ seesGrades: false }).where(grant(student));
      const query = "type:document Forces and motion";
      const item = (await family.core.find({ query })).items.find(
        (hit) => hit.id === "work:section-51-item-1",
      )!;
      expect(item.href).toBe("/work/section-51-item-1?student=" + DEMO.studentHigh);
      const recent = [{ kind: item.kind, id: item.id }];
      expect((await family.core.find({ query: "", recent })).items).toMatchObject([
        { href: item.href },
      ]);
      await db.update(g).set({ seesGrades: false }).where(grant(DEMO.studentHigh));
      expect((await family.core.find({ query: "", recent })).items).toEqual([]);
      await expect(
        family.assignments.get({ assignmentId: "section-51-item-1", studentId: DEMO.studentHigh }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    } finally {
      for (const row of settings)
        await db.update(g).set({ seesGrades: row.seesGrades }).where(eq(g.id, row.id));
      await db.delete(m).where(member);
    }
  });

  it("a student finds only themself, Billing no one, and staff with no role are refused", async () => {
    expect(await everythingFound(DEMO.student612)).toEqual({
      people: [DEMO.student612],
      classes: [],
    });
    expect(await everythingFound(DEMO.billing)).toEqual({ people: [], classes: [] });
    const refused = await search(DEMO.newStaff, fullName(DEMO.student612)).catch((e: unknown) => e);
    expect(refused instanceof ORPCError && refused.code).toBe("FORBIDDEN");
  });

  it("returns at most 10, finds Arabic and English names with or without marks, and wants 2 letters", async () => {
    // Most of the school has an "a" and an "l" in their names.
    expect((await search(DEMO.principal, "al")).length).toBe(10);
    const named = students.find((s) => s.arabicName)!;
    const [first = ""] = named.arabicName!.split(" ");
    // Harakat on every letter, and the alef forms swapped, still find them.
    const marked = first
      .split("")
      .map((c) => (c === "ا" ? "أ" : `${c}َ`))
      .join("");
    expect(ids(await search(DEMO.principal, `${marked} ${named.familyName}`))).toContain(named.id);
    const accented = named.givenName.replace(/a/, "á").replace(/e/, "é");
    expect(ids(await search(DEMO.principal, `${accented} ${named.familyName}`))).toContain(
      named.id,
    );
    // Marks with no letters would match every name once the marks are gone.
    expect(await search(DEMO.principal, "\u064B\u064B")).toEqual([]);
    const refused = await search(DEMO.principal, "a").catch((e: unknown) => e);
    expect(refused instanceof ORPCError && refused.code).toBe("BAD_REQUEST");
  });
});
