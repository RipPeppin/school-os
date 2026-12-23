// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Issue 858: the weekly memo goes out by itself
// at the school's time, once, with only the checked parts. Each test uses weeks of its own.
import { ORPCError } from "@orpc/client";
import { DEFAULT_MEMO_SETTINGS, type MemoAudience, type MemoSettings } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { eq, inArray, like, sql } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

describePostgres("the weekly memo's schedule on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let clock: typeof import("./clock.ts");
  let runMemo: () => Promise<void>;
  /** Makes every attempt to store a notice fail, until called again with false. */
  let breakNotices: (broken: boolean) => void;
  const dbs = suiteDatabases("memo");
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
    breakNotices = (broken) =>
      appModule.setNotifications(
        broken
          ? { ...notifications, store: () => Promise.reject(new Error("notices are down")) }
          : notifications,
      );
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: HOST, databaseUrl: dbs.url("school") });
    const memoSchedule = await import("./memo-schedule.ts");
    runMemo = async () => {
      const school = await index.schoolForHost(HOST);
      await memoSchedule.runMemo(school!, notifications);
    };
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
  const at = (instant: string) => clock.setNow(instant);
  /** Notice titles this person has about the week. */
  const told = async (id: string, weekOf: string) =>
    (await as(id).core.inbox()).map((n) => n.title).filter((title) => title.includes(weekOf));
  const titles = async (id: string, weekOf: string) =>
    (await as(id).memo.week({ weekOf })).items.map((i) => i.heading).toSorted();
  const add = (
    who: string,
    weekOf: string,
    heading: string,
    audience: MemoAudience = { scope: "school", to: "both" },
  ) => as(who).memo.add({ weekOf, heading, body: "Text.", audience });
  const set = (change: Partial<MemoSettings>) => as(DEMO.principal).memo.setSettings(change);
  const outbox = async () => {
    const school = await index.schoolForHost(HOST);
    return school!.db;
  };

  /** A contributor who checks nothing: the homeroom teacher, given the role once. */
  let contributor: Promise<string> | undefined;
  const coach = () =>
    (contributor ??= (async () => {
      const principal = as(DEMO.principal);
      const role = await principal.core.saveRole({
        name: "Memo contributor",
        abilities: ["contributeToMemo"],
        confirmed: true,
      });
      await principal.core.giveRole({
        roleId: role.id,
        personId: DEMO.homeroomTeacher,
        scope: { kind: "school" },
      });
      return DEMO.homeroomTeacher;
    })());

  it("a new school sends by itself on Friday at 4:00 pm; only settings managers change it, on the record", async () => {
    at("2026-09-28T12:00:00Z");
    expect(await as(DEMO.principal).memo.settings()).toEqual(DEFAULT_MEMO_SETTINGS);
    for (const id of [DEMO.teacher, DEMO.office, DEMO.parent]) {
      expect(await code(as(id).memo.settings())).toBe("FORBIDDEN");
      expect(await code(as(id).memo.setSettings({ auto: false }))).toBe("FORBIDDEN");
    }
    await set({ time: "15:00" });
    await set({ time: "15:00" });
    await set({ time: "16:00" });
    const { auditEntry } = index.schoolSchema;
    const entries = await (
      await outbox()
    )
      .select()
      .from(auditEntry)
      .where(eq(auditEntry.action, "memoSettings.changed"));
    // Saving the same value again changes nothing and logs nothing.
    expect(entries).toHaveLength(2);
  });

  it("sends only checked parts, once, and moves the rest where their writers see them", async () => {
    const writer = await coach();
    at("2026-10-05T12:00:00Z");
    const week = "2026-10-05";
    await add(DEMO.principal, week, "Checked");
    await add(writer, week, "Unchecked");
    // A minute before Friday 4:00 pm in New York: nothing yet.
    at("2026-10-09T19:59:00Z");
    await runMemo();
    expect(await titles(DEMO.parent, week)).toEqual([]);

    // Three sweeps at once, and one after a restart: one memo, one notice each.
    at("2026-10-09T20:00:00Z");
    await Promise.all([runMemo(), runMemo(), runMemo()]);
    await runMemo();
    expect(await titles(DEMO.parent, week)).toEqual(["Checked"]);
    expect(await told(DEMO.parent, week)).toEqual([`Memo, week of ${week}`]);

    expect(await titles(DEMO.parent, "2026-10-12")).toEqual([]);
    const mine = await as(writer).memo.week({ weekOf: week });
    expect(mine.items.find((i) => i.heading === "Unchecked")).toMatchObject({
      weekOf: "2026-10-12",
      movedFrom: week,
      status: "submitted",
    });
    expect(mine.schedule).toMatchObject({ state: "sent", at: "2026-10-09T16:00:00" });
    // The week is closed: a new part, even a reviewer's, goes to the next memo.
    expect(await add(DEMO.principal, week, "Afterwards")).toMatchObject({ weekOf: "2026-10-12" });
    const { auditEntry } = index.schoolSchema;
    const sent = await (
      await outbox()
    )
      .select()
      .from(auditEntry)
      .where(eq(auditEntry.action, "memo.sent"));
    expect(sent).toMatchObject([{ actorId: "system", details: { weekOf: week, parts: 1 } }]);
  });

  it("reminds the checkers once, the day before, only when parts wait", async () => {
    const writer = await coach();
    at("2026-11-02T13:00:00Z");
    const week = "2026-11-02";
    await add(DEMO.principal, week, "Checked already");
    /** This week's reminders in the inbox. */
    const reminders = async (id: string) =>
      (await as(id).core.inbox()).filter(
        (n) => n.title.startsWith("Memo items") && n.body.includes("2026-11-06"),
      );
    at("2026-11-05T21:30:00Z"); // Thursday 4:30 pm, standard time.
    await runMemo();
    expect(await told(DEMO.principal, week)).toEqual([]);
    // A part a reviewer's colleague left waiting, added before Thursday's cut-off.
    at("2026-11-05T15:00:00Z");
    await add(writer, week, "Waiting");
    at("2026-11-05T21:30:00Z");
    await runMemo();
    await runMemo();
    expect(await reminders(DEMO.principal)).toMatchObject([{ title: "Memo items to check: 1" }]);
    expect(await reminders(writer)).toEqual([]);
  });

  it("sends nothing when nothing is checked, and tells the checkers", async () => {
    const writer = await coach();
    at("2026-11-23T13:00:00Z");
    const week = "2026-11-23";
    await add(writer, week, "Never checked");
    at("2026-11-27T21:00:00Z");
    await runMemo();
    expect(await told(DEMO.principal, week)).toEqual([`No memo went out, week of ${week}`]);
    expect(await told(DEMO.parent, week)).toEqual([]);
    expect((await as(writer).memo.week({ weekOf: week })).items[0]).toMatchObject({
      weekOf: "2026-11-30",
      movedFrom: week,
    });
  });

  it("skips a week whose school days are all holidays, keeping its parts for the next", async () => {
    at("2026-12-28T13:00:00Z");
    const week = "2026-12-28";
    await as(DEMO.principal).calendar.saveSchoolEvent({
      title: "Break",
      kind: "holiday",
      startsAt: "2026-12-28T00:00:00",
      endsAt: "2027-01-01T23:59:00",
      allDay: true,
      audience: { scope: "school" },
    });
    await add(DEMO.principal, week, "Waits out the break");
    expect((await as(DEMO.principal).memo.week({ weekOf: week })).schedule?.noSchool).toBe(true);
    at("2027-01-01T21:00:00Z");
    await runMemo();
    expect(await told(DEMO.parent, week)).toEqual([]);
    const next = await as(DEMO.principal).memo.week({ weekOf: "2027-01-04" });
    expect(next.items.map((i) => [i.heading, i.status])).toContainEqual([
      "Waits out the break",
      "approved",
    ]);
  });

  it("sends up to a day late, and after that only says it didn't", async () => {
    at("2027-01-18T13:00:00Z");
    await add(DEMO.principal, "2027-01-18", "A day late");
    at("2027-01-23T20:00:00Z"); // Saturday 3:00 pm, 23 hours late.
    await runMemo();
    expect(await titles(DEMO.parent, "2027-01-18")).toEqual(["A day late"]);

    at("2027-02-08T13:00:00Z");
    await add(DEMO.principal, "2027-02-08", "Too late");
    at("2027-02-13T22:00:00Z"); // 25 hours late.
    await runMemo();
    await runMemo();
    expect(await titles(DEMO.parent, "2027-02-08")).toEqual([]);
    expect(await told(DEMO.principal, "2027-02-08")).toEqual([
      "The memo didn't go out, week of 2027-02-08",
    ]);
    // Its items moved to a memo still to come, so there is nothing left to send for that week.
    expect(await titles(DEMO.principal, "2027-02-15")).toContain("Too late");
    expect(await as(DEMO.principal).memo.publish({ weekOf: "2027-02-08" })).toMatchObject({
      published: 0,
    });
  });

  it("keeps the school's clock time across daylight saving, and sends once", async () => {
    // Sunday 2:30 am doesn't exist on 14 March 2027: it goes out as soon as the clocks have moved.
    at("2027-03-08T13:00:00Z");
    await set({ day: 7, time: "02:30" });
    await add(DEMO.principal, "2027-03-08", "Spring");
    at("2027-03-14T06:59:00Z"); // 1:59 am EST
    await runMemo();
    expect(await titles(DEMO.parent, "2027-03-08")).toEqual([]);
    at("2027-03-14T07:00:00Z"); // 3:00 am EDT
    await runMemo();
    expect(await titles(DEMO.parent, "2027-03-08")).toContain("Spring");

    // 1:30 am happens twice on 7 November 2027.
    at("2027-11-01T13:00:00Z");
    await set({ time: "01:30" });
    await add(DEMO.principal, "2027-11-01", "Autumn");
    at("2027-11-07T05:30:00Z");
    await runMemo();
    await add(DEMO.principal, "2027-11-08", "Not yet");
    at("2027-11-07T06:30:00Z");
    await runMemo();
    expect(await told(DEMO.parent, "2027-11-01")).toEqual(["Memo, week of 2027-11-01"]);
    await set({ day: 5, time: "16:00" });
  });

  it("never fires for a time already past when sending by itself is turned on or moved", async () => {
    at("2027-04-05T12:00:00Z");
    await set({ auto: false });
    await add(DEMO.principal, "2027-04-05", "By hand");
    at("2027-04-09T21:00:00Z"); // Friday 5:00 pm
    await runMemo();
    expect(await titles(DEMO.parent, "2027-04-05")).toEqual([]);
    await set({ auto: true });
    await runMemo();
    expect(await titles(DEMO.parent, "2027-04-05")).toEqual([]);
    const { schedule } = await as(DEMO.principal).memo.week({ weekOf: "2027-04-05" });
    expect(schedule).toMatchObject({ state: "missed" });
    expect(schedule).not.toHaveProperty("sendsAt");
    expect(await titles(DEMO.principal, "2027-04-12")).toContain("By hand");
  });

  it("after the last time to add, a contributor's part waits for the next memo", async () => {
    const writer = await coach();
    at("2027-05-06T18:59:00Z"); // Thursday 2:59 pm
    expect(await add(writer, "2027-05-03", "In time")).toMatchObject({ weekOf: "2027-05-03" });
    at("2027-05-06T19:00:00Z");
    expect(await add(writer, "2027-05-03", "Too late")).toMatchObject({ weekOf: "2027-05-10" });
    expect(await add(DEMO.principal, "2027-05-03", "The office")).toMatchObject({
      weekOf: "2027-05-03",
    });
  });

  it("reads a last time to add that falls after sending as the sending time, or the week before", async () => {
    const { addByAt } = await import("./memo-schedule.ts");
    const s = { ...DEFAULT_MEMO_SETTINGS, day: 4, time: "14:30" };
    expect(addByAt("2027-06-07", { ...s, addByDay: 4 })).toBe("2027-06-10T14:30:00");
    expect(addByAt("2027-06-07", { ...s, addByDay: 3 })).toBe("2027-06-09T15:00:00");
    expect(addByAt("2027-06-07", { ...s, addByDay: 5 })).toBe("2027-06-04T15:00:00");
  });

  it("sends now once: it says who gets it, and the schedule doesn't send again", async () => {
    const writer = await coach();
    at("2027-06-07T12:00:00Z");
    const week = "2027-06-07";
    const principal = as(DEMO.principal);
    await add(DEMO.principal, week, "Now");
    await add(writer, week, "Later");
    for (const id of [writer, DEMO.teacher, DEMO.parent]) {
      expect(await code(as(id).memo.sendPlan({ weekOf: week }))).toBe("FORBIDDEN");
      expect(await code(as(id).memo.publish({ weekOf: week }))).toBe("FORBIDDEN");
    }
    const plan = await principal.memo.sendPlan({ weekOf: week });
    expect(plan).toMatchObject({ parts: 1, unchecked: 1, staff: 0 });
    expect(plan.parents).toBeGreaterThan(0);
    expect(await principal.memo.publish({ weekOf: week })).toEqual({ published: 1, moved: 1 });
    // The plan counted the people the notices went to.
    const { notice } = index.schoolSchema;
    const rows = await (
      await outbox()
    )
      .select()
      .from(notice)
      .where(like(notice.title, `Memo, week of ${week}`));
    expect(rows).toHaveLength(plan.parents + plan.students);
    expect(new Set(rows.map((r) => r.recipientId)).size).toBe(rows.length);

    expect(await code(principal.memo.publish({ weekOf: week }))).toBe("CONFLICT");
    at("2027-06-11T20:00:00Z");
    await runMemo();
    expect(await told(DEMO.parent, week)).toHaveLength(1);
    expect((await principal.memo.week({ weekOf: week })).schedule?.state).toBe("sent");
  });

  it("previews what each reader would get, by the real audience rules, to checkers only", async () => {
    const writer = await coach();
    at("2027-09-06T12:00:00Z");
    const week = "2027-09-06";
    const principal = as(DEMO.principal);
    const grade = (await as(DEMO.parent).core.me()).students.find(
      (s) => s.id === DEMO.student612,
    )!.gradeLevel!;
    await add(DEMO.principal, week, "everyone");
    await add(DEMO.principal, week, "grade parents", {
      scope: "grade",
      gradeLevel: grade,
      to: "parents",
    });
    await add(DEMO.principal, week, "grade students", {
      scope: "grade",
      gradeLevel: grade,
      to: "students",
    });
    await add(DEMO.principal, week, "other grade", { scope: "grade", gradeLevel: 1, to: "both" });
    await add(DEMO.principal, week, "staff", { scope: "staff" });
    await principal.memo.add({
      weekOf: week,
      heading: "lunch",
      body: "Text.",
      audience: { scope: "school", to: "both" },
      button: "lunch",
    });
    await add(writer, week, "unchecked");

    const preview = async (reader: "parent" | "student" | "staff") =>
      (await principal.memo.preview({ weekOf: week, reader, gradeLevel: grade })).items;
    const headings = async (reader: "parent" | "student" | "staff") =>
      (await preview(reader)).map((i) => i.heading).toSorted();
    expect(await headings("parent")).toEqual(["everyone", "grade parents", "lunch"]);
    expect(await headings("student")).toEqual(["everyone", "grade students", "lunch"]);
    expect(await headings("staff")).toEqual(["everyone", "lunch", "staff"]);
    const button = async (reader: "parent" | "student") =>
      (await preview(reader)).find((i) => i.heading === "lunch")?.button;
    expect(await button("parent")).toEqual({ place: "lunch", usable: true });
    expect(await button("student")).toBeUndefined();
    for (const id of [writer, DEMO.teacher, DEMO.parent])
      expect(await code(as(id).memo.preview({ weekOf: week, reader: "parent" }))).toBe("FORBIDDEN");

    // The student's own memo, once sent, is what their preview showed.
    await principal.memo.publish({ weekOf: week });
    expect(await titles(DEMO.student612, week)).toEqual(["everyone", "grade students", "lunch"]);
  });

  it("where the school checks no parts, they go out as written", async () => {
    const writer = await coach();
    at("2027-10-04T12:00:00Z");
    await set({ check: false });
    const week = "2027-10-04";
    const part = await add(writer, week, "As written");
    expect(part.status).toBe("submitted");
    const edited = await as(writer).memo.edit({
      id: part.id,
      heading: "As changed",
      body: "Text.",
      audience: { scope: "school", to: "both" },
    });
    expect(edited.status).toBe("submitted");
    at("2027-10-08T20:00:00Z");
    await runMemo();
    expect(await titles(DEMO.parent, week)).toContain("As changed");
    await set({ check: true });
  });

  /** One item of a week as its writer sees it, wherever it went. */
  const mine = async (id: string, weekOf: string, heading: string) =>
    (await as(id).memo.week({ weekOf })).items.find((i) => i.heading === heading);

  it("Send it now leaves the week open when its notices can't be stored", async () => {
    at("2028-01-03T13:00:00Z");
    const week = "2028-01-03";
    await add(DEMO.principal, week, "Kept");
    breakNotices(true);
    const failed = await code(as(DEMO.principal).memo.publish({ weekOf: week }));
    breakNotices(false);
    expect(failed).not.toBe("ok");
    expect(await as(DEMO.principal).memo.publish({ weekOf: week })).toMatchObject({ published: 1 });
    expect(await told(DEMO.parent, week)).toHaveLength(1);
  });

  it("a note to the writer never reaches readers", async () => {
    const writer = await coach();
    at("2028-01-10T13:00:00Z");
    await set({ check: false });
    const week = "2028-01-10";
    const part = await add(writer, week, "Noted");
    await as(DEMO.principal).memo.review({
      id: part.id,
      decision: { kind: "sendBack", note: "Private words" },
    });
    await as(writer).memo.edit({
      id: part.id,
      heading: "Noted",
      body: "Better.",
      audience: { scope: "school", to: "both" },
    });
    await as(DEMO.principal).memo.publish({ weekOf: week });
    const [read] = (await as(DEMO.parent).memo.week({ weekOf: week })).items;
    expect(read).toMatchObject({ heading: "Noted" });
    expect(read).not.toHaveProperty("note");
    await set({ check: true });
  });

  it("an item added to a week that sent nothing goes in the next one", async () => {
    at("2028-01-21T21:30:00Z"); // Friday, after the time.
    await runMemo();
    expect(await add(DEMO.principal, "2028-01-17", "After nothing")).toMatchObject({
      weekOf: "2028-01-24",
    });
  });

  it("moving the send time behind this week moves its items on and says so, once", async () => {
    const writer = await coach();
    at("2028-01-31T13:00:00Z");
    const week = "2028-01-31";
    await add(writer, week, "Behind");
    at("2028-02-03T13:00:00Z"); // Thursday.
    await set({ day: 3 });
    await runMemo();
    await runMemo();
    expect(await mine(writer, week, "Behind")).toMatchObject({
      weekOf: "2028-02-07",
      movedFrom: week,
      movedWhy: "missed",
      status: "submitted",
    });
    expect(await told(DEMO.principal, week)).toHaveLength(1);
    expect((await as(writer).memo.week({ weekOf: week })).schedule?.state).toBe("missed");
    await set({ day: 5 });
  });

  it("after weeks switched off, old items move to a memo still to come", async () => {
    const writer = await coach();
    at("2028-02-14T13:00:00Z");
    const week = "2028-02-14";
    await add(DEMO.principal, week, "Checked, then off");
    await add(writer, week, "Waiting, then off");
    at("2028-03-07T13:00:00Z");
    await runMemo();
    for (const heading of ["Checked, then off", "Waiting, then off"])
      expect(await mine(DEMO.principal, "2028-03-06", heading)).toMatchObject({ movedFrom: week });
    for (const old of [week, "2028-02-21"]) {
      const { schedule } = await as(DEMO.principal).memo.week({ weekOf: old });
      expect(schedule).toMatchObject({ state: "missed" });
      expect(schedule).not.toHaveProperty("sendsAt");
    }
  });

  it("an item added while the memo sends is in it or moved on", async () => {
    const writer = await coach();
    at("2028-03-13T13:00:00Z");
    const week = "2028-03-13";
    const waiting = await add(writer, week, "Held");
    await add(DEMO.principal, week, "Ready");
    at("2028-03-17T20:00:00Z"); // Friday 4:00 pm.
    const { memoItem } = index.schoolSchema;
    const db = await outbox();
    // Holding the waiting item's row stops the send halfway through.
    let sending: Promise<void> | undefined;
    let adding: ReturnType<typeof add> | undefined;
    await db.transaction(async (tx) => {
      await tx.select().from(memoItem).where(eq(memoItem.id, waiting.id)).for("update");
      sending = runMemo();
      await new Promise((done) => setTimeout(done, 700));
      adding = add(DEMO.principal, week, "Meanwhile");
      await new Promise((done) => setTimeout(done, 700));
    });
    await sending;
    expect(await adding).toMatchObject({ weekOf: "2028-03-20" });
  }, 20_000);

  it("with checking off, the preview and the count include what waits; on again, it waits", async () => {
    const writer = await coach();
    at("2028-04-03T13:00:00Z");
    const week = "2028-04-03";
    const principal = as(DEMO.principal);
    await add(writer, week, "Written while checked");
    await set({ check: false });
    await add(writer, week, "Written while unchecked");
    const preview = await principal.memo.preview({ weekOf: week, reader: "parent" });
    expect(preview.items).toHaveLength(2);
    expect(await principal.memo.sendPlan({ weekOf: week })).toMatchObject({ parts: 2 });
    await set({ check: true });
    at("2028-04-07T20:00:00Z");
    await runMemo();
    expect(await titles(DEMO.parent, week)).toEqual([]);
  });

  it("turning checking back on holds what nobody checked", async () => {
    const writer = await coach();
    at("2028-04-10T13:00:00Z");
    const week = "2028-04-10";
    await set({ check: false });
    await add(writer, week, "Nobody looked");
    await set({ check: true });
    at("2028-04-14T20:00:00Z");
    await runMemo();
    expect(await titles(DEMO.parent, week)).not.toContain("Nobody looked");
  });

  /** How many memo notices this person has. */
  const memoNotices = async (id: string) =>
    (await as(id).core.inbox()).filter((n) => /memo/i.test(n.title)).length;

  it("turning sending on starts with that week: older items stay, with no notice", async () => {
    const writer = await coach();
    at("2028-05-01T13:00:00Z");
    await set({ auto: false });
    const old = "2028-05-01";
    await add(DEMO.principal, old, "Old approved");
    await add(writer, old, "Old waiting");
    at("2028-09-04T13:00:00Z");
    const before = await memoNotices(DEMO.principal);
    await set({ auto: true });
    const week = "2028-09-04";
    await add(DEMO.principal, week, "This week");
    await runMemo();
    for (const heading of ["Old approved", "Old waiting"])
      expect(await mine(DEMO.principal, old, heading)).toMatchObject({ weekOf: old });
    expect(await memoNotices(DEMO.principal)).toBe(before);
    const { schedule } = await as(DEMO.principal).memo.week({ weekOf: old });
    expect(schedule).toMatchObject({ state: "waiting" });
    expect(schedule).not.toHaveProperty("sendsAt");
    at("2028-09-08T20:00:00Z");
    await runMemo();
    expect(await titles(DEMO.parent, week)).toContain("This week");
    expect(await titles(DEMO.parent, week)).not.toContain("Old approved");
  });

  it("a school created or restored with sending on starts with the week it is first seen", async () => {
    at("2028-10-02T13:00:00Z");
    const old = "2028-10-02";
    await add(DEMO.principal, old, "Before the restore");
    const db = await outbox();
    // As a new or restored school has it: sending on, and no start yet.
    await db.execute(sql`update school set memo_settings = memo_settings - 'since' - 'from'`);
    at("2028-11-06T13:00:00Z");
    await runMemo();
    expect(await mine(DEMO.principal, old, "Before the restore")).toMatchObject({ weekOf: old });
    expect(await told(DEMO.principal, old)).toEqual([]);
  });

  it("after a long gap an item whose date has passed waits for a checker", async () => {
    const principal = as(DEMO.principal);
    const audience = { scope: "school", to: "both" } as const;
    const dated = (weekOf: string, heading: string, day: string) =>
      principal.memo.add({
        weekOf,
        heading,
        body: "Text.",
        audience,
        when: { kind: "day", day },
      });
    at("2028-11-13T13:00:00Z");
    const first = "2028-11-13";
    const event = await principal.calendar.saveSchoolEvent({
      title: "Fair",
      kind: "event",
      startsAt: "2028-11-15T09:00:00",
      endsAt: "2028-11-15T12:00:00",
      allDay: false,
      audience: { scope: "school" },
    });
    await dated(first, "Dated", "2028-11-16");
    await principal.memo.add({
      weekOf: first,
      heading: "Linked",
      body: "Text.",
      audience,
      when: { kind: "event", eventId: event.id },
    });
    await dated(first, "Still ahead", "2028-12-20");
    await add(DEMO.principal, first, "Undated");
    at("2028-11-28T13:00:00Z");
    await runMemo();
    const next = "2028-11-27";
    for (const heading of ["Dated", "Linked"])
      expect(await mine(DEMO.principal, next, heading)).toMatchObject({
        weekOf: next,
        status: "submitted",
        movedFrom: first,
        movedWhy: "past",
      });
    expect(await mine(DEMO.principal, next, "Still ahead")).toMatchObject({ status: "approved" });
    at("2028-12-01T21:00:00Z");
    await runMemo();
    const sent = await titles(DEMO.parent, next);
    expect(sent).toEqual(expect.arrayContaining(["Still ahead", "Undated"]));
    expect(sent).not.toContain("Dated");
    expect(sent).not.toContain("Linked");
  });

  it("with checking off, a passed date still waits for a checker", async () => {
    const writer = await coach();
    at("2028-12-04T13:00:00Z");
    await set({ check: false });
    const first = "2028-12-04";
    for (const heading of ["Held off", "Checked off"])
      await as(writer).memo.add({
        weekOf: first,
        heading,
        body: "Text.",
        audience: { scope: "school", to: "both" },
        when: { kind: "day", day: "2028-12-06" },
      });
    at("2028-12-19T13:00:00Z");
    await runMemo();
    const next = "2028-12-18";
    const principal = as(DEMO.principal);
    const preview = await principal.memo.preview({ weekOf: next, reader: "parent" });
    expect(preview.items.map((i) => i.heading)).not.toContain("Held off");
    const held = await mine(DEMO.principal, next, "Checked off");
    expect(held).toMatchObject({ status: "submitted", movedWhy: "past" });
    const before = await principal.memo.sendPlan({ weekOf: next });
    await principal.memo.review({ id: held!.id, decision: { kind: "approve" } });
    expect(await principal.memo.sendPlan({ weekOf: next })).toMatchObject({
      parts: before.parts + 1,
      // It was held, not about to move, so that count stays.
      unchecked: before.unchecked,
    });
    at("2028-12-22T21:00:00Z");
    await runMemo();
    const sent = await titles(DEMO.parent, next);
    expect(sent).toContain("Checked off");
    expect(sent).not.toContain("Held off");
    await set({ check: true });
  });

  /** Sweeps at Friday 4:00 pm of winter time on each of these dates. */
  const fridays = async (...days: string[]) => {
    for (const day of days) {
      at(`${day}T21:00:00Z`);
      await runMemo();
    }
  };
  const all = { scope: "school", to: "both" } as const;
  const addAbout = (who: string, weekOf: string, heading: string, day: string) =>
    as(who).memo.add({
      weekOf,
      heading,
      body: "Text.",
      audience: all,
      when: { kind: "day", day },
    });
  const change = (who: string, id: string, heading: string, day?: string) =>
    as(who).memo.edit({
      id,
      heading,
      body: "Changed.",
      audience: all,
      ...(day && { when: { kind: "day", day } }),
    });
  const eventOn = (title: string, start: string, end: string) =>
    as(DEMO.principal).calendar.saveSchoolEvent({
      title,
      kind: "event",
      startsAt: start,
      endsAt: end,
      allDay: false,
      audience: { scope: "school" },
    });
  const about = (who: string, weekOf: string, heading: string, eventId: string) =>
    as(who).memo.add({
      weekOf,
      heading,
      body: "Text.",
      audience: all,
      when: { kind: "event", eventId },
    });

  it("an item that waits for a person moves once, then stays until someone changes it", async () => {
    const writer = await coach();
    at("2029-01-01T13:00:00Z");
    const first = "2029-01-01";
    const sentBack = await add(writer, first, "Sent back once");
    await as(DEMO.principal).memo.review({
      id: sentBack.id,
      decision: { kind: "sendBack", note: "Say where." },
    });
    const dated = await addAbout(writer, first, "Over once", "2029-01-03");
    await add(writer, first, "Still unchecked");
    await fridays("2029-01-05", "2029-01-12", "2029-01-19");
    const next = "2029-01-08";
    expect(await mine(writer, next, "Sent back once")).toMatchObject({
      weekOf: next,
      movedWhy: "sentBack",
    });
    expect(await mine(writer, next, "Over once")).toMatchObject({
      weekOf: next,
      movedWhy: "past",
    });
    expect(await mine(writer, "2029-01-22", "Still unchecked")).toMatchObject({
      weekOf: "2029-01-22",
    });
    at("2029-01-23T13:00:00Z");
    const fixed = await change(writer, dated.id, "Over once", "2029-02-20");
    expect(fixed).toMatchObject({ weekOf: "2029-01-22", status: "submitted" });
    expect(fixed).not.toHaveProperty("movedWhy");
    const answered = await change(writer, sentBack.id, "Sent back once");
    expect(answered).toMatchObject({ weekOf: "2029-01-22" });
    expect(answered).not.toHaveProperty("movedWhy");
    // Back to the normal rule: unchecked, so it keeps moving.
    await fridays("2029-01-26");
    expect(await mine(writer, "2029-01-29", "Over once")).toMatchObject({
      weekOf: "2029-01-29",
      movedWhy: "unchecked",
    });
  });

  it("an item whose linked event was deleted waits for a checker", async () => {
    const writer = await coach();
    const principal = as(DEMO.principal);
    at("2029-02-05T13:00:00Z");
    const week = "2029-02-05";
    const concert = await eventOn("Concert", "2029-02-20T18:00:00", "2029-02-20T19:00:00");
    const trip = await eventOn("Trip", "2029-02-21T09:00:00", "2029-02-21T12:00:00");
    const approved = await about(DEMO.principal, week, "Concert tickets", concert.id);
    await principal.calendar.deleteSchoolEvent({ id: concert.id });
    await set({ check: false });
    await about(writer, week, "Trip forms due", trip.id);
    await principal.calendar.deleteSchoolEvent({ id: trip.id });
    const plan = await principal.memo.sendPlan({ weekOf: week });
    const preview = await principal.memo.preview({ weekOf: week, reader: "parent" });
    for (const heading of ["Concert tickets", "Trip forms due"])
      expect(preview.items.map((i) => i.heading)).not.toContain(heading);
    expect(plan.unchecked).toBeGreaterThanOrEqual(2);
    await fridays("2029-02-09", "2029-02-16");
    const next = "2029-02-12";
    for (const heading of ["Concert tickets", "Trip forms due"]) {
      expect(await titles(DEMO.parent, week)).not.toContain(heading);
      expect(await mine(DEMO.principal, next, heading)).toMatchObject({
        weekOf: next,
        status: "submitted",
        movedWhy: "eventGone",
      });
    }
    at("2029-02-19T13:00:00Z");
    const checked = await principal.memo.review({
      id: approved.id,
      decision: { kind: "approve" },
    });
    expect(checked).toMatchObject({ weekOf: "2029-02-19", status: "approved" });
    expect(checked).not.toHaveProperty("movedWhy");
    expect(checked).not.toHaveProperty("when");
    await fridays("2029-02-23");
    expect(await titles(DEMO.parent, "2029-02-19")).toContain("Concert tickets");
    await set({ check: true });
  });

  it("a corrected date clears the reason; a checker moving it again sets the new one", async () => {
    const writer = await coach();
    at("2029-03-05T13:00:00Z");
    const week = "2029-03-05";
    const moved = await addAbout(DEMO.principal, week, "Moved by hand", "2029-03-07");
    expect(
      await as(DEMO.principal).memo.review({ id: moved.id, decision: { kind: "nextWeek" } }),
    ).toMatchObject({ weekOf: "2029-03-12", movedWhy: "past", status: "submitted" });
    await set({ check: false });
    const part = await addAbout(writer, week, "Wrong day", "2029-03-07");
    await as(DEMO.principal).memo.review({ id: part.id, decision: { kind: "nextWeek" } });
    const fixed = await change(writer, part.id, "Wrong day", "2029-03-30");
    expect(fixed).not.toHaveProperty("movedWhy");
    at("2029-03-16T20:00:00Z"); // Friday 4:00 pm, summer time.
    await runMemo();
    expect(await titles(DEMO.parent, "2029-03-12")).toContain("Wrong day");
    await set({ check: true });
  });

  it("says no memo went out only when something was waiting for that week", async () => {
    const writer = await coach();
    const db = await outbox();
    await db.delete(index.schoolSchema.memoItem);
    at("2029-03-19T13:00:00Z");
    await add(DEMO.principal, "2029-03-19", "Once");
    at("2029-03-23T20:00:00Z");
    await runMemo();
    at("2029-03-30T20:00:00Z"); // Nothing was written for this week.
    await runMemo();
    expect(await told(DEMO.principal, "2029-03-26")).toEqual([]);
    const back = await add(writer, "2029-04-02", "Returned only");
    await as(DEMO.principal).memo.review({
      id: back.id,
      decision: { kind: "sendBack", note: "Again." },
    });
    at("2029-04-06T20:00:00Z");
    await runMemo();
    expect(await told(DEMO.principal, "2029-04-02")).toEqual([]);
  });

  it("compares an event's end with the time the memo goes out", async () => {
    const writer = await coach();
    at("2029-04-09T13:00:00Z");
    const week = "2029-04-09";
    const early = await eventOn("Early", "2029-04-20T09:00:00", "2029-04-20T12:00:00");
    const late = await eventOn("Late", "2029-04-20T18:00:00", "2029-04-20T19:00:00");
    await about(writer, week, "Ends before", early.id);
    await about(writer, week, "Ends after", late.id);
    at("2029-04-13T20:00:00Z");
    await runMemo();
    expect(await mine(writer, "2029-04-16", "Ends before")).toMatchObject({ movedWhy: "past" });
    expect(await mine(writer, "2029-04-16", "Ends after")).toMatchObject({
      movedWhy: "unchecked",
    });
  });

  it("tells whoever changes the send day where this week's items go", async () => {
    at("2029-05-08T13:00:00Z"); // Tuesday.
    await runMemo();
    expect(await as(DEMO.principal).memo.settings()).not.toHaveProperty("nextSendsAt");
    const saved = await set({ day: 1 });
    expect(saved).toMatchObject({ nextSendsAt: "2029-05-14T16:00:00" });
    expect(await as(DEMO.principal).memo.settings()).toMatchObject({
      nextSendsAt: "2029-05-14T16:00:00",
    });
    expect(await set({ day: 5 })).not.toHaveProperty("nextSendsAt");
  });

  it("an upgraded school starts with sending by itself off; a school added later has it on", async () => {
    const file = new URL("../drizzle/school/0071_memo_schedule.sql", import.meta.url);
    const statements = (await readFile(file, "utf8")).split("--> statement-breakpoint");
    const db = await outbox();
    const rollback = new Error("rollback");
    const read: unknown[] = [];
    const attempt = db.transaction(async (tx) => {
      await tx.execute(sql`drop table memo_week`);
      await tx.execute(sql`alter table memo_item drop column moved_from, drop column moved_why`);
      await tx.execute(sql`alter table school drop column memo_settings`);
      for (const statement of statements) await tx.execute(sql.raw(statement));
      const { school } = index.schoolSchema;
      const [upgraded] = await tx.select().from(school);
      await tx.insert(school).values({ ...upgraded!, id: "later", memoSettings: undefined });
      const [added] = await tx
        .select()
        .from(school)
        .where(inArray(school.id, ["later"]));
      read.push(upgraded?.memoSettings, added?.memoSettings);
      throw rollback;
    });
    await expect(attempt).rejects.toBe(rollback);
    expect(read).toEqual([{ ...DEFAULT_MEMO_SETTINGS, auto: false }, DEFAULT_MEMO_SETTINGS]);
  });
});
