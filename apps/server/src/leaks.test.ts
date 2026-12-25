// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). What must not leak when reads are shared
// and a write or a failure lands between them (issue 696, docs/privacy.md).
import { DEMO } from "@school-os/fake-data";
import { and, eq } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import { describePostgres, wrapQueries } from "./testing.ts";

describePostgres("no leaks between reads on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  const dbs = suiteDatabases("leaks");
  const dbUrl = dbs.url;

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbUrl("control");
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    ({ app } = await import("./app.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbUrl("a") });
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = serverAs(() => app);

  /**
   * Runs `first` before the query `matches` picks (after `skip` such queries), or fails that query
   * with its error. `values` gets the query's parameters.
   */
  function onQuery(matches: (sql: string) => boolean, first: () => Promise<unknown>, skip = 0) {
    const values: unknown[] = [];
    let seen = 0;
    const restore = wrapQueries(Client.prototype, ({ sql, args }, send) => {
      if (!matches(sql) || seen++ !== skip) return send();
      const params = args[1];
      values.push(...(Array.isArray(params) ? params : []));
      const done = args.at(-1);
      const sent = first().then(() => send());
      if (typeof done !== "function") return sent;
      sent.catch((error: unknown) => Reflect.apply(done, undefined, [error]));
      return undefined;
    });
    return { values, restore };
  }

  it("a score the teacher holds and changes between two reads stays hidden", async () => {
    const t = index.schoolSchema;
    const db = index.schoolDb(dbUrl("a"));
    const studentId = DEMO.student612;
    const student = as(studentId);
    const todo = await student.assignments.todo({ studentId });
    // Still to come, so it stays on the list once handed in.
    const item = todo.find((w) => w.lineItem.dueAt > FAKE_SCHOOL_NOW)!.lineItem;
    const where = and(eq(t.result.lineItemId, item.id), eq(t.result.studentId, studentId));
    const setPosted = (posted: boolean) =>
      db.update(t.lineItem).set({ posted }).where(eq(t.lineItem.id, item.id));
    const reset = async () => {
      await setPosted(true);
      // Handed in online, so the same work covers submit.
      await db.update(t.lineItem).set({ submission: "online" }).where(eq(t.lineItem.id, item.id));
      await db.delete(t.result).where(where);
      await db.insert(t.result).values({
        id: `${item.id}-${studentId}`,
        schoolId: item.schoolId,
        lineItemId: item.id,
        studentId,
        status: "submitted",
        score: 1,
        comment: "posted comment",
      });
    };
    const holdAndChange = async () => {
      await setPosted(false);
      await db.update(t.result).set({ score: 7.125, comment: "held draft" }).where(where);
    };
    const calls = {
      todo: async () =>
        (await student.assignments.todo({ studentId })).find((w) => w.lineItem.id === item.id),
      get: () => student.assignments.get({ assignmentId: item.id }),
      grades: () => student.gradebook.studentGrades({ studentId }),
      submit: () =>
        student.assignments.submit({ assignmentId: item.id, text: "Done", attachments: [] }),
    };
    for (const [name, call] of Object.entries(calls)) {
      await reset();
      const spy = onQuery(
        (sql) => sql.includes('from "result"') && sql.includes('"score"'),
        holdAndChange,
        // While the hand-in is being saved, holding the work waits for it (lockWork): next is the reply's read.
        name === "submit" ? 1 : 0,
      );
      try {
        const reply = JSON.stringify(await call());
        expect({ name, asked: spy.values.length > 0, reply }).toEqual({
          name,
          asked: true,
          reply: expect.stringContaining(item.sectionId),
        });
        expect({ name, reply }).not.toEqual({
          name,
          reply: expect.stringMatching(/held draft|7\.125/),
        });
      } finally {
        spy.restore();
      }
    }
  });

  it("a quiz score or rubric pick held and changed between two reads stays hidden", async () => {
    const t = index.schoolSchema;
    const db = index.schoolDb(dbUrl("a"));
    const studentId = DEMO.student612;
    const student = as(studentId);
    const todo = await student.assignments.todo({ studentId });
    const item = todo.find((w) => w.lineItem.dueAt > FAKE_SCHOOL_NOW)!.lineItem;
    const assignmentId = item.id;
    const itemWhere = eq(t.lineItem.id, assignmentId);
    await db.update(t.lineItem).set({ submission: "quiz", posted: true }).where(itemWhere);
    const question = {
      kind: "choice" as const,
      id: "q1",
      prompt: "Pick",
      options: ["a", "b"],
      correct: [0],
      points: 1,
    };
    await db.insert(t.quiz).values({
      lineItemId: assignmentId,
      schoolId: item.schoolId,
      questions: [question],
      attempts: 9,
      shuffle: false,
      oneAtATime: false,
      accommodations: [],
    });
    const level = (points: number) => ({ title: "Level", points });
    await db.insert(t.rubric).values({
      lineItemId: assignmentId,
      schoolId: item.schoolId,
      criteria: [{ title: "Criterion", levels: [level(0), level(1)] }],
    });
    await db
      .insert(t.rubricPicks)
      .values({ lineItemId: assignmentId, studentId, schoolId: item.schoolId, picks: [0] });
    const setPosted = (posted: boolean) => db.update(t.lineItem).set({ posted }).where(itemWhere);
    const attempts = eq(t.quizAttempt.lineItemId, assignmentId);
    const hold = async () => {
      await setPosted(false);
      await db.update(t.quizAttempt).set({ score: 7.125 }).where(attempts);
      await db
        .update(t.rubricPicks)
        .set({ picks: [1] })
        .where(eq(t.rubricPicks.lineItemId, assignmentId));
    };
    const start = () => student.quizzes.start({ assignmentId });
    const submit = () =>
      student.quizzes.submit({
        assignmentId,
        answers: [{ kind: "choice", picked: [0] }],
        log: [],
        logDropped: 0,
      });
    await start();
    await submit();
    const cases = [
      // The hand-in reply has no other score read: hold the work as the attempt is saved.
      {
        name: "submit",
        query: 'update "quiz_attempt"',
        call: submit,
        before: start,
        hidden: /"score":1/,
      },
      {
        name: "take",
        query: 'from "quiz_attempt"',
        call: () => student.quizzes.take({ assignmentId }),
        hidden: /7\.125/,
      },
      {
        name: "rubric",
        query: 'from "rubric_picks"',
        call: () => student.rubrics.get({ assignmentId }),
        hidden: /"picks":\[1\]/,
      },
    ];
    const leaked: string[] = [];
    for (const { name, query, call, before, hidden } of cases) {
      await setPosted(true);
      await before?.();
      const spy = onQuery((sql) => sql.includes(query), hold);
      try {
        const reply = JSON.stringify(await call());
        expect({ name, asked: spy.values.length > 0 }).toEqual({ name, asked: true });
        if (hidden.test(reply)) leaked.push(name);
      } finally {
        spy.restore();
      }
    }
    expect(leaked).toEqual([]);
  });

  it("a session lookup that fails logs no session token", async () => {
    const t = index.schoolSchema;
    const db = index.schoolDb(dbUrl("a"));
    const student = as(DEMO.student612);
    await student.core.me();
    const tokens = (await db.select({ token: t.authSession.token }).from(t.authSession)).map(
      (s) => s.token,
    );
    expect(tokens.length).toBeGreaterThan(0);
    const output: string[] = [];
    const keep = (...parts: unknown[]) => {
      output.push(
        parts.map((p) => (p instanceof Error ? `${p.message}\n${p.stack}` : String(p))).join(" "),
      );
      return true;
    };
    const spies = [
      vi.spyOn(process.stdout, "write").mockImplementation(keep),
      vi.spyOn(process.stderr, "write").mockImplementation(keep),
      ...(["log", "warn", "error"] as const).map((level) =>
        vi.spyOn(console, level).mockImplementation(keep),
      ),
    ];
    const lookup = (sql: string) => sql.includes('from "auth_session"');
    const fail = () => Promise.reject(new Error("the database is gone"));
    try {
      // The shared lookup, then Better Auth's own for a session due to be extended.
      for (const [skip, expiresAt] of [
        [0, undefined],
        [1, new Date(Date.now() + 60_000)],
      ] as const) {
        if (expiresAt) await db.update(t.authSession).set({ expiresAt });
        const spy = onQuery(lookup, fail, skip);
        try {
          await expect(student.core.me()).rejects.toThrow("Internal Server Error");
          expect(spy.values.length).toBeGreaterThan(0);
        } finally {
          spy.restore();
        }
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    const logged = output.join("\n");
    expect(logged).toContain("request failed");
    for (const token of tokens) expect(logged).not.toContain(token);
  });
});
