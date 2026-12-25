// Issue 484: survey answers can't be tied to a person through the API, the database rows or small
// groups. Needs PostgreSQL (CONTROL_DATABASE_URL, as CI sets it). Server modules load only after the
// suite sets its own control database: a static import would pin the shared one.
import { ORPCError } from "@orpc/server";
import { type SurveyQuestion } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

const questions: SurveyQuestion[] = [
  { kind: "agree", text: "I feel safe at school." },
  { kind: "choice", text: "Best day?", options: ["Mon", "Fri"] },
  { kind: "long", text: "Anything else?" },
];

describePostgres("surveys on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let setNow: typeof import("./clock.ts").setNow;
  const dbs = suiteDatabases("surveys");

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    ({ setNow } = await import("./clock.ts"));
    setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    const appModule = await import("./app.ts");
    ({ app } = appModule);
    const { createNotifications } = await import("./notifications.ts");
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbs.url("a") });
    // Invites land in the inbox; nothing is delivered.
    appModule.setNotifications(
      createNotifications({
        schoolFor: async () => {
          throw new Error("not delivering in this test");
        },
        enqueue: async () => {},
        email: async () => {},
        signInLink: async () => "",
      }),
    );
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

  it("asks only its audience, keeps answers apart from people, and shows counts only once closed", async () => {
    const t = index.schoolSchema;
    const db = index.schoolDb(dbs.url("a"));
    const principal = as(DEMO.principal);
    expect(
      await code(
        as(DEMO.teacher).surveys.create({
          title: "x",
          audience: { kind: "staff" },
          questions,
          closesOn: "2026-12-18",
        }),
      ),
    ).toBe("FORBIDDEN");
    const { id, invited } = await principal.surveys.create({
      title: "School climate",
      audience: { kind: "students", grades: [] },
      questions,
      closesOn: "2026-12-18",
    });
    const asked = (
      await db.select().from(t.surveyInvite).where(eq(t.surveyInvite.surveyId, id))
    ).map((i) => i.personId);
    expect(asked).toHaveLength(invited);
    expect(asked).toContain(DEMO.studentHigh);
    // A parent wasn't asked: the survey doesn't exist for them.
    expect((await as(DEMO.parent).surveys.list()).toAnswer).toEqual([]);
    expect(await code(as(DEMO.parent).surveys.answer({ id, answers: [1, 1, null] }))).toBe(
      "NOT_FOUND",
    );

    const [first, ...others] = asked;
    const query = "type:survey School climate";
    expect((await as(DEMO.parent).core.find({ query })).items).toEqual([]);
    expect((await as(first).core.find({ query })).items).toMatchObject([
      { kind: "survey", id, href: "/surveys#survey-" + id },
    ]);
    expect((await principal.core.find({ query })).items).toMatchObject([
      { id, href: "/surveys#sent-" + id },
    ]);
    // The key is sent on purpose: the server must not save a replay of an answer.
    const student = as(first, { "idempotency-key": "survey-answer-1" });
    expect((await as(first).surveys.list()).toAnswer.map((s) => s.id)).toEqual([id]);
    expect(await code(student.surveys.answer({ id, answers: [9, 1, null] }))).toBe("BAD_REQUEST");
    await student.surveys.answer({ id, answers: [4, 0, "Fridays please"] });
    expect(await code(student.surveys.answer({ id, answers: [0, 0, null] }))).toBe("CONFLICT");
    expect((await as(first).surveys.list()).toAnswer).toEqual([]);
    expect(
      (await as(first).core.find({ query: "", recent: [{ kind: "survey", id }] })).items,
    ).toEqual([]);
    expect((await principal.core.find({ query: "Fridays please" })).items).toEqual([]);
    // No saved replay (it would keep the person beside a hash of the answers), no person in the answer.
    expect(
      await db.select().from(t.idempotentRequest).where(eq(t.idempotentRequest.personId, first!)),
    ).toEqual([]);
    const responses = await db.select().from(t.surveyResponse);
    expect(Object.keys(responses[0]!).toSorted()).toEqual([
      "answers",
      "id",
      "personId",
      "schoolId",
      "surveyId",
    ]);
    expect(responses[0]!.personId).toBeNull();
    expect(JSON.stringify(responses)).not.toContain(first!);

    // While it is open, only the rate: a total that moves after one answer would reveal it.
    expect(await principal.surveys.results({ id })).toEqual({ kind: "open" });
    const run = (await principal.surveys.list()).run.find((s) => s.id === id);
    expect(run).toMatchObject({ invited, answered: 1, closed: false });
    // A trailing slash reaches the same procedure, so it must skip the saved replay too.
    const slashed = serverAs(() => ({
      fetch: (r: Request) => app.fetch(new Request(r.url.replace(/answer$/, "answer/"), r)),
    }));
    for (const other of others.slice(0, 3))
      await slashed(other, { "idempotency-key": `slash-${other}` }).surveys.answer({
        id,
        answers: [3, null, null],
      });
    expect(await db.select().from(t.idempotentRequest)).toEqual([]);
    expect(await code(as(DEMO.teacher).surveys.results({ id }))).toBe("FORBIDDEN");
    expect(await code(as(DEMO.office).surveys.close({ id }))).toBe("FORBIDDEN");
    await principal.surveys.close({ id });
    expect(await code(as(others[4]).surveys.answer({ id, answers: [1, 1, null] }))).toBe(
      "NOT_FOUND",
    );
    // Four answers: fewer than five, so nothing shows.
    expect(await principal.surveys.results({ id })).toEqual({
      kind: "tooFew",
      invited,
      answered: 4,
    });

    // Someone who left can't sign in to answer, so isn't asked.
    await db.update(t.person).set({ disabled: true }).where(eq(t.person.id, DEMO.billing));
    const second = await principal.surveys.create({
      title: "Staff needs",
      audience: { kind: "staff" },
      questions,
      closesOn: "2026-12-09",
    });
    const staff = (
      await db.select().from(t.surveyInvite).where(eq(t.surveyInvite.surveyId, second.id))
    ).map((i) => i.personId);
    expect(staff).toContain(DEMO.teacher);
    expect(staff).not.toContain(DEMO.parent);
    expect(staff).not.toContain(DEMO.billing);
    for (const person of staff.slice(0, 5))
      await as(person).surveys.answer({ id: second.id, answers: [4, 1, null] });
    // Past its last day it closes on its own.
    setNow("2026-12-10T15:00:00Z");
    try {
      expect(await principal.surveys.results({ id: second.id })).toEqual({
        kind: "shown",
        invited: staff.length,
        answered: 5,
        questions: [
          { kind: "counts", answered: 5, counts: [0, 0, 0, 0, 5] },
          { kind: "counts", answered: 5, counts: [0, 5] },
          { kind: "hidden" },
        ],
        people: [],
      });
    } finally {
      setNow(FAKE_SCHOOL_NOW);
    }
  }, 120_000);

  it("asks the guardians of the chosen grades who get notices", async () => {
    const principal = as(DEMO.principal);
    const { invited } = await principal.surveys.create({
      title: "Grade 10 trip",
      audience: { kind: "families", grades: [10] },
      questions,
      closesOn: "2026-12-18",
    });
    expect(invited).toBeGreaterThan(0);
    expect((await as(DEMO.parent).surveys.list()).toAnswer.map((s) => s.title)).toContain(
      "Grade 10 trip",
    );
    expect(
      await code(
        principal.surveys.create({
          title: "Too late",
          audience: { kind: "staff" },
          questions,
          closesOn: "2026-12-01",
        }),
      ),
    ).toBe("BAD_REQUEST");
    const bad = { title: "x", audience: { kind: "staff" as const }, questions, closesOn: "x" };
    expect(await code(principal.surveys.create(bad))).toBe("BAD_REQUEST");
  });

  it("keeps to the school's rules: the youngest grade asked, and the smallest group a survey shows", async () => {
    const t = index.schoolSchema;
    const db = index.schoolDb(dbs.url("a"));
    const principal = as(DEMO.principal);
    expect((await principal.surveys.list()).rules).toEqual({
      youngestGrade: null,
      minGroup: 5,
      namedStudents: false,
    });
    expect((await as(DEMO.parent).surveys.list()).rules).toBeUndefined();
    // Never below five, whoever asks.
    expect(await code(principal.surveys.setRules({ youngestGrade: null, minGroup: 4 }))).toBe(
      "BAD_REQUEST",
    );
    await principal.surveys.setRules({ youngestGrade: 9, minGroup: 6 });
    const [entry] = await db
      .select()
      .from(t.auditEntry)
      .where(eq(t.auditEntry.action, "surveyRules.changed"));
    expect(entry?.details).toMatchObject({
      before: { youngestGrade: null, minGroup: 5 },
      after: { youngestGrade: 9, minGroup: 6 },
    });

    expect(
      await code(
        principal.surveys.create({
          title: "Too young",
          audience: { kind: "students", grades: [8, 9] },
          questions,
          closesOn: "2026-12-18",
        }),
      ),
    ).toBe("BAD_REQUEST");
    const { id } = await principal.surveys.create({
      title: "Older students",
      audience: { kind: "students", grades: [] },
      questions,
      closesOn: "2026-12-18",
    });
    const grades = await db
      .select({ grade: t.person.gradeLevel })
      .from(t.surveyInvite)
      .innerJoin(t.person, eq(t.person.id, t.surveyInvite.personId))
      .where(eq(t.surveyInvite.surveyId, id));
    expect(grades.length).toBeGreaterThan(0);
    expect(grades.every(({ grade }) => grade !== null && grade >= 9)).toBe(true);
    // Families of younger students may still be asked.
    const families = await principal.surveys.create({
      title: "Grade 2 families",
      audience: { kind: "families", grades: [2] },
      questions,
      closesOn: "2026-12-18",
    });
    expect(families.invited).toBeGreaterThan(0);

    // Lowering the size later doesn't uncover a survey sent under the higher one.
    await principal.surveys.setRules({ youngestGrade: null, minGroup: 5 });
    const run = (await principal.surveys.list()).run.find((s) => s.id === id);
    expect(run?.minGroup).toBe(6);
    const invited = (
      await db.select().from(t.surveyInvite).where(eq(t.surveyInvite.surveyId, id))
    ).map((i) => i.personId);
    for (const person of invited.slice(0, 5))
      await as(person).surveys.answer({ id, answers: [4, 1, null] });
    await principal.surveys.close({ id });
    expect(await principal.surveys.results({ id })).toMatchObject({ kind: "tooFew", answered: 5 });
  });

  it("shows a named survey's answers by name, only to who runs surveys, and never stores a name for an anonymous one (issue 594)", async () => {
    const t = index.schoolSchema;
    const db = index.schoolDb(dbs.url("a"));
    const principal = as(DEMO.principal);
    const send = (named?: boolean) =>
      principal.surveys.create({
        title: named ? "Named trip" : "Anonymous trip",
        audience: { kind: "families", grades: [10] },
        questions,
        closesOn: "2026-12-18",
        ...(named !== undefined && { named }),
      });
    const named = await send(true);
    // Left out, the choice is anonymous.
    const anonymous = await send();
    const parent = as(DEMO.parent);
    const asked = (await parent.surveys.list()).toAnswer;
    expect(asked.find((s) => s.id === named.id)?.named).toBe(true);
    expect(asked.find((s) => s.id === anonymous.id)?.named).toBe(false);
    const invites = await db
      .select({ title: t.notice.title, body: t.notice.body })
      .from(t.notice)
      .where(eq(t.notice.recipientId, DEMO.parent));
    const invite = (title: string) =>
      JSON.stringify(invites.filter((n) => JSON.stringify(n).includes(title)));
    expect(invite("Named trip")).toContain("your name with your answers");
    expect(invite("Named trip")).not.toContain("answers are anonymous");
    expect(invite("Anonymous trip")).toContain(
      "Your answers are anonymous: staff see totals and written answers, never your name.",
    );

    const people = (
      await db.select().from(t.surveyInvite).where(eq(t.surveyInvite.surveyId, anonymous.id))
    ).map((i) => i.personId);
    const five = [DEMO.parent, ...people.filter((p) => p !== DEMO.parent)].slice(0, 5);
    for (const p of five)
      await as(p).surveys.answer({ id: anonymous.id, answers: [4, 1, "Same words"] });
    // A page from before named surveys promised anonymity: nothing is stored, and the parent can still answer.
    const old = await parent.surveys
      .answer({ id: named.id, answers: [3, null, "By bus"] })
      .catch((e: unknown) => e);
    expect(old).toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("Reload the page"),
    });
    expect(
      await db.select().from(t.surveyResponse).where(eq(t.surveyResponse.surveyId, named.id)),
    ).toEqual([]);
    const [invited] = await db
      .select({ answered: t.surveyInvite.answered })
      .from(t.surveyInvite)
      .where(and(eq(t.surveyInvite.surveyId, named.id), eq(t.surveyInvite.personId, DEMO.parent)));
    expect(invited).toEqual({ answered: false });
    await parent.surveys.answer({ id: named.id, answers: [3, null, "By bus"], named: true });

    // Open, a named survey shows no more than an anonymous one.
    expect(await principal.surveys.results({ id: named.id })).toEqual({ kind: "open" });
    for (const id of [named.id, anonymous.id]) await principal.surveys.close({ id });
    for (const refused of [DEMO.parent, DEMO.teacher, DEMO.office, DEMO.studentHigh])
      expect(await code(as(refused).surveys.results({ id: named.id }))).toBe("FORBIDDEN");

    // One answer is enough: the minimum group protects only anonymous answers.
    expect(await principal.surveys.results({ id: named.id })).toMatchObject({
      kind: "shown",
      answered: 1,
      questions: [
        { kind: "counts", answered: 1, counts: [0, 0, 0, 1, 0] },
        { kind: "hidden" },
        { kind: "texts", answered: 1, texts: ["By bus"] },
      ],
      people: [{ person: { id: DEMO.parent }, answers: [3, null, "By bus"] }],
    });
    const hidden = await principal.surveys.results({ id: anonymous.id });
    expect(hidden).toMatchObject({ kind: "shown", answered: 5, people: [] });
    for (const p of five) expect(JSON.stringify(hidden)).not.toContain(p);
    const stored = await db
      .select({ surveyId: t.surveyResponse.surveyId, personId: t.surveyResponse.personId })
      .from(t.surveyResponse)
      .where(inArray(t.surveyResponse.surveyId, [named.id, anonymous.id]));
    expect(stored.filter((r) => r.surveyId === anonymous.id).map((r) => r.personId)).toEqual(
      five.map(() => null),
    );
    expect(stored.filter((r) => r.surveyId === named.id)).toEqual([
      { surveyId: named.id, personId: DEMO.parent },
    ]);
    // Neither the audit log nor search says what a named person answered.
    expect(JSON.stringify(await db.select().from(t.auditEntry))).not.toContain("By bus");
    expect((await principal.core.find({ query: "By bus" })).items).toEqual([]);
  }, 120_000);

  it("never saves results for a resent request, so each one checks access again (issue 594)", async () => {
    const t = index.schoolSchema;
    const db = index.schoolDb(dbs.url("a"));
    const principal = as(DEMO.principal);
    const { id } = await principal.surveys.create({
      title: "Staff by name",
      audience: { kind: "staff" },
      named: true,
      questions,
      closesOn: "2026-12-18",
    });
    await as(DEMO.teacher).surveys.answer({ id, answers: [4, 0, "Resent"], named: true });
    await principal.surveys.close({ id });
    const role = await principal.core.saveRole({
      name: "Survey reader",
      abilities: ["runSurveys"],
      confirmed: true,
    });
    await principal.core.giveRole({
      roleId: role.id,
      personId: DEMO.office,
      scope: { kind: "school" },
    });
    // The same key each time, on both addresses. A trailing slash reaches the same procedure.
    const cookie = await as.cookie(DEMO.office);
    const paths = ["/rpc/surveys/results", "/rpc/surveys/results/", `/api/surveys/${id}/results`];
    const read = async () =>
      Promise.all(
        paths.map(async (path) => {
          const rpc = path.startsWith("/rpc");
          const res = await app.fetch(
            new Request(`http://localhost${path}`, {
              method: rpc ? "POST" : "GET",
              headers: {
                cookie,
                "idempotency-key": "survey-results-1",
                "content-type": "application/json",
                origin: "http://localhost",
              },
              ...(rpc && { body: JSON.stringify({ json: { id } }) }),
            }),
          );
          return { path, status: res.status, names: (await res.text()).includes("Resent") };
        }),
      );
    const allowed = await read();
    for (const first of allowed) expect(first).toMatchObject({ status: 200, names: true });
    const saved = await db.select().from(t.idempotentRequest);
    expect(JSON.stringify(saved)).not.toContain("Resent");
    expect(saved.filter((r) => r.personId === DEMO.office)).toEqual([]);
    await principal.core.takeRole({ roleId: role.id, personId: DEMO.office });
    for (const again of await read()) expect(again).toMatchObject({ status: 403, names: false });
  });

  it("asks students by name only once the school allows it (issue 594)", async () => {
    const db = index.schoolDb(dbs.url("a"));
    const t = index.schoolSchema;
    const principal = as(DEMO.principal);
    const send = (named: boolean) =>
      code(
        principal.surveys.create({
          title: "Student voice",
          audience: { kind: "students", grades: [10] },
          named,
          questions,
          closesOn: "2026-12-18",
        }),
      );
    // Rules saved before the setting existed don't have it: that means no.
    await db.execute(sql`update ${t.school} set survey_rules = survey_rules - 'namedStudents'`);
    expect((await principal.surveys.list()).rules?.namedStudents).toBe(false);
    expect(await send(true)).toBe("BAD_REQUEST");
    expect(await send(false)).toBe("ok");
    const rules = { youngestGrade: null, minGroup: 5 };
    expect(await code(as(DEMO.office).surveys.setRules({ ...rules, namedStudents: true }))).toBe(
      "FORBIDDEN",
    );
    await principal.surveys.setRules({ ...rules, namedStudents: true });
    expect(await send(true)).toBe("ok");
    await principal.surveys.setRules({ ...rules, namedStudents: false });
    expect(await send(true)).toBe("BAD_REQUEST");
  });

  it("deletes a survey, its invites and its answers the day after its 2 years are up, by the school's date", async () => {
    const t = index.schoolSchema;
    const db = index.schoolDb(dbs.url("a"));
    const { purgeOldSurveys } = await import("./surveys.ts");
    const principal = as(DEMO.principal);
    const send = (title: string) =>
      principal.surveys.create({
        title,
        audience: { kind: "staff" },
        questions,
        closesOn: "2026-12-18",
      });
    const old = await send("Old");
    const recent = await send("Recent");
    await as(DEMO.teacher).surveys.answer({ id: old.id, answers: [1, 0, null] });
    const lastDay = (id: string, closesOn: string) =>
      db.update(t.survey).set({ closesOn }).where(eq(t.survey.id, id));
    // The school's today is 2026-12-09 (FAKE_SCHOOL_NOW): the sheet says "kept until" 2 years after
    // the last day, so a survey is still there on that day and gone the day after.
    await lastDay(old.id, "2024-12-08");
    await lastDay(recent.id, "2024-12-09");

    await purgeOldSurveys(db);
    const ids = [old.id, recent.id];
    const left = await db
      .select({ id: t.survey.id })
      .from(t.survey)
      .where(inArray(t.survey.id, ids));
    expect(left.map((s) => s.id)).toEqual([recent.id]);
    const invites = await db
      .select({ id: t.surveyInvite.surveyId })
      .from(t.surveyInvite)
      .where(eq(t.surveyInvite.surveyId, old.id));
    const answers = await db
      .select({ id: t.surveyResponse.id })
      .from(t.surveyResponse)
      .where(eq(t.surveyResponse.surveyId, old.id));
    expect([invites, answers]).toEqual([[], []]);
  });
});
