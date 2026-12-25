// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Issue 820: one Add event pop-up. Who an
// event reaches, its place and note, a save sent again, and what No school asks of attendance.
import { ORPCError } from "@orpc/client";
import { ErrorData, PersonId, type SchoolEventInput, type SectionId } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

describePostgres("adding a calendar event on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  const dbs = suiteDatabases("w820");
  const HOST = "localhost";
  const range = { from: "2026-12-01", to: "2026-12-31" };
  const today = "2026-12-09";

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
  const code = async (p: Promise<unknown>) => {
    const error = await p.then(
      () => undefined,
      (e: unknown) => e,
    );
    return error instanceof ORPCError ? error.code : error === undefined ? "ok" : "failed";
  };
  const event: SchoolEventInput = {
    title: "Fair",
    kind: "event",
    startsAt: "2026-12-17T17:00:00",
    endsAt: "2026-12-17T18:30:00",
    allDay: false,
    audience: { scope: "school" },
  };
  const add = (change: Partial<SchoolEventInput> = {}) =>
    as(DEMO.office).calendar.saveSchoolEvent({ ...event, ...change });
  const titles = async (personId: PersonId) =>
    (await as(personId).calendar.events(range)).map((e) => e.title);
  const ics = async (personId: PersonId, eventId: string) =>
    (await as(personId).calendar.feed({ scope: "event", eventId })).ics.replaceAll("\r\n ", "");

  it("keeps a place and a note with line breaks, and leaves them unless they are sent", async () => {
    const note = "Doors at 4:30.\nBring a chair; no pets, please \\ thanks";
    const made = await add({ title: "Concert", place: "Main hall", note });
    expect(made).toMatchObject({ place: "Main hall", note });
    const file = await ics(DEMO.parent, made.id);
    expect(file).toContain("LOCATION:Main hall");
    expect(file).toContain(
      "DESCRIPTION:Doors at 4:30.\\nBring a chair\\; no pets\\, please \\\\ thanks",
    );
    const moved = await add({ id: made.id, title: "Concert moved" });
    expect(moved).toMatchObject({ place: "Main hall", note });
    await as(DEMO.office).calendar.deleteEvent({ id: made.id });
    await as(DEMO.office).calendar.restoreEvent({ id: made.id });
    expect((await as(DEMO.parent).calendar.event({ id: made.id })).event).toMatchObject({ note });
    const found = await as(DEMO.parent).core.find({ query: "main hall" });
    expect(JSON.stringify(found)).toContain(made.id);
    const cleared = await add({ id: made.id, place: "", note: "" });
    expect(cleared.place).toBeUndefined();
    expect(cleared.note).toBeUndefined();
  });

  it("never lets a bare carriage return start a line of its own in a phone's file", async () => {
    const made = await add({ title: "Return", note: "one\rATTENDEE:two" });
    expect(await ics(DEMO.parent, made.id)).toContain("DESCRIPTION:one\\nATTENDEE:two");
  });

  it("leaves the note off the public calendar link", async () => {
    await as(DEMO.principal).calendar.setFeedSettings({
      enabled: true,
      offForRoles: [],
      publicFeed: true,
    });
    await add({ title: "Open house", place: "Gym", note: "Door code 4321" });
    const { ics: file } = await as(DEMO.office).calendar.feed({ scope: "public" });
    expect(file).toContain("LOCATION:Gym");
    expect(file).not.toContain("4321");
    expect(await as(DEMO.office).calendar.audience({ scope: "school" })).toMatchObject({
      public: true,
    });
    await as(DEMO.principal).calendar.setFeedSettings({
      enabled: true,
      offForRoles: [],
      publicFeed: false,
    });
    expect(await as(DEMO.office).calendar.audience({ scope: "school" })).toMatchObject({
      public: false,
    });
  });

  it("counts the students the event reaches, and not one who has left", async () => {
    const office = as(DEMO.office);
    const [section] = await office.core.sections({});
    const audiences = [
      { scope: "school" },
      { scope: "grade", gradeLevel: section!.gradeLevel },
      { scope: "section", sectionId: section!.id },
    ] as const;
    const count = async () => {
      const got = [];
      for (const audience of audiences)
        got.push((await office.calendar.audience(audience)).students!);
      return got;
    };
    const before = await count();
    expect(before[0]).toBeGreaterThan(before[1]!);
    expect(before[2]).toBe(section!.studentIds.length);
    const db = index.schoolDb(dbs.url("school"));
    const { person } = index.schoolSchema;
    const gone = section!.studentIds[0]!;
    await db.update(person).set({ leftOn: today }).where(eq(person.id, gone));
    expect(await count()).toEqual(before.map((n) => n - 1));
    await db.update(person).set({ leftOn: null }).where(eq(person.id, gone));
  });

  it("only the office and the principal are told who an event reaches", async () => {
    for (const who of [DEMO.parent, DEMO.student612, DEMO.teacher, DEMO.billing])
      expect(await code(as(who).calendar.audience({ scope: "school" }))).toBe("FORBIDDEN");
    expect(await code(as(DEMO.principal).calendar.audience({ scope: "school" }))).toBe("ok");
  });

  it("gives no count to a role that manages the calendar without seeing class lists", async () => {
    const principal = as(DEMO.principal);
    const billing = PersonId.parse(DEMO.billing);
    const role = await principal.core.saveRole({
      name: "Calendar only",
      abilities: ["manageCalendar"],
      confirmed: true,
    });
    await principal.core.giveRole({
      roleId: role.id,
      personId: billing,
      scope: { kind: "school" },
    });
    const [section] = await principal.core.sections({});
    for (const audience of [
      { scope: "school" },
      { scope: "section", sectionId: section!.id },
    ] as const)
      expect((await as(billing).calendar.audience(audience)).students).toBeUndefined();
    await principal.core.takeRole({ roleId: role.id, personId: billing });
    await principal.core.deleteRole({ roleId: role.id });
  });

  it("shows each audience its own, and only the office and principal may share", async () => {
    const [mine] = await as(DEMO.teacher).calendar.sections();
    await add({ title: "For everyone" });
    await add({ title: "For one class", audience: { scope: "section", sectionId: mine!.id } });
    expect(await titles(DEMO.teacher)).toEqual(expect.arrayContaining(["For everyone"]));
    expect(await titles(DEMO.teacher)).toContain("For one class");
    for (const who of [DEMO.parent, DEMO.student612])
      expect(await titles(who)).toContain("For everyone");
    for (const who of [DEMO.teacher, DEMO.parent, DEMO.student612])
      expect(await code(as(who).calendar.saveSchoolEvent(event))).toBe("FORBIDDEN");
  });

  it("keeps an Only me event from the principal and the office", async () => {
    for (const who of [DEMO.teacher, DEMO.parent, DEMO.student612, DEMO.office]) {
      const made = await as(who).calendar.createPersonal({
        title: `Private of ${who}`,
        date: "2026-12-18",
        endDate: "2026-12-19",
      });
      expect(await titles(who)).toContain(made.title);
      expect(await titles(DEMO.principal)).not.toContain(made.title);
      expect(await code(as(DEMO.principal).calendar.event({ id: made.id }))).toBe("NOT_FOUND");
    }
  });

  const reason = async (p: Promise<unknown>) => {
    const error = await p.then(
      () => undefined,
      (e: unknown) => e,
    );
    return error instanceof ORPCError ? ErrorData.safeParse(error.data).data?.reason : "ok";
  };

  it("makes one shared event from the same save, and never writes over one", async () => {
    const newId = "0123456789abcdef01234567";
    const sent = (title = "Book fair") => add({ title, newId });
    const [first, second] = await Promise.all([sent(), sent()]);
    expect(second.id).toBe(first.id);

    // The principal changes it; the same save sent again leaves the change.
    await as(DEMO.principal).calendar.saveSchoolEvent({
      ...event,
      id: first.id,
      title: "Book fair, gym",
    });
    expect(await sent()).toMatchObject({ id: first.id, title: "Book fair, gym" });

    // Different words under the same ID are a second event.
    const other = await sent("Parent night");
    expect(other.id).not.toBe(first.id);
    expect(await titles(DEMO.parent)).toEqual(
      expect.arrayContaining(["Book fair, gym", "Parent night"]),
    );

    // Deleted meanwhile: it neither comes back nor passes for saved.
    await as(DEMO.principal).calendar.deleteEvent({ id: first.id });
    expect(await reason(sent())).toBe("deletedSince");
    expect(await titles(DEMO.parent)).not.toContain("Book fair");
    // Under a new ID it is added again.
    const back = await add({ title: "Book fair", newId: "fedcba9876543210fedcba98" });
    expect(await titles(DEMO.parent)).toContain(back.title);
  });

  it("makes one own event from the same save, and never writes over one", async () => {
    const newId = "0123456789abcdef76543210";
    const own = (who: PersonId, title = "Mine") =>
      as(who).calendar.createPersonal({ title, date: "2026-12-18", newId });
    const [one, two] = await Promise.all([own(DEMO.parent), own(DEMO.parent)]);
    expect(two.id).toBe(one.id);

    await as(DEMO.parent).calendar.updatePersonal({
      id: one.id,
      title: "Mine, changed",
      date: "2026-12-18",
    });
    expect(await own(DEMO.parent)).toMatchObject({ id: one.id, title: "Mine, changed" });
    expect((await own(DEMO.parent, "Other")).id).not.toBe(one.id);
    // Someone else's ID neither reads nor changes it.
    const theirs = await own(DEMO.office);
    expect(theirs).toMatchObject({ title: "Mine" });
    expect(theirs.id).not.toBe(one.id);
    expect(await titles(DEMO.parent)).toEqual(expect.arrayContaining(["Mine, changed", "Other"]));

    await as(DEMO.parent).calendar.deleteEvent({ id: one.id });
    expect(await reason(own(DEMO.parent))).toBe("deletedSince");
    expect(await titles(DEMO.parent)).not.toContain("Mine");
  });

  it("keeps the end a change leaves out, and lets one sent shorten it", async () => {
    const mine = as(DEMO.parent).calendar;
    const made = await mine.createPersonal({
      title: "Camp",
      date: "2026-12-18",
      time: "09:00",
      endDate: "2026-12-19",
      endTime: "15:00",
    });
    // An app opened before this change sends no end.
    const change = { id: made.id, title: "Camp", date: "2026-12-21", time: "10:00" };
    expect(await mine.updatePersonal(change)).toMatchObject({
      startsAt: "2026-12-21T10:00:00",
      endsAt: "2026-12-22T15:00:00",
    });
    expect(
      await mine.updatePersonal({ ...change, endDate: "2026-12-21", endTime: "10:00" }),
    ).toMatchObject({ endsAt: "2026-12-21T10:00:00" });
  });

  it("keeps the place and note in the audit log", async () => {
    const made = await add({ title: "Logged", place: "Gym", note: "Bring shoes" });
    const { auditEntry } = index.schoolSchema;
    const db = index.schoolDb(dbs.url("school"));
    const [row] = await db.select().from(auditEntry).where(eq(auditEntry.subjectId, made.id));
    // As every reader of the log gets it.
    const { toEntry } = await import("./audit.ts");
    expect(toEntry(row!)).toMatchObject({ after: { place: "Gym", note: "Bring shoes" } });
  });

  it("refuses an end before the start, and words over the limit", async () => {
    const mine = as(DEMO.parent).calendar;
    const day = { title: "x", date: "2026-12-18" };
    for (const wrong of [
      { ...day, endDate: "2026-12-17" },
      { ...day, time: "10:00", endTime: "09:00" },
      { ...day, time: "10:00", endDate: "2026-12-17" },
      { ...day, endTime: "10:00" },
    ])
      expect(await code(mine.createPersonal(wrong))).toBe("BAD_REQUEST");
    // Overnight is in order.
    const night = await mine.createPersonal({
      ...day,
      time: "22:00",
      endDate: "2026-12-19",
      endTime: "01:00",
    });
    expect(night).toMatchObject({ startsAt: "2026-12-18T22:00:00", endsAt: "2026-12-19T01:00:00" });
    expect(await code(add({ note: "n".repeat(501) }))).toBe("BAD_REQUEST");
    expect(await code(add({ place: "p".repeat(201) }))).toBe("BAD_REQUEST");
  });

  describe("No school", () => {
    const noSchool: Partial<SchoolEventInput> = {
      title: "Snow day",
      kind: "holiday",
      startsAt: "2026-12-08T00:00:00",
      endsAt: "2026-12-10T23:59:00",
      allDay: true,
    };
    let section: SectionId;
    beforeAll(async () => {
      section = (await as(DEMO.teacher).calendar.sections())[0]!.id;
    });
    const register = () => as(DEMO.teacher).attendance.sectionToday({ sectionId: section });
    const asked = async () => ({
      office: (await as(DEMO.office).attendance.absencesToday()).registers.expected,
      teacher: (await as(DEMO.teacher).home.teacher()).meetings.filter((m) => m.kind === "class")
        .length,
    });

    it("asks no one for attendance for the whole school, and only then", async () => {
      // The seed has today's register in already; this one starts empty.
      const db = index.schoolDb(dbs.url("school"));
      const { attendanceMark: mark } = index.schoolSchema;
      await db.delete(mark).where(and(eq(mark.sectionId, section), eq(mark.date, today)));
      const usual = await asked();
      expect(usual.office).toBeGreaterThan(0);
      expect(usual.teacher).toBeGreaterThan(0);
      const grade = await add({ ...noSchool, audience: { scope: "grade", gradeLevel: 7 } });
      expect(await asked()).toEqual(usual);
      expect((await register()).noSchool).toBeUndefined();
      await as(DEMO.office).calendar.deleteEvent({ id: grade.id });

      // Sent with times, it is still whole days.
      const made = await add({ ...noSchool, allDay: false, endsAt: "2026-12-10T12:00:00" });
      expect(made).toMatchObject({ allDay: true, endsAt: "2026-12-10T23:59:00" });
      expect(await asked()).toEqual({ office: 0, teacher: 0 });
      expect(await register()).toMatchObject({ noSchool: true, meets: false, taken: false });
      await as(DEMO.office).calendar.deleteEvent({ id: made.id });
      expect(await asked()).toEqual(usual);
      expect((await register()).meets).toBeUndefined();
      await as(DEMO.office).calendar.restoreEvent({ id: made.id });
      expect(await asked()).toEqual({ office: 0, teacher: 0 });
      await as(DEMO.office).calendar.deleteEvent({ id: made.id });
    });

    it("loses no marks taken before the day became No school", async () => {
      const { entries, date } = await register();
      const marks = entries
        .filter((e) => !e.ownChild)
        .map((e) => ({ studentId: e.student.id, status: "present" as const }));
      await as(DEMO.teacher).attendance.take({ sectionId: section, date, entries: marks });
      const saved = (await register()).entries.map((e) => e.status);
      const made = await add(noSchool);
      const during = await register();
      expect(during).toMatchObject({ noSchool: true, taken: true });
      expect(during.meets).toBeUndefined();
      expect(during.entries.map((e) => e.status)).toEqual(saved);
      await add({ ...noSchool, id: made.id, audience: { scope: "grade", gradeLevel: 7 } });
      expect((await register()).entries.map((e) => e.status)).toEqual(saved);
      await as(DEMO.office).calendar.deleteEvent({ id: made.id });
      expect((await register()).entries.map((e) => e.status)).toEqual(saved);
    });
  });
});
