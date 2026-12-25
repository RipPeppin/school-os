// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Saving a class's register, starting messages
// to many families and importing many families each take the same number of queries as one (issue 529),
// and so do importing staff, enrolment and grades and storing the notices a change sends (issue 554).
import { IMPORT_COLUMNS, type PersonId } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import { describePostgres, wrapQueries } from "./testing.ts";

describePostgres("query count on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  const dbs = suiteDatabases("querycount");
  const dbUrl = dbs.url;

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbUrl("control");
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    let setNotifications: typeof import("./app.ts").setNotifications;
    ({ app, setNotifications } = await import("./app.ts"));
    const { createNotifications } = await import("./notifications.ts");
    // Notices are stored with the change that sends them (the outbox), so they count too.
    setNotifications(
      createNotifications({
        schoolFor: async () => {
          throw new Error("not delivering in this test");
        },
        enqueue: async () => {},
        email: async () => {},
        signInLink: async () => "",
      }),
    );
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbUrl("a") });
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = serverAs(() => app);
  /** Queries sent to PostgreSQL while `run` runs, from every pool. */
  const queriesIn = async (run: () => Promise<unknown>) => {
    const spy = vi.spyOn(Client.prototype, "query");
    try {
      await run();
      return spy.mock.calls.length;
    } finally {
      spy.mockRestore();
    }
  };

  /**
   * Watches `run`'s queries, each held back `delay` ms so that which requests arrive together does
   * not depend on how fast the database answers. `atOnce` is the most one connection had running.
   */
  async function watch<T>(run: () => Promise<T>, delay = 0) {
    const running = new Map<unknown, number>();
    let count = 0;
    let atOnce = 0;
    const restore = wrapQueries(Client.prototype, ({ client, args }, send) => {
      count++;
      const now = (running.get(client) ?? 0) + 1;
      running.set(client, now);
      atOnce = Math.max(atOnce, now);
      const end = () => running.set(client, (running.get(client) ?? 1) - 1);
      const done = args.at(-1);
      const later = new Promise((go) => setTimeout(go, delay));
      if (typeof done !== "function") return later.then(() => send()).finally(end);
      const answered = (...result: unknown[]) => {
        end();
        Reflect.apply(done, undefined, result);
      };
      void later.then(() => send([...args.slice(0, -1), answered]));
      return undefined;
    });
    try {
      const value = await run();
      return { value, count, atOnce };
    } finally {
      restore();
    }
  }

  it("a register saves in the same queries for one student as for the whole class", async () => {
    const teacher = as(DEMO.teacher);
    const [section] = await teacher.core.sections({});
    const roster = await teacher.core.roster({ sectionId: section!.id });
    const { date } = await teacher.attendance.sectionToday({ sectionId: section!.id });
    const take = (students: { id: PersonId }[]) => () =>
      teacher.attendance.take({
        sectionId: section!.id,
        date,
        entries: students.map((s) => ({ studentId: s.id, status: "present" as const })),
      });
    expect(roster.length).toBeGreaterThan(2);
    await take(roster)(); // warm the caches the first call fills
    const one = await queriesIn(take(roster.slice(0, 1)));
    const all = await queriesIn(take(roster));
    expect(all).toBe(one);
  });

  it("starting messages to many families takes the same queries as to one", async () => {
    const teacher = as(DEMO.teacher);
    const [section] = await teacher.core.sections({});
    const roster = await teacher.core.roster({ sectionId: section!.id });
    const start = (students: { id: PersonId }[]) => () =>
      teacher.messaging.start({
        sectionId: section!.id,
        studentIds: students.map((s) => s.id),
        subject: "Field trip",
        body: "Please send the form back by Friday.",
      });
    await start(roster.slice(0, 1))(); // warm the caches the first call fills
    const one = await queriesIn(start(roster.slice(0, 1)));
    const many = await queriesIn(start(roster.slice(1)));
    expect(many).toBe(one);
  });

  it("importing many families takes the same queries as importing one", async () => {
    const office = as(DEMO.office);
    const file = (from: number, to: number) =>
      [
        IMPORT_COLUMNS.join(","),
        ...Array.from(
          { length: to - from },
          (_, i) =>
            `Child${from + i},Countfam${from + i},2,Parent${from + i},Countfam${from + i},count${from + i}@example.org,`,
        ),
      ].join("\n");
    const commit = (csv: string) => () => office.imports.commit({ csv, decisions: {} });
    await commit(file(0, 1))(); // warm the caches the first call fills
    const one = await queriesIn(commit(file(1, 2)));
    const many = await queriesIn(commit(file(2, 12)));
    expect(many).toBe(one);
    // A keyed change runs in a transaction, where the import's Promise.all of reads takes turns: pg 9
    // refuses a second query while one is running (issue 707).
    const keyed = as(DEMO.office, { "idempotency-key": crypto.randomUUID() });
    const sent = await watch(() => keyed.imports.commit({ csv: file(12, 13), decisions: {} }), 5);
    expect(sent.value.studentsAdded).toBe(1);
    expect(sent.atOnce).toBe(1);
  });

  it("a register with many absences, sent once with a key, takes the same queries as with one", async () => {
    const teacher = as(DEMO.teacher);
    const [section] = await teacher.core.sections({});
    const roster = await teacher.core.roster({ sectionId: section!.id });
    const { date } = await teacher.attendance.sectionToday({ sectionId: section!.id });
    const t = index.schoolSchema;
    const heard = new Set(
      (await index.schoolDb(dbUrl("a")).select().from(t.guardianship))
        .filter((g) => g.receivesNotices)
        .map((g) => g.studentId),
    );
    const told = roster.filter((s) => heard.has(s.id));
    expect(told.length).toBeGreaterThan(2);
    // With an Idempotency-Key the notices are stored inside the change's transaction.
    const take = (absent: { id: PersonId }[]) => () =>
      as(DEMO.teacher, { "idempotency-key": crypto.randomUUID() }).attendance.take({
        sectionId: section!.id,
        date,
        entries: roster.map((s) => ({
          studentId: s.id,
          status: absent.some((a) => a.id === s.id) ? ("absent" as const) : ("present" as const),
        })),
      });
    await take(told)(); // warm the caches the first call fills
    await take([])();
    const one = await queriesIn(take(told.slice(0, 1)));
    await take([])();
    const many = await queriesIn(take(told));
    expect(many).toBe(one);
  });

  it("importing staff, classes, enrolment and grades takes the same queries for many rows as for one", async () => {
    const office = as(DEMO.office);
    const principal = as(DEMO.principal);
    const range = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, i) => from + i);
    // Students with an import ID, for the enrolment and grades files.
    await office.imports.commit({
      csv: [
        `student_id,${IMPORT_COLUMNS.join(",")}`,
        ...range(0, 12).map(
          (i) => `QS-${i},Kid${i},Qcount${i},7,Mum${i},Qcount${i},q${i}@example.org,`,
        ),
      ].join("\n"),
      decisions: {},
    });
    const t = index.schoolSchema;
    const [category] = await index.schoolDb(dbUrl("a")).select().from(t.category).limit(1);
    const files = [
      {
        kind: "staff",
        header: "staff_id,given_name,family_name,email,phone,title",
        row: (i: number) => `QT-${i},Staff${i},Qstaff${i},qstaff${i}@example.org,,`,
      },
      {
        kind: "sections",
        header:
          "section_id,course_name,subject,grade_level,room,days,starts_at,ends_at,teacher_email",
        row: (i: number) => `QC-${i},Course ${i},Art,7,3,Tue Thu,13:00,13:50,`,
      },
      {
        kind: "enrolment",
        header: "section_id,student_id,starts_on",
        row: (i: number) => `${category!.sectionId},QS-${i},`,
      },
      {
        kind: "grades",
        header:
          "section_id,student_id,assignment_id,assignment_title,category,points_possible,due_date,score,comment",
        // One new assignment per file, so each file also saves one line item.
        row: (i: number, from: number) =>
          `${category!.sectionId},QS-${i},qa-${from},Count ${from},${category!.name},10,2026-12-01,${i % 10},`,
      },
    ] as const;
    for (const { kind, header, row } of files) {
      const importer = kind === "grades" ? principal : office;
      const commit = (from: number, to: number) => async () => {
        const csv = [header, ...range(from, to).map((i) => row(i, from))].join("\n");
        const done = await importer.imports.commitRecords({ kind, csv });
        expect({ kind, skipped: done.rowsSkipped, created: done.created }).toEqual({
          kind,
          skipped: [],
          created: kind === "grades" ? to - from + 1 : to - from,
        });
      };
      await commit(11, 12)(); // warm the caches the first call fills
      const one = await queriesIn(commit(0, 1));
      const many = await queriesIn(commit(1, 11));
      expect({ kind, many }).toEqual({ kind, many: one });
    }
  });

  // A class opening Home and one assignment at the same moment (issue 696): the six calls the app
  // makes for a student.
  it("a class opening Home at once shares its queries instead of repeating them", async () => {
    // The fake school's largest class.
    const principal = as(DEMO.principal);
    const section = (await principal.core.sections({})).toSorted(
      (a, b) => b.studentIds.length - a.studentIds.length,
    )[0]!;
    const roster = await principal.core.roster({ sectionId: section.id });
    const teacher = as(section.teacherIds[0]);
    const { assignments: work } = await teacher.assignments.list({ sectionId: section.id });
    const { today } = await teacher.core.me();
    const { addDays } = await import("./clock.ts");
    const assignmentId = work.find((w) => w.assignment.lineItem.assignedAt <= today)!.assignment
      .lineItem.id;
    const calls = (studentId: PersonId) => {
      const student = as(studentId);
      return [
        () => student.core.me(),
        () => student.assignments.todo({ studentId }),
        () => student.gradebook.studentGrades({ studentId }),
        () => student.announcements.list({ studentId }),
        () => student.calendar.events({ from: today, to: addDays(today, 21), studentId }),
        () => student.assignments.get({ assignmentId }),
      ];
    };
    // Sign-ins and the school-wide cache are not what this counts.
    for (const { id } of roster) await as(id).core.me();
    const oneByOne = async (studentId: PersonId) => {
      const replies: unknown[] = [];
      for (const call of calls(studentId)) replies.push(await call());
      return replies;
    };
    const everyone = () =>
      Promise.all(roster.map(({ id }) => Promise.all(calls(id).map((call) => call()))));
    expect(roster.length).toBeGreaterThan(10);

    const alone = await watch(() => oneByOne(roster[0]!.id));
    const together = await watch(everyone, 20);
    // Sharing a read changes nobody's answer.
    for (const [i, { id }] of roster.entries())
      expect({ id, replies: together.value[i] }).toEqual({ id, replies: await oneByOne(id) });
    // Measured 78 for one student's six calls and about 115 for the whole class at once, against
    // 15 x 78 when nothing is shared. Raise these only for a read the screen needs.
    expect(alone.count).toBeLessThanOrEqual(80);
    expect(together.count).toBeLessThanOrEqual(122);
  });
});
