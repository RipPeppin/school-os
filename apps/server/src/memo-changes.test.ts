// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Issue 859: a part changed after the memo went
// out sends a notice only when its day or time differs from what its readers were last told. Each
// test uses a week of its own.
import { ORPCError } from "@orpc/client";
import { PersonId, type Audience, type MemoAudience, type MemoWhen } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { addDays } from "./clock.ts";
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
      editedAt: "2026-12-07T13:00:00",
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

  const db = async () => (await index.schoolForHost(HOST))!.db;
  const calendar = () => as(DEMO.principal).calendar;
  const event = (date: string, audience: Audience, id?: string, times?: [string, string]) =>
    calendar().saveSchoolEvent({
      ...(id && { id }),
      title: "Exam",
      kind: "event",
      allDay: !times,
      audience,
      startsAt: `${date}T${times?.[0] ?? "00:00"}:00`,
      endsAt: `${date}T${times?.[1] ?? "23:59"}:00`,
    });
  const link = (eventId: string): MemoWhen => ({ kind: "event", eventId });
  const GRADE11: Audience = { scope: "grade", gradeLevel: 11 };

  /** A grade 11 student and one of their guardians: inside a grade 11 event's audience. */
  async function inside() {
    const { person, guardianship } = index.schoolSchema;
    const [row] = await (
      await db()
    )
      .select({ student: person.id, guardian: guardianship.guardianId })
      .from(person)
      .innerJoin(guardianship, eq(guardianship.studentId, person.id))
      .where(and(eq(person.gradeLevel, 11), eq(person.disabled, false)))
      .orderBy(person.id, guardianship.guardianId)
      .limit(1);
    return row!;
  }

  /** Everywhere this reader could meet `date` for the week: the page, Home and their notices. */
  async function metOn(id: string, weekOf: string, date: string) {
    const view = await as(id).memo.week({ weekOf });
    const found = JSON.stringify([view.items, view.takenOut, await as(id).memo.needs()]);
    // "February 18", as a notice says it, in either language.
    const said = new Date(`${date}T00:00:00Z`);
    const words = ["en-US", "ar-u-nu-latn"].map((lang) =>
      new Intl.DateTimeFormat(lang, { month: "long", day: "numeric", timeZone: "UTC" }).format(
        said,
      ),
    );
    const bodies = (await notices(id, weekOf)).join("\n");
    return [
      ...(found.includes(date) ? ["page"] : []),
      ...(words.some((w) => bodies.includes(w)) ? ["notice"] : []),
    ];
  }

  // A day only grade 11 may see, in every way it can appear, after each kind of change.
  const changes = {
    sent: async () => {},
    "taken out": async (id: string) => {
      await as(DEMO.principal).memo.remove({ id });
    },
    "event deleted": async (_: string, eventId: string) => {
      await calendar().deleteSchoolEvent({ id: eventId });
    },
    "link removed": async (id: string) => {
      await change(id, "Exam note");
    },
    "event deleted, then taken out": async (id: string, eventId: string) => {
      await calendar().deleteSchoolEvent({ id: eventId });
      await as(DEMO.principal).memo.remove({ id });
    },
  };
  const narrowed = {
    "narrowed, then deleted": changes["event deleted"],
    "narrowed, then taken out": changes["taken out"],
    "narrowed, then unlinked": changes["link removed"],
  };

  it("never shows a restricted day to anyone who couldn't see it, whatever changes", async () => {
    const insiders = await inside();
    const cases = [...Object.entries(changes), ...Object.entries(narrowed)];
    for (const [index_, [name, act]] of cases.entries()) {
      const monday = addDays("2027-02-01", 7 * index_);
      const publicDay = addDays(monday, 2);
      const secret = addDays(monday, 3);
      const later = name.startsWith("narrowed");
      at(monday, "12:00");
      const made = await event(later ? publicDay : secret, later ? { scope: "school" } : GRADE11);
      const part = await sent(monday, "Exam note", link(made.id));
      at(monday, "13:00");
      if (later) {
        // Narrowed and moved after it went: the day before was everyone's, the new one isn't.
        await event(secret, GRADE11, made.id);
        await settle(monday, "14");
        at(monday, "15:00");
      }
      const outside = async (stage: string) => ({
        name,
        stage,
        parent: await metOn(DEMO.parent, monday, secret),
        preview: JSON.stringify(
          await as(DEMO.principal).memo.preview({
            weekOf: monday,
            reader: "parent",
            gradeLevel: 7,
          }),
        ).includes(secret),
      });
      const nothing = (stage: string) => ({ name, stage, parent: [], preview: false });
      expect(await outside("before")).toEqual(nothing("before"));
      await act(part.id, made.id);
      expect(await outside("changed")).toEqual(nothing("changed"));
      await settle(monday, "16");
      expect(await outside("told")).toEqual(nothing("told"));
      // Whoever is in the event's audience still hears of it.
      expect({ name, met: (await metOn(insiders.guardian, monday, secret)).length > 0 }).toEqual({
        name,
        met: true,
      });
    }
  });

  it("previews no part that was taken out", async () => {
    const week = "2027-04-05";
    const part = await sent(week, "Withdrawn words", day("2027-04-08"));
    await as(DEMO.principal).memo.remove({ id: part.id });
    const preview = await as(DEMO.principal).memo.preview({ weekOf: week, reader: "staff" });
    expect(preview.items).toEqual([]);
  });

  it("tells staff about a linked class or grade event exactly when their page shows its day", async () => {
    const { sectionMember } = index.schoolSchema;
    const members = await (await db()).select().from(sectionMember);
    const theirs = members.find((m) => m.personId === DEMO.teacher && m.kind === "teacher")!;
    const staff = [DEMO.principal, DEMO.office, DEMO.teacher, DEMO.homeroomTeacher];
    const some: unknown = expect.any(Boolean);
    // Principal, office, the class's teacher, a teacher without that class.
    const audiences: [string, Audience, unknown[]][] = [
      ["2027-04-12", GRADE11, [true, true, some, some]],
      ["2027-04-19", { scope: "section", sectionId: theirs.sectionId }, [some, true, true, false]],
    ];
    for (const [week, audience, expected] of audiences) {
      at(week, "12:00");
      const made = await event(addDays(week, 2), audience);
      await sent(week, "Class day", link(made.id), { scope: "staff" });
      at(week, "13:00");
      await event(addDays(week, 3), audience, made.id);
      await settle(week, "14");
      const heard = await Promise.all(
        staff.map(async (id) => ({
          id,
          page: (await metOn(id, week, addDays(week, 3))).includes("page"),
          notice: (await notices(id, week)).length > 0,
        })),
      );
      expect(heard.map((h) => h.notice)).toEqual(heard.map((h) => h.page));
      expect(heard.map((h) => h.notice)).toEqual(expected);
    }
  });

  it("lets an item still being edited delay another for an hour at most", async () => {
    const week = "2027-05-03";
    at(week, "12:00");
    const principal = as(DEMO.principal);
    const fields = { weekOf: week, body: "Text.", audience: SCHOOL, when: day("2027-05-07") };
    const busy = await principal.memo.add({ ...fields, heading: "Busy" });
    const still = await principal.memo.add({ ...fields, heading: "Still" });
    await principal.memo.publish({ weekOf: week });
    at(week, "13:00");
    await change(still.id, "Still", day("2027-05-06"));
    for (let minute = 0; minute <= 63; minute += 9) {
      at(week, `${13 + Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`);
      await change(busy.id, "Busy", day(minute % 18 ? "2027-05-05" : "2027-05-06"));
      await runMemo();
    }
    at(week, "14:04");
    await runMemo();
    expect((await notices(DEMO.parent, week)).join()).toContain("“Still” moved");
  });

  it("doesn't keep back a change to something about to happen, or drop it for waiting", async () => {
    const cases: [string, string, string][] = [
      // Week, when the event is deleted, when the sweep next runs.
      ["2027-12-06", "13:55", "13:57"],
      ["2027-12-13", "14:59", "15:05"],
      ["2027-12-20", "13:59", "18:00"],
    ];
    for (const [week, deleted, swept] of cases) {
      at(week, "12:00");
      const made = await event(week, { scope: "school" }, undefined, ["14:00", "15:00"]);
      await sent(week, "Today", link(made.id));
      at(week, deleted);
      await calendar().deleteSchoolEvent({ id: made.id });
      at(week, swept);
      await runMemo();
      expect({ week, told: (await notices(DEMO.parent, week)).length }).toEqual({ week, told: 1 });
    }
  });

  it("measures the wait in real minutes across a clock change", async () => {
    const week = "2027-11-01";
    at(week, "12:00");
    const part = await sent(week, "Autumn", day("2027-11-12"));
    // 1:55 am before the clocks go back, then 1:06 am after: eleven real minutes.
    clock.setNow("2027-11-07T05:55:00Z");
    await change(part.id, "Autumn", day("2027-11-11"));
    await runMemo();
    clock.setNow("2027-11-07T06:06:00Z");
    await runMemo();
    expect(await notices(DEMO.parent, week)).toHaveLength(1);
  });

  it("gives a parent one notice with each child's own item, and leaves out who left", async () => {
    const { person } = index.schoolSchema;
    const conn = await db();
    const week = "2027-11-15";
    const grade = (gradeLevel: number): MemoAudience => ({
      scope: "grade",
      gradeLevel,
      to: "both",
    });
    at(week, "12:00");
    const principal = as(DEMO.principal);
    const add = (heading: string, audience: MemoAudience) =>
      principal.memo.add({
        weekOf: week,
        heading,
        body: "Text.",
        audience,
        when: day("2027-11-18"),
      });
    const young = await add("Young", grade(7));
    const old = await add("Old", grade(10));
    const all = await add("All staff", { scope: "staff" });
    await principal.memo.publish({ weekOf: week });
    const set = (id: string, values: Partial<typeof person.$inferInsert>) =>
      conn
        .update(person)
        .set(values)
        .where(eq(person.id, PersonId.parse(id)));
    // Since it went: one child left, and a member of staff too.
    await set(DEMO.student612, { disabled: true });
    await set(DEMO.office, { disabled: true });
    at(week, "13:00");
    await change(young.id, "Young", day("2027-11-19"), grade(7));
    await change(old.id, "Old", day("2027-11-19"), grade(10));
    await change(all.id, "All staff", day("2027-11-19"), { scope: "staff" });
    await settle(week, "14");
    const parent = await notices(DEMO.parent, week);
    // Two children, two grades: one notice with both lines. The parent of the child who left still
    // hears of that grade, as with every school notice (announcements.ts `recipients`).
    expect(parent).toHaveLength(1);
    expect(parent[0]).toContain("“Old” moved");
    expect(parent[0]).toContain("“Young” moved");
    expect(parent[0]).not.toContain("All staff");
    expect(await notices((await inside()).guardian, week)).toEqual([]);
    expect(await notices(DEMO.student612, week)).toEqual([]);
    expect(await notices(DEMO.office, week)).toEqual([]);
    await set(DEMO.student612, { disabled: false });
    await set(DEMO.office, { disabled: false });
    // A child who moves up a grade since: the old grade's item is no longer theirs to hear about.
    await set(DEMO.studentHigh, { gradeLevel: 11 });
    at(week, "15:00");
    await change(old.id, "Old", day("2027-11-20"), grade(10));
    await settle(week, "16");
    expect(await notices(DEMO.studentHigh, week)).toHaveLength(1);
    await set(DEMO.studentHigh, { gradeLevel: 10 });
  });
});
