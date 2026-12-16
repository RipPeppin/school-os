// Issue 484: survey answers can't be tied to a person through the API, the database rows or small
// groups. The database part needs PostgreSQL (CONTROL_DATABASE_URL, as CI sets it).
import { ORPCError } from "@orpc/server";
import { type SurveyQuestion } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkAnswers, tally } from "./surveys.ts";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

const questions: SurveyQuestion[] = [
  { kind: "agree", text: "I feel safe at school." },
  { kind: "choice", text: "Best day?", options: ["Mon", "Fri"] },
  { kind: "long", text: "Anything else?" },
];

describe("tally", () => {
  it("counts each point, sorts written answers, and hides a question fewer than five answered", () => {
    const rows = [
      [4, 0, "Zebra"],
      [4, 1, null],
      [3, 1, "apple"],
      [0, 1, null],
      [4, null, "Mango"],
    ];
    expect(tally(questions, rows)).toEqual([
      { kind: "counts", answered: 5, counts: [1, 0, 0, 1, 3] },
      { kind: "hidden" },
      { kind: "hidden" },
    ]);
    expect(tally(questions, [...rows, [1, 0, "kiwi"], [2, 0, "Apple"]])[2]).toEqual({
      kind: "texts",
      answered: 5,
      texts: ["Apple", "Mango", "Zebra", "apple", "kiwi"],
    });
  });
});

describe("checkAnswers", () => {
  it("takes one answer of the right kind per question, blank as skipped", () => {
    expect(checkAnswers(questions, [2, 1, "  "])).toEqual([2, 1, null]);
    expect(checkAnswers(questions, [null, null, null])).toEqual([null, null, null]);
  });

  it.each([
    ["too few answers", [1, 1]],
    ["a point past the scale", [5, 1, null]],
    ["an option that isn't there", [1, 2, null]],
    ["text for a scale", ["x", 1, null]],
    ["a number for text", [1, 1, 3]],
  ])("refuses %s", (_name, answers) => {
    expect(checkAnswers(questions, answers)).toBeUndefined();
  });
});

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
    ({ app } = await import("./app.ts"));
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
    // The key is sent on purpose: the server must not save a replay of an answer.
    const student = as(first, { "idempotency-key": "survey-answer-1" });
    expect((await as(first).surveys.list()).toAnswer.map((s) => s.id)).toEqual([id]);
    expect(await code(student.surveys.answer({ id, answers: [9, 1, null] }))).toBe("BAD_REQUEST");
    await student.surveys.answer({ id, answers: [4, 0, "Fridays please"] });
    expect(await code(student.surveys.answer({ id, answers: [0, 0, null] }))).toBe("CONFLICT");
    expect((await as(first).surveys.list()).toAnswer).toEqual([]);
    // No saved replay (it would keep the person beside a hash of the answers), no person in the answer.
    expect(
      await db.select().from(t.idempotentRequest).where(eq(t.idempotentRequest.personId, first!)),
    ).toEqual([]);
    const responses = await db.select().from(t.surveyResponse);
    expect(Object.keys(responses[0]!).toSorted()).toEqual([
      "answers",
      "id",
      "schoolId",
      "surveyId",
    ]);
    expect(JSON.stringify(responses)).not.toContain(first!);

    // While it is open, only the rate: a total that moves after one answer would reveal it.
    expect(await principal.surveys.results({ id })).toEqual({ kind: "open" });
    const run = (await principal.surveys.list()).run.find((s) => s.id === id);
    expect(run).toMatchObject({ invited, answered: 1, closed: false });
    for (const other of others.slice(0, 3))
      await as(other).surveys.answer({ id, answers: [3, null, null] });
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
});
