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
    expect((await as(DEMO.principal).core.inbox()).map((n) => n.title)).toContain(
      "Memo items to check: 1",
    );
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
    expect(await mine(writer, week, "Never checked")).toMatchObject({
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
    const ready = await add(DEMO.principal, week, "Ready");
    at("2028-03-17T20:00:00Z"); // Friday 4:00 pm.
    const { memoItem } = index.schoolSchema;
    const db = await outbox();
    // Holding the waiting item's row stops the send halfway through.
    let sending: Promise<void> | undefined;
    let adding: ReturnType<typeof add> | undefined;
    let editing: ReturnType<ReturnType<typeof as>["memo"]["edit"]> | undefined;
    await db.transaction(async (tx) => {
      await tx.select().from(memoItem).where(eq(memoItem.id, waiting.id)).for("update");
      sending = runMemo();
      await new Promise((done) => setTimeout(done, 700));
      adding = add(DEMO.principal, week, "Meanwhile");
      editing = as(DEMO.principal).memo.edit({
        id: ready.id,
        heading: "Ready",
        body: "Changed.",
        audience: { scope: "school", to: "both" },
        when: { kind: "day", day: "2028-03-01" },
      });
      await new Promise((done) => setTimeout(done, 700));
    });
    await sending;
    expect(await adding).toMatchObject({ weekOf: "2028-03-20" });
    // It went out first, so the new date changes a published item and moves nothing.
    expect(await editing).toMatchObject({ weekOf: week, status: "published" });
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
  const sendBack = (id: string) =>
    as(DEMO.principal).memo.review({ id, decision: { kind: "sendBack", note: "Say where." } });
  /** How often this person was told that an item of the week needs a change. */
  const toldToChange = async (id: string, weekOf: string) =>
    (await told(id, weekOf)).filter((title) => title.startsWith("A memo item needs a change"))
      .length;

  it("after a long gap an item whose date has passed is held where it is", async () => {
    const principal = as(DEMO.principal);
    at("2028-11-13T13:00:00Z");
    const first = "2028-11-13";
    const event = await eventOn("Fair", "2028-11-17T17:00:00", "2028-11-17T19:00:00");
    await addAbout(DEMO.principal, first, "Dated", "2028-11-18");
    await about(DEMO.principal, first, "Linked", event.id);
    await addAbout(DEMO.principal, first, "Still ahead", "2028-12-20");
    await add(DEMO.principal, first, "Undated");
    at("2028-11-28T13:00:00Z");
    await runMemo();
    const next = "2028-11-27";
    for (const heading of ["Dated", "Linked"])
      expect(await mine(DEMO.principal, next, heading)).toMatchObject({
        weekOf: first,
        status: "approved",
        held: "past",
      });
    expect(await mine(DEMO.principal, next, "Still ahead")).toMatchObject({
      weekOf: next,
      movedFrom: first,
    });
    at("2028-12-01T21:00:00Z");
    await runMemo();
    const sent = await titles(DEMO.parent, next);
    expect(sent).toEqual(expect.arrayContaining(["Still ahead", "Undated"]));
    expect(sent).not.toContain("Dated");
    expect(sent).not.toContain("Linked");
    await expect(principal.memo.sendPlan({ weekOf: first })).resolves.toMatchObject({ parts: 0 });
  });

  it("with checking off, a sent-back item whose date passed doesn't go out after a words-only edit", async () => {
    const writer = await coach();
    at("2028-12-04T13:00:00Z");
    await set({ check: false });
    const week = "2028-12-04";
    const part = await addAbout(writer, week, "Old date", "2028-12-08");
    await sendBack(part.id);
    at("2028-12-12T13:00:00Z");
    await runMemo();
    const edited = await change(writer, part.id, "Old date", "2028-12-08");
    expect(edited).toMatchObject({ weekOf: "2028-12-11", status: "submitted", held: "past" });
    const now = "2028-12-11";
    const principal = as(DEMO.principal);
    // Approving it doesn't let it go either.
    await principal.memo.review({ id: part.id, decision: { kind: "approve" } });
    const preview = await principal.memo.preview({ weekOf: week, reader: "parent" });
    expect(preview.items.map((i) => i.heading)).not.toContain("Old date");
    expect(await principal.memo.publish({ weekOf: week })).toMatchObject({ published: 0 });
    await fridays("2028-12-15", "2028-12-22");
    expect(await titles(DEMO.parent, week)).not.toContain("Old date");
    expect(await titles(DEMO.parent, now)).not.toContain("Old date");
    await set({ check: true });
  });

  it("an approved item whose event is deleted a minute before the send doesn't go out", async () => {
    at("2029-01-01T13:00:00Z");
    const week = "2029-01-01";
    const event = await eventOn("Concert", "2029-01-20T18:00:00", "2029-01-20T19:00:00");
    const part = await about(DEMO.principal, week, "Concert tickets", event.id);
    expect(part).toMatchObject({ status: "approved" });
    at("2029-01-05T20:59:00Z");
    await as(DEMO.principal).calendar.deleteSchoolEvent({ id: event.id });
    await fridays("2029-01-05", "2029-01-12");
    expect(await titles(DEMO.parent, week)).not.toContain("Concert tickets");
    expect(await titles(DEMO.parent, "2029-01-08")).not.toContain("Concert tickets");
    expect(await mine(DEMO.principal, "2029-01-08", "Concert tickets")).toMatchObject({
      weekOf: week,
      held: "eventGone",
    });
  });

  it("a held item stays on this week's page for its writer and the checkers, told once", async () => {
    const writer = await coach();
    at("2029-02-05T13:00:00Z");
    const week = "2029-02-05";
    const part = await addAbout(writer, week, "Forms due", "2029-02-06");
    const back = await add(writer, week, "Which bus");
    await sendBack(back.id);
    await runMemo();
    await fridays("2029-02-09", "2029-02-16", "2029-02-23");
    at("2029-02-26T13:00:00Z");
    const later = "2029-02-26";
    for (const id of [writer, DEMO.principal]) {
      expect(await mine(id, later, "Forms due")).toMatchObject({ weekOf: week, held: "past" });
      expect(await mine(id, later, "Which bus")).toMatchObject({
        weekOf: week,
        status: "returned",
      });
    }
    // Readers and other weeks' pages don't get them.
    expect(await titles(DEMO.parent, later)).toEqual([]);
    expect(await titles(DEMO.principal, "2029-02-19")).not.toContain("Forms due");
    expect(await toldToChange(writer, week)).toBe(2);
    expect(await toldToChange(DEMO.principal, week)).toBe(0);
    // Fixed, each joins the next open week; checked again, because its writer changed it.
    const fixed = await change(writer, part.id, "Forms due", "2029-03-20");
    expect(fixed).toMatchObject({ weekOf: later, status: "submitted" });
    expect(fixed).not.toHaveProperty("held");
    expect(await change(writer, back.id, "Which bus")).toMatchObject({ weekOf: later });
    await as(DEMO.principal).memo.review({ id: part.id, decision: { kind: "approve" } });
    await fridays("2029-03-02");
    expect(await titles(DEMO.parent, later)).toContain("Forms due");
    expect(await titles(DEMO.parent, later)).not.toContain("Which bus");
  });

  it("removing what holds an item lets it go, and its writer may do that after it is approved", async () => {
    const writer = await coach();
    const principal = as(DEMO.principal);
    at("2029-03-05T13:00:00Z");
    const week = "2029-03-05";
    const part = await addAbout(writer, week, "Picture day", "2029-03-07");
    await principal.memo.review({ id: part.id, decision: { kind: "approve" } });
    expect(await mine(writer, week, "Picture day")).toMatchObject({
      status: "approved",
      held: "past",
    });
    const freed = await change(writer, part.id, "Picture day");
    expect(freed).toMatchObject({ weekOf: week, status: "submitted" });
    expect(freed).not.toHaveProperty("held");
    await principal.memo.review({ id: part.id, decision: { kind: "approve" } });
    await fridays("2029-03-09");
    expect(await titles(DEMO.parent, week)).toContain("Picture day");
  });

  it("the reminder counts only what waits to be checked and can still go", async () => {
    const writer = await coach();
    await (await outbox()).delete(index.schoolSchema.memoItem);
    at("2029-03-19T13:00:00Z");
    const week = "2029-03-19";
    await add(writer, week, "Waiting");
    await addAbout(writer, week, "Over", "2029-03-20");
    await sendBack((await add(writer, week, "Returned")).id);
    at("2029-03-22T20:00:00Z"); // Thursday 4:00 pm, summer time.
    await runMemo();
    expect(await told(DEMO.principal, week)).toEqual([]);
    const reminder = (await as(DEMO.principal).core.inbox()).filter(
      (n) => n.title.startsWith("Memo items to check") && n.body.includes("2029-03-23"),
    );
    expect(reminder).toMatchObject([{ title: "Memo items to check: 1" }]);
  });

  it("says no memo went out only when something was waiting for that week", async () => {
    const writer = await coach();
    const db = await outbox();
    await db.delete(index.schoolSchema.memoItem);
    at("2029-04-02T13:00:00Z");
    await add(DEMO.principal, "2029-04-02", "Once");
    at("2029-04-06T20:00:00Z");
    await runMemo();
    at("2029-04-13T20:00:00Z"); // Nothing was written for this week.
    await runMemo();
    expect(await told(DEMO.principal, "2029-04-09")).toEqual([]);
    await sendBack((await add(writer, "2029-04-16", "Returned only")).id);
    at("2029-04-20T20:00:00Z");
    await runMemo();
    expect(
      (await told(DEMO.principal, "2029-04-16")).filter((n) => n.startsWith("No memo")),
    ).toEqual([]);
  });

  it("compares an event's end with the time the memo goes out", async () => {
    const writer = await coach();
    at("2029-04-23T13:00:00Z");
    const week = "2029-04-23";
    const early = await eventOn("Early", "2029-04-27T09:00:00", "2029-04-27T12:00:00");
    const late = await eventOn("Late", "2029-04-27T18:00:00", "2029-04-27T19:00:00");
    await about(writer, week, "Ends before", early.id);
    await about(writer, week, "Ends after", late.id);
    expect(await mine(writer, week, "Ends before")).toMatchObject({ held: "past" });
    expect(await mine(writer, week, "Ends after")).not.toHaveProperty("held");
  });

  it("tells whoever changes the send day where this week's items go, until the week is done", async () => {
    at("2029-05-08T13:00:00Z"); // Tuesday.
    await runMemo();
    expect(await as(DEMO.principal).memo.settings()).not.toHaveProperty("nextWeekOf");
    expect(await set({ day: 1 })).toMatchObject({ nextWeekOf: "2029-05-14" });
    expect(await as(DEMO.principal).memo.settings()).toMatchObject({ nextWeekOf: "2029-05-14" });
    expect(await set({ day: 5 })).not.toHaveProperty("nextWeekOf");
    await fridays("2029-05-11");
    expect(await as(DEMO.principal).memo.settings()).not.toHaveProperty("nextWeekOf");
  });

  /**
   * Every unsent item is on this week's page or in a coming week, for its writer and for a checker:
   * none is left in a week nobody opens.
   */
  const allInSight = async (writer: string, step: string) => {
    const { memoItem } = index.schoolSchema;
    const rows = (await (await outbox()).select().from(memoItem)).filter(
      (r) => r.status !== "published" && !r.removedAt,
    );
    const { mondayOf } = await import("./memo-schedule.ts");
    const thisWeek = mondayOf(clock.wallTimeIn("America/New_York").slice(0, 10));
    for (const who of [writer, DEMO.principal]) {
      const page = (await as(who).memo.week({})).items.map((i) => i.id);
      const lost = rows.filter((r) => r.weekOf < thisWeek && !page.includes(r.id));
      expect(
        lost.map((r) => r.heading),
        `${step}, seen by ${who}`,
      ).toEqual([]);
    }
  };

  it("leaves no unsent item out of sight, whatever is done to it", async () => {
    const writer = await coach();
    await (await outbox()).delete(index.schoolSchema.memoItem);
    at("2029-06-04T13:00:00Z");
    await set({ auto: false });
    const plain = await add(writer, "2029-06-04", "Plain");
    const back = await add(writer, "2029-06-04", "Back");
    const dated = await addAbout(writer, "2029-06-04", "Dated", "2029-06-06");
    const onward = await add(writer, "2029-06-04", "Onward");
    await allInSight(writer, "add");
    at("2029-06-19T13:00:00Z"); // Two weeks on, and nobody sent it.
    await runMemo();
    await allInSight(writer, "sweep");
    await add(writer, "2029-06-04", "Into a past week");
    await allInSight(writer, "add to a past week");
    await sendBack(back.id);
    await allInSight(writer, "send back");
    // Fixed or approved, it joins this week even if it is held there.
    const fixed = await change(writer, back.id, "Back", "2029-06-18");
    expect(fixed).toMatchObject({ weekOf: "2029-06-18", held: "past" });
    await allInSight(writer, "edit");
    const principal = as(DEMO.principal);
    expect(
      await principal.memo.review({ id: plain.id, decision: { kind: "approve" } }),
    ).toMatchObject({ weekOf: "2029-06-18" });
    expect(await change(DEMO.principal, dated.id, "Dated")).toMatchObject({
      weekOf: "2029-06-18",
    });
    await principal.memo.review({ id: onward.id, decision: { kind: "nextWeek" } });
    await allInSight(writer, "approve, remove date, move on");
    // Removed and put back, and each action undone: still nothing is lost.
    const taken = await as(writer).memo.remove({ id: plain.id });
    await as(writer).memo.undo({ id: plain.id, token: taken.undo! });
    await allInSight(writer, "remove, undo");
    for (const act of [
      () => principal.memo.review({ id: onward.id, decision: { kind: "nextWeek" } }),
      () => sendBack(fixed.id),
      () => principal.memo.remove({ id: dated.id }),
    ]) {
      const done = await act();
      await allInSight(writer, "action");
      await principal.memo.undo({ id: done.id, token: done.undo! });
      await allInSight(writer, "undone");
    }

    // Sending on: a week that has gone out, before any sweep sees what is fixed after it.
    await set({ auto: true });
    at("2029-07-02T13:00:00Z");
    const late = await add(writer, "2029-07-02", "Sent back late");
    await sendBack(late.id);
    await fridays("2029-07-06");
    await allInSight(writer, "sweep after sending");
    at("2029-07-06T22:00:00Z");
    const answered = await change(writer, late.id, "Sent back late", "2029-07-07");
    expect(answered).toMatchObject({ weekOf: "2029-07-09", held: "past" });
    await allInSight(writer, "edit after sending");
    // Removed and held items stay in, whatever the sweeps do.
    await as(writer).memo.remove({ id: plain.id });
    await fridays("2029-07-13");
    expect(await titles(DEMO.parent, "2029-07-09")).not.toContain("Sent back late");
    expect(await titles(DEMO.parent, "2029-07-09")).not.toContain("Plain");
    await allInSight(writer, "sweeps after removing");
  });

  it("tells the writer of a sent-back item at once, sending by hand or not", async () => {
    const writer = await coach();
    await (await outbox()).delete(index.schoolSchema.memoItem);
    at("2029-07-16T13:00:00Z");
    await set({ auto: false });
    const week = "2029-07-16";
    const part = await add(writer, week, "Last week's");
    await addAbout(writer, week, "Only old", "2029-07-17");
    at("2029-07-24T13:00:00Z");
    await sendBack(part.id);
    expect(await toldToChange(writer, week)).toBe(1);
    await runMemo();
    // Once, and nothing for one that just passed its date.
    expect(await toldToChange(writer, week)).toBe(1);
    await set({ auto: true });
  });

  it("moves an item to a memo after this week's, whatever week it was in", async () => {
    const writer = await coach();
    await (await outbox()).delete(index.schoolSchema.memoItem);
    at("2029-09-03T13:00:00Z");
    await set({ auto: false });
    /** An approved item and an unchecked one, both dated before any memo still to come. */
    const pair = async (weekOf: string) => [
      await addAbout(DEMO.principal, weekOf, "Approved", "2029-09-01"),
      await addAbout(writer, weekOf, "Unchecked", "2029-09-01"),
    ];
    const past = await pair("2029-09-03");
    const gone = await pair("2029-09-10");
    await add(DEMO.principal, "2029-09-10", "Sent");
    at("2029-09-11T13:00:00Z");
    await as(DEMO.principal).memo.publish({ weekOf: "2029-09-10" });
    at("2029-09-18T13:00:00Z");
    const now = await pair("2029-09-17");
    const coming = await pair("2029-09-24");
    for (const item of [...past, ...gone, ...now, ...coming]) {
      const moved = await as(DEMO.principal).memo.review({
        id: item.id,
        decision: { kind: "nextWeek" },
      });
      const after = item.weekOf === "2029-09-24" ? "2029-10-01" : "2029-09-24";
      expect(moved.weekOf, `${item.heading} of ${item.weekOf}`).toBe(after);
    }
    await set({ auto: true });
  });

  /** An empty memo, sending by hand, on `monday` morning. */
  const fresh = async (monday: string) => {
    await (await outbox()).delete(index.schoolSchema.memoItem);
    at(`${monday}T13:00:00Z`);
    await set({ auto: false, check: true, allStaff: true });
  };
  const item = async (who: string, id: string) =>
    (await as(who).memo.week({})).items.find((i) => i.id === id);
  const review = (id: string, kind: "approve" | "nextWeek") =>
    as(DEMO.principal).memo.review({ id, decision: { kind } });
  const undo = (who: string, id: string, token: string | undefined) =>
    as(who).memo.undo({ id, token: token ?? "" });

  it("lets every staff member add a part, and only checkers check it (issue 857)", async () => {
    await fresh("2030-01-07");
    const week = "2030-01-07";
    for (const who of [DEMO.teacher, DEMO.office, DEMO.billing, DEMO.principal])
      expect(await code(add(who, week, `By ${who}`))).toBe("ok");
    for (const who of [DEMO.parent, DEMO.studentHigh])
      expect(await code(add(who, week, "x"))).toBe("FORBIDDEN");
    const part = await add(DEMO.teacher, week, "Mine", { scope: "school", to: "parents" });
    expect(part.status).toBe("submitted");
    // Nobody but its writer and the checkers reads it until it goes out.
    for (const who of [DEMO.parent, DEMO.office, DEMO.billing])
      expect(await item(who, part.id)).toBeUndefined();
    expect(await as(DEMO.teacher).memo.week({})).toMatchObject({
      mayContribute: true,
      mayReview: false,
    });
    for (const who of [DEMO.teacher, DEMO.office]) {
      const theirs = who === DEMO.teacher ? "FORBIDDEN" : "NOT_FOUND";
      const decision = { kind: "approve" as const };
      expect(await code(as(who).memo.review({ id: part.id, decision }))).toBe(theirs);
      expect(await code(as(who).memo.publish({ weekOf: week }))).toBe("FORBIDDEN");
    }
    expect(await code(change(DEMO.office, part.id, "Theirs"))).toBe("NOT_FOUND");
    expect(await code(change(DEMO.teacher, part.id, "Mine, better"))).toBe("ok");
    // Staff groups are picked only by those the school already shows them to for this.
    const [group] = await as(DEMO.principal).announcements.staffGroups();
    const toGroup = { scope: "staffGroup", groupId: group!.id } as const;
    expect(await code(as(DEMO.teacher).announcements.staffGroups())).toBe("FORBIDDEN");
    expect(await code(add(DEMO.teacher, week, "x", toGroup))).toBe("FORBIDDEN");
    const moved = await as(DEMO.principal).memo.edit({
      id: part.id,
      heading: "Mine",
      body: "Text.",
      audience: toGroup,
    });
    expect(moved.audience).toEqual(toGroup);
  });

  it("takes parts only from those the school chose, where it says so or checks nothing", async () => {
    const chosen = await coach();
    await fresh("2030-01-14");
    const week = "2030-01-14";
    const before = await add(DEMO.teacher, week, "Before");
    for (const limit of [{ allStaff: false }, { allStaff: true, check: false }]) {
      await set(limit);
      for (const who of [DEMO.teacher, DEMO.office]) {
        expect(await code(add(who, week, "x"))).toBe("FORBIDDEN");
        expect(await as(who).memo.week({})).toMatchObject({ mayContribute: false });
      }
      expect(await code(change(DEMO.teacher, before.id, "x"))).toBe("FORBIDDEN");
      expect(await code(add(chosen, week, "Chosen"))).toBe("ok");
      expect(await code(add(DEMO.principal, week, "Checker"))).toBe("ok");
    }
    await set({ allStaff: true, check: true });
  });

  it("with checking off, what an unchosen writer added still waits for a checker, however it is sent", async () => {
    const chosen = await coach();
    for (const [week, auto] of [
      ["2031-01-06", false],
      ["2031-02-03", true],
    ] as const) {
      await fresh(week);
      const waits = await add(DEMO.teacher, week, "Unchosen");
      await add(chosen, week, "Chosen");
      await add(DEMO.principal, week, "Checker");
      await set({ check: false, auto });
      const principal = as(DEMO.principal);
      expect(await principal.memo.needs()).toMatchObject({ toCheck: 1, checkWeekOf: week });
      expect(await item(DEMO.principal, waits.id)).toMatchObject({ mustCheck: true });
      expect(await principal.memo.sendPlan({ weekOf: week })).toMatchObject({
        parts: 2,
        unchecked: 1,
      });
      let reminded: string[] = [];
      if (auto) {
        // The day before, the checkers hear that it waits.
        at(`${week.slice(0, 8)}06T21:00:00Z`);
        await runMemo();
        reminded = (await principal.core.inbox()).map((n) => n.title);
        at(`${week.slice(0, 8)}07T21:00:00Z`);
        await runMemo();
      } else await principal.memo.publish({ weekOf: week });
      expect(await titles(DEMO.parent, week)).toEqual(["Checker", "Chosen"]);
      expect(reminded.includes("Memo items to check: 1")).toBe(auto);
      // Left unsent, it moved on as any unchecked item does, and still waits.
      const { checkWeekOf: next = "", toCheck } = await principal.memo.needs();
      expect(toCheck).toBe(1);
      const left = (await principal.memo.week({ weekOf: next })).items.find(
        (i) => i.id === waits.id,
      );
      expect(left).toMatchObject({ status: "submitted", movedFrom: week, mustCheck: true });
      await review(waits.id, "approve");
      await principal.memo.publish({ weekOf: next });
      expect(await titles(DEMO.parent, next)).toEqual(["Unchosen"]);
    }
    await set({ auto: false, check: true });
  });

  it("refuses a save made over an older version of an item", async () => {
    await fresh("2031-03-03");
    const own = await add(DEMO.teacher, "2031-03-03", "First");
    const opened = (await item(DEMO.principal, own.id))!.version;
    await change(DEMO.teacher, own.id, "Corrected");
    const save = (version: string | undefined, heading: string) =>
      as(DEMO.principal).memo.edit({
        id: own.id,
        version,
        heading,
        body: "Text.",
        audience: { scope: "school", to: "both" },
      });
    await expect(save(opened, "Old")).rejects.toMatchObject({ data: { reason: "recordChanged" } });
    expect(await item(DEMO.principal, own.id)).toMatchObject({ heading: "Corrected" });
    expect(await code(save((await item(DEMO.principal, own.id))!.version, "Mine"))).toBe("ok");
  });

  it("takes a repeated save, and refuses one over an item that has gone out since", async () => {
    await fresh("2031-03-10");
    const own = await add(DEMO.teacher, "2031-03-10", "First");
    const opened = (await item(DEMO.principal, own.id))!.version;
    const save = (heading: string) =>
      as(DEMO.principal).memo.edit({
        id: own.id,
        version: opened,
        heading,
        body: "Text.",
        audience: { scope: "grade", gradeLevel: 2, to: "parents" },
        when: { kind: "day", day: "2031-03-12" },
      });
    await save("Mine");
    // The reply was lost: the same save again, over the version from before it.
    expect(await code(save("Mine"))).toBe("ok");
    const seen = (await item(DEMO.principal, own.id))!.version;
    await review(own.id, "approve");
    await as(DEMO.principal).memo.publish({ weekOf: "2031-03-10" });
    // Even with nothing changed, its editor hears that it went out before anything is marked.
    await expect(
      as(DEMO.principal).memo.edit({
        id: own.id,
        version: seen,
        heading: "Mine",
        body: "Text.",
        audience: { scope: "grade", gradeLevel: 2, to: "parents" },
        when: { kind: "day", day: "2031-03-12" },
      }),
    ).rejects.toMatchObject({ data: { reason: "recordChanged" } });
  });

  it("refuses once a save over an item sent back since, so the note is read first", async () => {
    await fresh("2031-03-17");
    const own = await add(DEMO.teacher, "2031-03-17", "First");
    const save = (version: string | undefined) =>
      as(DEMO.teacher).memo.edit({
        id: own.id,
        version,
        heading: "First",
        body: "Text.",
        audience: { scope: "school", to: "both" },
      });
    const opened = (await item(DEMO.teacher, own.id))!.version;
    await as(DEMO.principal).memo.review({
      id: own.id,
      decision: { kind: "sendBack", note: "Say when." },
    });
    await expect(save(opened)).rejects.toMatchObject({ data: { reason: "recordChanged" } });
    expect(await code(save((await item(DEMO.teacher, own.id))!.version))).toBe("ok");
  });

  it("removes a part for its writer or a checker until it goes out, and puts it back", async () => {
    await fresh("2030-01-21");
    const week = "2030-01-21";
    const own = await add(DEMO.teacher, week, "Jar");
    const other = await add(DEMO.office, week, "Office's");
    expect(await code(as(DEMO.teacher).memo.remove({ id: other.id }))).toBe("NOT_FOUND");
    const gone = await as(DEMO.teacher).memo.remove({ id: own.id });
    expect(gone).toMatchObject({ removed: true, undo: expect.any(String) });
    // Out of everything: the queue, the count, the send, search and changes.
    expect(await item(DEMO.principal, own.id)).toMatchObject({ removed: true });
    expect(await as(DEMO.principal).memo.needs()).toMatchObject({ toCheck: 1 });
    expect(await as(DEMO.teacher).core.search({ query: "Jar" })).toEqual([]);
    expect(await code(review(own.id, "approve"))).toBe("NOT_FOUND");
    expect(await code(change(DEMO.teacher, own.id, "Jar"))).toBe("NOT_FOUND");
    expect(await code(as(DEMO.teacher).memo.remove({ id: own.id }))).toBe("NOT_FOUND");
    expect(await code(undo(DEMO.office, own.id, gone.undo))).toBe("NOT_FOUND");
    expect(await undo(DEMO.teacher, own.id, gone.undo)).toMatchObject({ status: "submitted" });
    expect(await item(DEMO.teacher, own.id)).not.toHaveProperty("removed");

    // A checker removes anyone's; its writer can't bring that back.
    const taken = await as(DEMO.principal).memo.remove({ id: own.id });
    const notice = await item(DEMO.teacher, own.id);
    expect(notice).toMatchObject({ removed: true });
    expect(notice).not.toHaveProperty("undo");
    expect(await code(undo(DEMO.teacher, own.id, taken.undo))).toBe("FORBIDDEN");
    await review(other.id, "approve");
    await as(DEMO.principal).memo.publish({ weekOf: week });
    expect(await titles(DEMO.parent, week)).toEqual(["Office's"]);
    // The memo went: a removed part stays out of it, and only a checker takes out a sent one.
    expect(await code(undo(DEMO.principal, own.id, taken.undo))).toBe("CONFLICT");
    expect(await item(DEMO.principal, own.id)).toBeUndefined();
    expect(await code(as(DEMO.office).memo.remove({ id: other.id }))).toBe("FORBIDDEN");
  });

  it("undoes each checking action, never over a later change or into a sent memo", async () => {
    await fresh("2030-02-04");
    const week = "2030-02-04";
    const part = await add(DEMO.teacher, week, "Trip");
    const acts = [
      () => review(part.id, "approve"),
      () => sendBack(part.id),
      () => change(DEMO.principal, part.id, "Trip, edited"),
      () => review(part.id, "nextWeek"),
    ];
    for (const act of acts) {
      const done = await act();
      // Offered to checkers only, and only they use it.
      expect(await item(DEMO.teacher, part.id)).not.toHaveProperty("undo");
      expect(await code(undo(DEMO.teacher, part.id, done.undo))).toBe("FORBIDDEN");
      expect(await item(DEMO.principal, part.id)).toMatchObject({ undo: done.undo });
      const back = await undo(DEMO.principal, part.id, done.undo);
      expect(back).toMatchObject({
        status: "submitted",
        weekOf: week,
        heading: "Trip",
        body: "Text.",
      });
      expect(back).not.toHaveProperty("note");
      // Once.
      expect(await code(undo(DEMO.principal, part.id, done.undo))).toBe("CONFLICT");
    }

    // The writer answered after it was sent back: that stays.
    const sentBack = await sendBack(part.id);
    await change(DEMO.teacher, part.id, "Trip, fixed");
    expect(await code(undo(DEMO.principal, part.id, sentBack.undo))).toBe("CONFLICT");
    expect(await item(DEMO.principal, part.id)).toMatchObject({ heading: "Trip, fixed" });

    // Nor after somebody else acted on it.
    const first = await review(part.id, "approve");
    await review(part.id, "nextWeek");
    expect(await code(undo(DEMO.principal, part.id, first.undo))).toBe("CONFLICT");

    // Sent: nothing about it is undone, and what moved on doesn't come back to the sent week.
    const stays = await add(DEMO.teacher, week, "Stays");
    const moved = await add(DEMO.teacher, week, "Moves");
    const checked = await review(stays.id, "approve");
    const later = await review(moved.id, "nextWeek");
    at("2030-02-05T13:00:00Z");
    await as(DEMO.principal).memo.publish({ weekOf: week });
    for (const [id, token] of [
      [stays.id, checked.undo],
      [moved.id, later.undo],
    ] as const)
      expect(await code(undo(DEMO.principal, id, token))).toBe("CONFLICT");
    const next = await as(DEMO.principal).memo.week({ weekOf: "2030-02-11" });
    expect(next.items.find((i) => i.id === moved.id)).not.toHaveProperty("undo");
    expect(await titles(DEMO.parent, week)).toEqual(["Stays"]);
  });

  it("counts for Home what waits to be checked, and each writer's sent-back parts", async () => {
    await fresh("2030-03-04");
    const week = "2030-03-04";
    const one = await add(DEMO.teacher, week, "One");
    await add(DEMO.office, week, "Two");
    await addAbout(DEMO.office, week, "Old date", "2030-03-01");
    const principal = as(DEMO.principal);
    expect(await principal.memo.needs()).toEqual({ toCheck: 2, checkWeekOf: week, sentBack: [] });
    expect(await as(DEMO.teacher).memo.needs()).toEqual({ toCheck: 0, sentBack: [] });
    await sendBack(one.id);
    expect(await principal.memo.needs()).toMatchObject({ toCheck: 1 });
    expect((await as(DEMO.teacher).memo.needs()).sentBack).toMatchObject([
      { heading: "One", note: "Say where." },
    ]);
    expect((await as(DEMO.office).memo.needs()).sentBack).toEqual([]);
    // Whoever can no longer add can't fix it, so nothing waits on them.
    await set({ allStaff: false });
    expect((await as(DEMO.teacher).memo.needs()).sentBack).toEqual([]);
    await set({ allStaff: true });
    await change(DEMO.teacher, one.id, "One");
    expect((await as(DEMO.teacher).memo.needs()).sentBack).toEqual([]);
    // Their writers may not add unchecked, so they still wait with checking off.
    await set({ check: false });
    expect(await principal.memo.needs()).toMatchObject({ toCheck: 2 });
    await set({ check: true });
  });

  /** The school as each migration found it, upgraded in a rolled-back transaction. */
  const upgrade = async (staffChosen: boolean) => {
    const statements = (
      await Promise.all(
        ["0073_memo_schedule", "0074_memo_staff_add", "0077_memo_told"].map(async (name) =>
          (await readFile(new URL(`../drizzle/school/${name}.sql`, import.meta.url), "utf8")).split(
            "--> statement-breakpoint",
          ),
        ),
      )
    ).flat();
    const db = await outbox();
    const rollback = new Error("rollback");
    const read: unknown[] = [];
    const attempt = db.transaction(async (tx) => {
      await tx.execute(sql`drop table memo_week`);
      await tx.execute(
        sql`alter table memo_item drop column moved_from, drop column writer_told, drop column removed_at, drop column undo, drop column told`,
      );
      if (!staffChosen)
        await tx.execute(
          sql`update staff_role set abilities = array_remove(abilities, 'contributeToMemo')`,
        );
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
    return read;
  };

  it("an upgraded school starts with sending by itself off; a school added later has it on", async () => {
    await coach();
    // It made a role to add memo items, so it keeps its chosen people.
    expect(await upgrade(true)).toEqual([
      { ...DEFAULT_MEMO_SETTINGS, auto: false, allStaff: false },
      DEFAULT_MEMO_SETTINGS,
    ]);
    // It chose nobody, so it gets the new default.
    expect(await upgrade(false)).toEqual([
      { ...DEFAULT_MEMO_SETTINGS, auto: false },
      DEFAULT_MEMO_SETTINGS,
    ]);
  });
});
