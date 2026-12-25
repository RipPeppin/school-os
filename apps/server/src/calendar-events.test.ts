// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Issue 819: one event over Calendar, its
// change, delete and Undo, and the one-event file for a phone, for each role.
import { ORPCError } from "@orpc/client";
import type { ApiClient, SchoolEventInput, SectionId } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

describePostgres("a calendar event on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  const dbs = suiteDatabases("w819");
  const HOST = "localhost";
  const range = { from: "2026-12-01", to: "2026-12-31" };

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    app = (await import("./app.ts")).app;
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: HOST, databaseUrl: dbs.url("school") });
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = serverAs(() => app, HOST);
  const failure = async (p: Promise<unknown>) => {
    const error = await p.then(
      () => undefined,
      (e: unknown) => e,
    );
    return error instanceof ORPCError
      ? { code: error.code, message: error.message, data: error.data as unknown }
      : "ok";
  };
  const code = async (p: Promise<unknown>) => {
    const got = await failure(p);
    return got === "ok" ? got : got.code;
  };
  const event: SchoolEventInput = {
    title: "Winter concert",
    kind: "event",
    startsAt: "2026-12-17T17:00:00",
    endsAt: "2026-12-17T18:30:00",
    allDay: false,
    audience: { scope: "school" },
  };
  const add = (change: Partial<SchoolEventInput> = {}) =>
    as(DEMO.office).calendar.saveSchoolEvent({ ...event, ...change });
  const ics = async (client: ApiClient, eventId: string, date?: string) =>
    (await client.calendar.feed({ scope: "event", eventId, date })).ics;
  const uids = (file: string) => file.split("\r\n").filter((line) => line.startsWith("UID:"));

  it("answers someone who may not see it as for one that doesn't exist", async () => {
    // A class the parent's children don't take.
    const theirs = new Set((await as(DEMO.parent).calendar.sections()).map((s) => s.id));
    const other = (await as(DEMO.office).core.sections({})).find((s) => !theirs.has(s.id))!;
    const hidden = await add({
      title: "Hidden class trip",
      audience: { scope: "section", sectionId: other.id },
    });
    const own = await as(DEMO.teacher).calendar.createPersonal({
      title: "Hidden dentist",
      date: "2026-12-15",
    });
    for (const id of [hidden.id, own.id]) {
      const parent = as(DEMO.parent).calendar;
      const nothing = await failure(parent.event({ id: "event-never" }));
      expect(nothing).toMatchObject({ code: "NOT_FOUND" });
      expect(await failure(parent.event({ id, date: "2026-12-17" }))).toEqual(nothing);
      expect(await code(parent.feed({ scope: "event", eventId: id }))).toBe("NOT_FOUND");
      expect(await code(parent.deleteEvent({ id }))).toBe("NOT_FOUND");
      expect(await code(parent.restoreEvent({ id }))).toBe("NOT_FOUND");
      expect(await code(parent.updatePersonal({ id, title: "x", date: "2026-12-15" }))).toBe(
        "NOT_FOUND",
      );
    }
    // A teacher may see any class's event, as on Calendar, but not another person's own.
    expect((await as(DEMO.teacher).calendar.event({ id: hidden.id })).mayChange).toBe(false);
    expect(await code(as(DEMO.office).calendar.event({ id: own.id }))).toBe("NOT_FOUND");
  });

  it("lets only the office change a shared event, and never over a newer change unasked", async () => {
    const office = as(DEMO.office).calendar;
    const made = await add();
    for (const id of [DEMO.parent, DEMO.student612, DEMO.teacher]) {
      const seen = await as(id).calendar.event({ id: made.id });
      expect(seen).toMatchObject({ mayChange: false, event: { title: "Winter concert" } });
      expect(seen.version).toBeUndefined();
      expect(await code(as(id).calendar.deleteEvent({ id: made.id }))).toBe("FORBIDDEN");
    }
    const { version, mayChange } = await office.event({ id: made.id });
    expect(mayChange).toBe(true);
    await office.saveSchoolEvent({ ...event, id: made.id, title: "Moved", version });
    const mine = { ...event, id: made.id, title: "Mine", version };
    expect(await failure(office.saveSchoolEvent(mine))).toMatchObject({
      data: { reason: "recordChanged" },
    });
    // The same save sent again after a lost answer is not a clash.
    expect(await code(office.saveSchoolEvent({ ...mine, title: "Moved" }))).toBe("ok");
    expect((await office.event({ id: made.id })).event.title).toBe("Moved");
  });

  it("keeps a person's own event theirs to change, delete and bring back", async () => {
    const student = as(DEMO.student612).calendar;
    const made = await student.createPersonal({
      title: "Study",
      date: "2026-12-15",
      time: "17:00",
    });
    const { version, mayChange } = await student.event({ id: made.id });
    expect(mayChange).toBe(true);
    await student.updatePersonal({
      id: made.id,
      title: "Study more",
      date: "2026-12-16",
      version,
    });
    expect(
      await failure(
        student.updatePersonal({ id: made.id, title: "Old", date: "2026-12-15", version }),
      ),
    ).toMatchObject({ data: { reason: "recordChanged" } });
    // An old link with the day it was on still opens it.
    expect((await student.event({ id: made.id, date: "2026-12-15" })).event).toMatchObject({
      title: "Study more",
      startsAt: "2026-12-16T00:00:00",
      allDay: true,
    });
    await student.deleteEvent({ id: made.id });
    expect(await code(student.event({ id: made.id }))).toBe("NOT_FOUND");
    expect(await code(as(DEMO.office).calendar.restoreEvent({ id: made.id }))).toBe("NOT_FOUND");
    await student.restoreEvent({ id: made.id });
    expect((await student.event({ id: made.id })).event.title).toBe("Study more");
  });

  it("brings a deleted shared event back as it was, and never over a later change", async () => {
    const office = as(DEMO.office).calendar;
    const principal = as(DEMO.principal);
    const made = await add({
      title: "Science fair night",
      startsAt: "2027-01-21T17:00:00",
      endsAt: "2027-01-21T19:00:00",
    });
    const weekOf = "2027-01-11";
    await principal.memo.add({
      weekOf,
      heading: "Science fair",
      body: "Come.",
      audience: { scope: "school", to: "both" },
      when: { kind: "event", eventId: made.id },
    });
    await principal.memo.publish({ weekOf });
    const linked = async () =>
      (await as(DEMO.parent).memo.week({ weekOf })).items.find((i) => i.heading === "Science fair")
        ?.when;
    expect(await linked()).toMatchObject({ eventId: made.id });
    const before = await ics(as(DEMO.parent), made.id);
    const address = await principal.calendar.event({ id: made.id });

    await office.deleteEvent({ id: made.id });
    // A second press, or a lost answer.
    await office.deleteEvent({ id: made.id });
    expect(await code(as(DEMO.parent).calendar.event({ id: made.id }))).toBe("NOT_FOUND");
    expect(await code(ics(as(DEMO.parent), made.id))).toBe("NOT_FOUND");
    expect(await as(DEMO.parent).core.search({ query: "Science fair night" })).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ id: made.id })]),
    );
    expect(await linked()).toBeUndefined();

    await office.restoreEvent({ id: made.id });
    expect(await principal.calendar.event({ id: made.id })).toEqual(address);
    expect(uids(await ics(as(DEMO.parent), made.id))).toEqual(uids(before));
    expect(await linked()).toMatchObject({ eventId: made.id, event: { startsAt: made.startsAt } });

    await principal.calendar.saveSchoolEvent({ ...event, id: made.id, title: "Changed since" });
    await office.restoreEvent({ id: made.id });
    expect((await office.event({ id: made.id })).event.title).toBe("Changed since");

    const t = index.schoolSchema;
    const school = await index.controlDb.select().from(index.controlSchema.school);
    const audited = await index
      .schoolDb(school[0]!.databaseUrl)
      .select({ action: t.auditEntry.action })
      .from(t.auditEntry)
      .where(eq(t.auditEntry.subjectId, made.id));
    expect(audited.map((a) => a.action)).toContain("calendarEvent.restored");
  });

  it("gives a teacher the grade's other tests that day, with no students or scores", async () => {
    const teacher = as(DEMO.teacher).calendar;
    const mine = (await teacher.sections())[0]!;
    const others = (await teacher.otherSections()).filter((s) => s.gradeLevel === mine.gradeLevel);
    const elsewhere = (await teacher.otherSections()).find(
      (s) => s.gradeLevel !== mine.gradeLevel,
    )!;
    const test = (title: string, sectionId: SectionId) =>
      add({
        title,
        kind: "exam",
        startsAt: "2027-01-12T09:00:00",
        endsAt: "2027-01-12T10:00:00",
        audience: { scope: "section", sectionId },
      });
    const own = await test("My test", mine.id);
    const same = await test("Same grade test", others[0]!.id);
    await test("Another grade test", elsewhere.id);

    const { sameDay, section } = await teacher.event({ id: own.id });
    expect(section).toMatchObject({ courseName: mine.courseName, open: true });
    expect(sameDay).toEqual({
      gradeLevel: mine.gradeLevel,
      tests: [
        {
          id: same.id,
          title: "Same grade test",
          startsAt: "2027-01-12T09:00:00",
          allDay: false,
          courseName: others[0]!.courseName,
        },
      ],
    });
    // Another teacher's class can be looked at, not opened.
    expect((await teacher.event({ id: same.id })).section?.open).toBe(false);
    for (const id of [DEMO.office, DEMO.principal])
      expect((await as(id).calendar.event({ id: own.id })).sameDay).toBeUndefined();
  });

  it("saves one event with the feed's UID, the right days and the school's time", async () => {
    const parent = as(DEMO.parent);
    // A parent's class event names the child, under the same UID as in their feed.
    const work = (await parent.calendar.events(range)).find(
      (e) => e.audience.scope === "section" && e.workKind,
    )!;
    const date = work.startsAt.slice(0, 10);
    const one = await ics(parent, work.id, date);
    const feed = (await parent.calendar.feed({ scope: "me" })).ics;
    expect(uids(one).length).toBeGreaterThan(0);
    for (const uid of uids(one)) expect(feed).toContain(uid);

    const days = await add({
      title: "Break",
      kind: "holiday",
      startsAt: "2026-12-21T00:00:00",
      endsAt: "2026-12-23T00:00:00",
      allDay: true,
    });
    const allDay = await ics(parent, days.id);
    expect(allDay).toContain("DTSTART;VALUE=DATE:20261221");
    expect(allDay).toContain("DTEND;VALUE=DATE:20261224");
    // Late evening in New York is the next day in UTC.
    const late = await add({
      title: "Late",
      startsAt: "2026-12-17T23:30:00",
      endsAt: "2026-12-18T00:30:00",
    });
    expect(await ics(parent, late.id)).toContain("DTSTART:20261218T043000Z");
  });

  it("opens a group's meeting by its day, changed where the group is", async () => {
    const parent = as(DEMO.parent).calendar;
    const meeting = (await parent.events(range)).find((e) => e.id.startsWith("group-meeting-"))!;
    const seen = await parent.event({ id: meeting.id });
    expect(seen).toMatchObject({ mayChange: false, event: { id: meeting.id } });
    expect(seen.event.place).toBeDefined();
    expect(await code(as(DEMO.office).calendar.deleteEvent({ id: meeting.id }))).toBe("NOT_FOUND");
  });

  it("keeps a deleted event for 30 days, then the server's sweep purges it", async () => {
    const { purgeDeletedEvents } = await import("./calendar.ts");
    const { setNow } = await import("./clock.ts");
    const t = index.schoolSchema;
    const db = index.schoolDb(dbs.url("school"));
    const { id } = await add({ title: "Purged concert" });
    await as(DEMO.office).calendar.deleteEvent({ id });
    const kept = () =>
      db.select().from(t.deletedCalendarEvent).where(eq(t.deletedCalendarEvent.id, id));
    const later = (days: number) =>
      setNow(new Date(Date.parse(FAKE_SCHOOL_NOW) + days * 86_400_000).toISOString());
    try {
      later(29);
      await purgeDeletedEvents(db);
      expect(await kept()).toHaveLength(1);
      later(31);
      await purgeDeletedEvents(db);
      expect(await kept()).toEqual([]);
    } finally {
      setNow(FAKE_SCHOOL_NOW);
    }
    expect(await code(as(DEMO.office).calendar.restoreEvent({ id }))).toBe("NOT_FOUND");
  });
});
