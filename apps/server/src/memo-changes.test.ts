// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Issue 859: a part changed after the memo went
// out sends a notice only when its day or time differs from what its readers were last told. Each
// test uses a week of its own.
import { ORPCError } from "@orpc/client";
import { PersonId, type MemoAudience, type MemoWhen } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

describePostgres("changes to a memo that went out, on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let clock: typeof import("./clock.ts");
  let runMemo: () => Promise<void>;
  const dbs = suiteDatabases("memo_changes");
  const HOST = "localhost";

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    clock = await import("./clock.ts");
    clock.setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    const appModule = await import("./app.ts");
    app = appModule.app;
    const { createNotifications } = await import("./notifications.ts");
    const notifications = createNotifications({
      schoolFor: index.schoolById,
      enqueue: async () => {},
      email: async () => {},
      signInLink: async () => "link",
    });
    appModule.setNotifications(notifications);
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: HOST, databaseUrl: dbs.url("school") });
    const memoSchedule = await import("./memo-schedule.ts");
    runMemo = async () => {
      const school = await index.schoolForHost(HOST);
      await memoSchedule.runMemo(school!, notifications);
    };
    at("2026-10-26", "12:00");
    await as(DEMO.principal).memo.setSettings({ auto: false });
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = serverAs(() => app, HOST);
  const code = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
    );

  /** A wall time on the school's clock (New York, standard time from November). */
  const at = (date: string, time: string) => clock.setNow(`${date}T${time}:00-05:00`);
  const SCHOOL: MemoAudience = { scope: "school", to: "both" };
  const day = (value: string): MemoWhen => ({ kind: "day", day: value });

  /** A part of `weekOf`'s memo, sent: added and sent by the principal on the Monday at noon. */
  async function sent(weekOf: string, heading: string, when?: MemoWhen, audience = SCHOOL) {
    at(weekOf, "12:00");
    const principal = as(DEMO.principal);
    const item = await principal.memo.add({
      weekOf,
      heading,
      body: "Text.",
      audience,
      ...(when && { when }),
    });
    await principal.memo.publish({ weekOf });
    return item;
  }
  const change = (
    id: string,
    heading: string,
    when?: MemoWhen,
    audience: MemoAudience = SCHOOL,
    body = "Text.",
  ) => as(DEMO.principal).memo.edit({ id, heading, body, audience, ...(when && { when }) });

  /** This person's change notices about the week, oldest first, their text only. */
  const notices = async (id: string, weekOf: string) => {
    const school = await index.schoolForHost(HOST);
    const { notice } = index.schoolSchema;
    const rows = await school!.db
      .select()
      .from(notice)
      .where(
        and(eq(notice.recipientId, PersonId.parse(id)), eq(notice.path, `/memo?week=${weekOf}`)),
      )
      .orderBy(notice.createdAt);
    return rows.filter((n) => /change|تغيير/i.test(n.title)).map((n) => n.body);
  };
  const item = async (id: string, weekOf: string, heading: string) =>
    (await as(id).memo.week({ weekOf })).items.find((i) => i.heading === heading);
  /** The sweep now, and again once ten quiet minutes have passed. */
  const settle = async (date: string, hour = "13") => {
    at(date, `${hour}:00`);
    await runMemo();
    at(date, `${hour}:11`);
    await runMemo();
  };

  it("sends one notice after ten quiet minutes, with the old and new day, in each reader's language", async () => {
    await as(DEMO.parent).core.setLanguage({ language: "ar" });
    const week = "2026-11-02";
    const part = await sent(week, "Trip", day("2026-11-05"));
    at("2026-11-02", "13:00");
    await change(part.id, "Trip", day("2026-11-06"));
    await runMemo();
    at("2026-11-02", "13:09");
    await change(part.id, "Trip", day("2026-11-07"));
    await runMemo();
    at("2026-11-02", "13:15"); // Ten minutes after the first edit, six after the last.
    await runMemo();
    expect(await notices(DEMO.student612, week)).toEqual([]);
    at("2026-11-02", "13:19");
    await Promise.all([runMemo(), runMemo(), runMemo()]);
    await runMemo();
    expect(await notices(DEMO.student612, week)).toEqual([
      "“Trip” moved from Thursday, November 5 to Saturday, November 7.",
    ]);
    const parent = await notices(DEMO.parent, week);
    expect(parent).toHaveLength(1);
    expect(parent[0]).toContain("انتقل «Trip»");
    expect(await item(DEMO.parent, week, "Trip")).toMatchObject({
      editedAt: "2026-11-02T13:09:00",
    });
    await as(DEMO.parent).core.setLanguage({ language: "en" });
  });

  it("sends nothing for a change taken back, or for other changes, which readers still see", async () => {
    const week = "2026-11-09";
    const part = await sent(week, "Meeting", day("2026-11-12"));
    at("2026-11-09", "13:00");
    await change(part.id, "Meeting", day("2026-11-13"));
    await runMemo();
    await change(part.id, "Meeting", day("2026-11-12"));
    await settle("2026-11-09", "14");
    expect(await notices(DEMO.parent, week)).toEqual([]);

    at("2026-11-09", "15:00");
    await change(part.id, "Meeting moved room", day("2026-11-12"), SCHOOL, "Room 2.");
    await settle("2026-11-09", "16");
    expect(await notices(DEMO.parent, week)).toEqual([]);
    expect(await item(DEMO.parent, week, "Meeting moved room")).toMatchObject({
      editedAt: "2026-11-09T15:00:00",
    });
  });

  it("lets only a checker change, take out or put back a part that went out", async () => {
    const week = "2026-11-16";
    at(week, "12:00");
    const author = as(DEMO.teacher);
    const fields = { heading: "Mine", body: "Text.", audience: SCHOOL };
    const mine = await author.memo.add({ weekOf: week, ...fields });
    await as(DEMO.principal).memo.review({ id: mine.id, decision: { kind: "approve" } });
    await as(DEMO.principal).memo.publish({ weekOf: week });
    // Its own writer is refused; anyone else is told there is no such item of theirs.
    for (const [id, refusal] of [
      [DEMO.teacher, "FORBIDDEN"],
      [DEMO.office, "NOT_FOUND"],
      [DEMO.parent, "NOT_FOUND"],
    ] as const) {
      expect(await code(as(id).memo.edit({ id: mine.id, ...fields, body: "Other." }))).toBe(
        refusal,
      );
      expect(await code(as(id).memo.remove({ id: mine.id }))).toBe(refusal);
    }
    const gone = await as(DEMO.principal).memo.remove({ id: mine.id });
    expect(await code(author.memo.undo({ id: mine.id, token: gone.undo ?? "" }))).toBe("FORBIDDEN");
    expect(await code(author.memo.edit({ id: mine.id, ...fields, body: "Back." }))).not.toBe("ok");
  });

  it("tells readers who lose a part without naming it, and tells newcomers nothing", async () => {
    const week = "2026-11-23";
    const part = await sent(week, "Picnic", day("2026-11-27"));
    at("2026-11-23", "13:00");
    await change(part.id, "Secret staff picnic", day("2026-11-27"), { scope: "staff" });
    await settle("2026-11-23");
    expect(await notices(DEMO.parent, week)).toEqual([
      "An item was taken out of your memo. It was on Friday, November 27.",
    ]);
    const view = await as(DEMO.parent).memo.week({ weekOf: week });
    expect(view.items).toEqual([]);
    expect(view.takenOut).toEqual([{ id: part.id }]);
    expect(JSON.stringify(view)).not.toContain("picnic");

    at("2026-11-23", "14:00");
    await change(part.id, "Picnic", day("2026-11-27"));
    await settle("2026-11-23", "15");
    expect((await notices(DEMO.parent, week)).slice(1)).toEqual([
      "“Picnic” is back in the memo, on Friday, November 27.",
    ]);
    expect((await as(DEMO.parent).memo.week({ weekOf: week })).takenOut).toEqual([]);

    // Narrowed and then taken out before anyone was told: its new words stay with its new readers.
    at("2026-11-23", "16:00");
    await change(part.id, "Secret staff picnic", day("2026-11-27"), { scope: "staff" });
    await as(DEMO.principal).memo.remove({ id: part.id });
    await settle("2026-11-23", "17");
    expect((await as(DEMO.parent).memo.week({ weekOf: week })).takenOut).toEqual([{ id: part.id }]);
    expect((await notices(DEMO.parent, week)).join()).not.toContain("picnic");
  });

  it("shows a taken-out part without its text, tells its readers once, and can put it back", async () => {
    const week = "2026-11-30";
    const named = await sent(week, "Bake sale", day("2026-12-03"));
    const principal = as(DEMO.principal);
    const hidden = await principal.memo.add({
      weekOf: "2026-12-07",
      heading: "Unused",
      body: "Text.",
      audience: SCHOOL,
    });
    expect(hidden.status).toBe("approved");
    at("2026-11-30", "13:00");
    const gone = await principal.memo.remove({ id: named.id });
    expect((await as(DEMO.parent).memo.week({ weekOf: week })).takenOut).toEqual([
      { id: named.id, heading: "Bake sale", on: "2026-12-03T00:00:00" },
    ]);
    await settle("2026-11-30", "14");
    await runMemo();
    expect(await notices(DEMO.parent, week)).toEqual([
      "“Bake sale” was taken out of the memo. It was on Thursday, December 3.",
    ]);
    at("2026-11-30", "15:00");
    await principal.memo.undo({ id: named.id, token: gone.undo ?? "" });
    await settle("2026-11-30", "16");
    expect(await notices(DEMO.parent, week)).toContain(
      "“Bake sale” is back in the memo, on Thursday, December 3.",
    );

    // With the heading hidden, neither the page nor the notice says what it was.
    at("2026-11-30", "17:00");
    await principal.memo.remove({ id: named.id, hideHeading: true });
    await settle("2026-11-30", "18");
    const view = await as(DEMO.parent).memo.week({ weekOf: week });
    expect(view.takenOut).toEqual([{ id: named.id, on: "2026-12-03T00:00:00" }]);
    expect(await notices(DEMO.parent, week)).toContain(
      "An item was taken out of your memo. It was on Thursday, December 3.",
    );
  });

  it("follows a linked event with one notice, and says when it is deleted", async () => {
    const week = "2026-12-07";
    const calendar = as(DEMO.principal).calendar;
    const fields = {
      title: "Concert",
      kind: "event" as const,
      allDay: true,
      audience: { scope: "school" as const },
    };
    at(week, "12:00");
    const event = await calendar.saveSchoolEvent({
      ...fields,
      startsAt: "2026-12-10T00:00:00",
      endsAt: "2026-12-10T23:59:00",
    });
    await sent(week, "Concert", { kind: "event", eventId: event.id });
    at(week, "13:00");
    await calendar.saveSchoolEvent({
      ...fields,
      id: event.id,
      startsAt: "2026-12-11T00:00:00",
      endsAt: "2026-12-11T23:59:00",
    });
    await settle(week, "14");
    expect(await notices(DEMO.parent, week)).toEqual([
      "“Concert” moved from Thursday, December 10 to Friday, December 11.",
    ]);
    expect(await item(DEMO.parent, week, "Concert")).toMatchObject({
      editedAt: "2026-12-07T14:11:00",
    });
    at(week, "15:00");
    await calendar.deleteSchoolEvent({ id: event.id });
    await settle(week, "16");
    expect(await notices(DEMO.parent, week)).toContain(
      "“Concert” is no longer on Friday, December 11.",
    );
    expect(await item(DEMO.parent, week, "Concert")).toMatchObject({
      notOn: "2026-12-11T00:00:00",
    });
  });

  it("sends nothing once the old and new day are both over", async () => {
    const week = "2026-12-14";
    const part = await sent(week, "Over", day("2026-12-15"));
    at("2027-01-05", "12:00");
    await change(part.id, "Over", day("2026-12-16"));
    await settle("2027-01-05", "13");
    expect(await notices(DEMO.parent, week)).toEqual([]);
  });

  it("waits as long as the school chose, and records who changed what and that readers were told", async () => {
    await as(DEMO.principal).memo.setSettings({ changeWait: 0 });
    const week = "2027-01-11";
    const part = await sent(week, "Fair", day("2027-01-14"));
    at(week, "13:00");
    await change(part.id, "Fair", day("2027-01-15"));
    await runMemo();
    expect(await notices(DEMO.parent, week)).toHaveLength(1);
    const { auditEntry } = index.schoolSchema;
    const school = await index.schoolForHost(HOST);
    const entries = await school!.db
      .select()
      .from(auditEntry)
      .where(
        and(
          eq(auditEntry.subjectId, part.id),
          inArray(auditEntry.action, ["memo.itemChanged", "memo.changeNotified"]),
        ),
      );
    expect(entries.map((e) => [e.action, e.actorId, e.details])).toEqual(
      expect.arrayContaining([
        ["memo.itemChanged", DEMO.principal, { weekOf: week, heading: "Fair", changed: ["date"] }],
        [
          "memo.changeNotified",
          "system",
          expect.objectContaining({
            before: "2027-01-14T00:00:00",
            after: "2027-01-15T00:00:00",
          }),
        ],
      ]),
    );
    await as(DEMO.principal).memo.setSettings({ changeWait: 10 });
  });
});
