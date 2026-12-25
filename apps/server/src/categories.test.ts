// Needs PostgreSQL (docs/development.md). Grade categories (issue 861): the school's standard list, a
// class's own copy of it, and who may change which.
import { readFile } from "node:fs/promises";
import { type ApiClient, changedVersion, errorKind, SectionId } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { and, desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

describePostgres("grade categories on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let clock: typeof import("./clock.ts");
  let t: typeof import("./db/index.ts").schoolSchema;
  let db: import("./db/index.ts").SchoolDb;
  const dbs = suiteDatabases("categories");
  const dbUrl = dbs.url;

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbUrl("control");
    clock = await import("./clock.ts");
    clock.setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    t = index.schoolSchema;
    ({ app } = await import("./app.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbUrl("a") });
    db = index.schoolDb(dbUrl("a"));
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = serverAs(() => app);
  const teacher = as(DEMO.teacher);
  const principal = as(DEMO.principal);
  const office = as(DEMO.office);
  const DEFAULTS = [
    ["Homework", 0.3],
    ["Quizzes", 0.3],
    ["Tests", 0.4],
  ];

  const kind = (call: Promise<unknown>) => call.then(() => "ok", errorKind);

  let made = 0;
  /** The office imports a class for the Math teacher, as on a school's first day. */
  async function importClass() {
    const [row] = await db.select().from(t.person).where(eq(t.person.id, DEMO.teacher));
    const name = `Algebra ${++made}`;
    await office.imports.commitRecords({
      kind: "sections",
      csv: [
        "section_id,course_name,subject,grade_level,room,days,starts_at,ends_at,teacher_email",
        `CAT-${made},${name},Math,7,3,Tue Thu,13:00,13:50,${row!.email}`,
      ].join("\n"),
    });
    const [section] = await db.select().from(t.section).where(eq(t.section.courseName, name));
    return section!.id;
  }
  const rules = (sectionId: SectionId, c: ApiClient = teacher) =>
    c.gradebook.gradingRules({ sectionId });
  const listed = async (sectionId: SectionId) =>
    (await rules(sectionId, principal)).categories.map((c) => [c.name, c.weight]);
  const newWork = (sectionId: SectionId, categoryId: string, title = "Fractions") =>
    teacher.assignments.save({
      sectionId,
      categoryId,
      title,
      kind: "homework",
      description: "",
      dueAt: "2026-12-08T23:59:00",
      pointsPossible: 10,
      submission: "paper",
      attachments: [],
    });

  it("an imported class takes work and imported grades at once", async () => {
    const id = await importClass();
    expect(await listed(id)).toEqual(DEFAULTS);
    const { categories } = await teacher.assignments.list({ sectionId: id });
    expect(categories.map((c) => c.name)).toEqual(["Homework", "Quizzes", "Tests"]);
    await newWork(id, categories[0]!.id);
    await office.imports.commit({
      csv: [
        "student_id,student_given_name,student_family_name,grade_level,guardian_given_name,guardian_family_name,guardian_email,guardian_phone",
        "CAT-S,Salma,Categories,7,Rana,Categories,rana.categories@example.org,",
      ].join("\n"),
      decisions: {},
    });
    await office.imports.commitRecords({
      kind: "enrolment",
      csv: `section_id,student_id\nCAT-${made},CAT-S`,
    });
    const report = await principal.imports.commitRecords({
      kind: "grades",
      csv: [
        "section_id,student_id,assignment_id,assignment_title,category,points_possible,due_date,score,comment",
        `CAT-${made},CAT-S,q1,Quiz one,quizzes,10,2026-12-01,9,`,
      ].join("\n"),
    });
    expect(report).toMatchObject({ created: 2, rowsSkipped: [] });
  });

  it("the school's list reaches classes made after it, and no class that exists", async () => {
    const before = await importClass();
    const { version } = await principal.gradebook.standardCategories();
    const categories = [
      { name: "الواجبات", weight: 0.5 },
      { name: "Projects", weight: 0.4 },
    ];
    const saved = await principal.gradebook.setStandardCategories({ categories, version });
    const after = await importClass();
    expect(await listed(before)).toEqual(DEFAULTS);
    expect(await listed(after)).toEqual([
      ["الواجبات", 0.5],
      ["Projects", 0.4],
    ]);
    // An older editor is refused and told the version now stored; the same list again is not.
    const theirs = principal.gradebook.setStandardCategories({
      categories: [{ name: "Exams", weight: 1 }],
      version,
    });
    expect(changedVersion(await theirs.catch((e: unknown) => e))).toBe(saved.version);
    expect(await kind(principal.gradebook.setStandardCategories({ categories, version }))).toBe(
      "ok",
    );
    // Back to the defaults for the other tests.
    await principal.gradebook.setStandardCategories({
      categories: DEFAULTS.map(([name, weight]) => ({
        name: String(name),
        weight: Number(weight),
      })),
      version: saved.version,
    });
  });

  it("a teacher adds, renames, reweighs, orders and removes categories, and averages and the audit record follow", async () => {
    const id = await importClass();
    await db.insert(t.sectionMember).values({
      sectionId: id,
      personId: DEMO.student612,
      kind: "student",
      startsOn: "2026-09-01",
    });
    const opened = await rules(id);
    const [homework, quizzes, tests] = opened.categories;
    for (const [category, score] of [
      [homework!, 10],
      [tests!, 5],
    ] as const) {
      const work = await newWork(id, category.id, category.name);
      await teacher.gradebook.setResult({
        lineItemId: work.lineItem.id,
        studentId: DEMO.student612,
        score,
      });
    }
    const average = async () =>
      (await teacher.gradebook.section({ sectionId: id })).averages[DEMO.student612];
    // Quizzes has nothing graded, so 30 and 40 scale up: (30 + 20) / 70.
    expect(await average()).toBe(71.4);
    await teacher.gradebook.setGradingRules({
      ...opened,
      sectionId: id,
      categories: [
        { ...tests!, weight: 0.2 },
        { ...homework!, name: "Practice", weight: 0.6 },
        { name: "Projects", weight: 0.1, dropLowest: 1 },
      ],
    });
    // The weights add up to 90, and still work: (60 + 10) / 80.
    expect(await average()).toBe(87.5);
    const now = await rules(id);
    expect(now.categories).toMatchObject([
      { id: tests!.id, name: "Tests", weight: 0.2, work: 1 },
      { id: homework!.id, name: "Practice", weight: 0.6, work: 1 },
      { name: "Projects", weight: 0.1, dropLowest: 1, work: 0 },
    ]);
    const [entry] = await db
      .select()
      .from(t.auditEntry)
      .where(and(eq(t.auditEntry.action, "gradingRules.changed"), eq(t.auditEntry.subjectId, id)))
      .orderBy(desc(t.auditEntry.at))
      .limit(1);
    expect(entry!.actorId).toBe(DEMO.teacher);
    expect(entry!.details).toMatchObject({
      before: { categories: [{ name: "Homework" }, { id: quizzes!.id, weight: 0.3 }, {}] },
      after: { categories: [{ name: "Tests" }, { name: "Practice" }, { name: "Projects" }] },
    });
  });

  it("keeps a category that has work until the work is moved, also when both happen at once", async () => {
    const id = await importClass();
    const opened = await rules(id);
    const [homework, quizzes, tests] = opened.categories;
    const work = await newWork(id, homework!.id);
    const without = () =>
      teacher.gradebook.setGradingRules({
        ...opened,
        sectionId: id,
        categories: [quizzes!, tests!],
      });
    expect(await kind(without())).toBe("categoryInUse");
    expect(await listed(id)).toEqual(DEFAULTS);
    const { lineItem } = work;
    await teacher.assignments.save({
      id: lineItem.id,
      sectionId: id,
      categoryId: quizzes!.id,
      title: lineItem.title,
      kind: lineItem.kind,
      description: "",
      dueAt: lineItem.dueAt,
      pointsPossible: lineItem.pointsPossible,
      submission: "paper",
      attachments: [],
    });
    // New work in it while someone removes it: one of the two is refused, in words, whoever is first.
    const both = await Promise.all([kind(without()), kind(newWork(id, homework!.id))]);
    expect([
      ["ok", "badRequest"],
      ["categoryInUse", "ok"],
    ]).toContainEqual(both);

    // Work saved while the category's removal hasn't committed waits, then finds it gone.
    const { id: doomed } = (await rules(id)).categories.find((c) => c.work === 0)!;
    let saving: Promise<string> = Promise.resolve("");
    await db.transaction(async (tx) => {
      await tx.delete(t.category).where(eq(t.category.id, doomed));
      saving = kind(newWork(id, doomed));
      await vi.waitFor(async () => {
        const { rows } = await db.execute(
          sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
        );
        expect(rows).toHaveLength(1);
      }, 5000);
    });
    expect(await saving).toBe("badRequest");
  });

  it("refuses an older editor of a class's rules, but not a save whose reply was lost", async () => {
    const id = await importClass();
    const opened = await rules(id);
    const mine = {
      ...opened,
      sectionId: id,
      categories: [...opened.categories, { name: "Projects", weight: 0.2, dropLowest: 0 }],
    };
    await teacher.gradebook.setGradingRules(mine);
    // Sent again without the new category's ID, as the screen does: nothing is added twice.
    await teacher.gradebook.setGradingRules(mine);
    const stored = await rules(id);
    expect(stored.categories.map((c) => c.name)).toEqual([
      "Homework",
      "Quizzes",
      "Tests",
      "Projects",
    ]);
    const older = principal.gradebook.setGradingRules({
      ...opened,
      sectionId: id,
      latePercentPerDay: 5,
    });
    expect(changedVersion(await older.catch((e: unknown) => e))).toBe(stored.version);
    expect((await rules(id)).latePercentPerDay).toBe(0);
  });

  it("refuses an older editor whose list looks the same but swaps two categories' work", async () => {
    const id = await importClass();
    const [a, b] = (await rules(id)).categories;
    const ab = [
      { id: a!.id, name: "A", weight: 0.6, dropLowest: 0 },
      { id: b!.id, name: "B", weight: 0.2, dropLowest: 0 },
    ];
    const save = async (c: ApiClient, categories: typeof ab, version?: string) =>
      c.gradebook.setGradingRules({
        sectionId: id,
        latePercentPerDay: 0,
        missingPercent: 0,
        categories,
        version: version ?? (await rules(id)).version,
        closedRules: "keep",
      });
    await save(teacher, ab);
    const { version } = await rules(id);
    await save(principal, ab.toReversed());
    const stored = await rules(id);
    const swapped = [
      { ...ab[1]!, id: a!.id },
      { ...ab[0]!, id: b!.id },
    ];
    const older = save(teacher, swapped, version);
    expect(changedVersion(await older.catch((e: unknown) => e))).toBe(stored.version);
    expect(await rules(id)).toEqual(stored);
    // The same list with the right IDs is a save whose reply was lost.
    await save(principal, ab.toReversed(), version);
  });

  it("never takes another class's category, and refuses a list that can't work", async () => {
    const [id, other] = [await importClass(), await importClass()];
    const opened = await rules(id);
    const theirs = (await rules(other)).categories[0]!;
    await teacher.gradebook.setGradingRules({
      ...opened,
      sectionId: id,
      categories: [...opened.categories, { ...theirs, name: "Taken" }],
    });
    expect(await listed(other)).toEqual(DEFAULTS);
    expect((await rules(id)).categories.map((c) => c.id)).not.toContain(theirs.id);
    const { version } = await rules(id);
    for (const list of [
      [],
      [{ name: " ", weight: 1 }],
      [{ name: "Tests", weight: 0 }],
      [
        { name: "Tests", weight: 0.5 },
        { name: " tests", weight: 0.5 },
      ],
    ]) {
      const categories = list.map((c) => ({ ...c, dropLowest: 0 }));
      expect(
        await kind(
          teacher.gradebook.setGradingRules({ ...opened, sectionId: id, version, categories }),
        ),
      ).toBe("badRequest");
      expect(
        await kind(principal.gradebook.setStandardCategories({ categories: list, version: "" })),
      ).toBe("badRequest");
    }
  });

  it("only the class's teachers and who may change its grades may change it; the school can leave out the teachers", async () => {
    const id = await importClass();
    await db.insert(t.sectionMember).values({
      sectionId: id,
      personId: DEMO.student612,
      kind: "student",
      startsOn: "2026-09-01",
    });
    const sub = "staff-homeroom-2";
    await principal.core.grantCover({
      sectionId: id,
      teacherId: (await principal.core.teachers()).find((p) => p.id === sub)!.id,
      startsOn: "2026-12-01",
      endsOn: "2026-12-31",
    });
    const opened = await rules(id);
    const renamed = {
      ...opened,
      sectionId: id,
      categories: opened.categories.map((c, i) => (i ? c : { ...c, name: "Practice" })),
    };
    const answers = async (person: string) => ({
      person,
      read: await kind(rules(id, as(person))),
      change: await kind(as(person).gradebook.setGradingRules(renamed)),
      readSchool: await kind(as(person).gradebook.standardCategories()),
      switch: await kind(as(person).gradebook.setTeachersChangeCategories({ on: false })),
    });
    const no = "forbidden";
    for (const person of [
      DEMO.assistant,
      sub,
      DEMO.office,
      DEMO.student612,
      DEMO.parent,
      DEMO.billing,
    ])
      expect(await answers(person)).toEqual({
        person,
        read: no,
        change: no,
        readSchool: no,
        switch: no,
      });
    await principal.gradebook.setTeachersChangeCategories({ on: false });
    try {
      expect((await rules(id)).mayChangeCategories).toBe(false);
      for (const categories of [
        renamed.categories,
        opened.categories.slice(1),
        opened.categories.toReversed(),
        [...opened.categories, { name: "Projects", weight: 0.1, dropLowest: 0 }],
      ])
        expect(await kind(teacher.gradebook.setGradingRules({ ...renamed, categories }))).toBe(
          "forbidden",
        );
      expect(await listed(id)).toEqual(DEFAULTS);
      // The other rules stay the teacher's.
      await teacher.gradebook.setGradingRules({
        ...opened,
        sectionId: id,
        missingPercent: 50,
        categories: opened.categories.map((c) => ({ ...c, dropLowest: 1 })),
      });
      const now = await rules(id, principal);
      expect(now).toMatchObject({ missingPercent: 50, mayChangeCategories: true });
      await principal.gradebook.setGradingRules({ ...renamed, version: now.version });
      expect((await listed(id))[0]![0]).toBe("Practice");
    } finally {
      await principal.gradebook.setTeachersChangeCategories({ on: true });
    }
  });

  it("the migration gives only classes without categories the school's list, and moves no average", async () => {
    // Last: it takes this school back to before the migration.
    const bare = await importClass();
    await db.delete(t.category).where(eq(t.category.sectionId, bare));
    const sections = await db.select({ id: t.section.id }).from(t.section);
    const state = async () => {
      const { rows } = await db.execute(
        sql`select id, section_id, name, weight, drop_lowest from category where section_id <> ${bare} order by id`,
      );
      const averages = [];
      for (const { id } of sections)
        averages.push((await principal.gradebook.section({ sectionId: id })).averages);
      return { rows, averages };
    };
    const before = await state();
    expect(before.rows.length).toBeGreaterThan(100);
    await db.execute(sql`alter table category drop column position`);
    await db.execute(
      sql`alter table school drop column grade_categories, drop column teachers_change_categories`,
    );
    const file = new URL("../drizzle/school/0071_grade_categories.sql", import.meta.url);
    for (const statement of (await readFile(file, "utf8")).split("--> statement-breakpoint"))
      await db.execute(sql.raw(statement));
    expect(await state()).toEqual(before);
    expect(await listed(bare)).toEqual(DEFAULTS);
    expect((await rules(bare)).mayChangeCategories).toBe(true);
  });
});
