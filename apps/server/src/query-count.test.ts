// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Saving a class's register, starting messages
// to many families and importing many families each take the same number of queries as one (issue 529).
import { IMPORT_COLUMNS, type PersonId } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

describePostgres("query count on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  const dbs = suiteDatabases("querycount");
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
  });
});
