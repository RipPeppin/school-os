// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Issue 483: groups that aren't classes. A
// support group says something about a student's needs, so only its staff, the people who manage
// groups, and those who already see a student see that student in it (docs/privacy.md).
import { ORPCError } from "@orpc/server";
import { DEFAULT_GROUP_KINDS, isSchoolEvent, PersonId } from "@school-os/contract";
import { eq } from "drizzle-orm";
import { DEMO, generateDataset } from "@school-os/fake-data";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { serverAs, suiteDatabases } from "./test-databases.ts";

describePostgres("groups on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  const dbs = suiteDatabases("groups");
  const data = generateDataset();
  const reading = data.groups.find((g) => g.id === "group-reading")!;
  // A parent, and only a parent, whose one child in any group is in the reading group.
  const inGroups = (id: string) => data.groups.filter((g) => g.studentIds.some((s) => s === id));
  const { guardianId: otherParent, studentId: otherChild } = data.guardianships.find(
    (g) =>
      g.guardianId !== DEMO.parent &&
      data.people.find((p) => p.id === g.guardianId)?.roles.join() === "parent" &&
      data.guardianships
        .filter((x) => x.guardianId === g.guardianId)
        .flatMap((x) => inGroups(x.studentId)).length === 1 &&
      inGroups(g.studentId)[0] === reading,
  )!;

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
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
  /** Each group the person sees, with the students they see in it. */
  const seen = async (personId: string) =>
    Object.fromEntries(
      (await as(personId).groups.list()).groups.map((g) => [g.id, g.studentIds.length]),
    );

  it("shows a support group only to its staff, managers and those who already see a student", async () => {
    const all = { "group-hifdh": 6, "group-reading": 4, "group-soccer": 10 };
    expect(await seen(DEMO.principal)).toEqual(all);
    // The office sees every student already; the reading group's teacher runs it.
    expect(await seen(DEMO.office)).toEqual(all);
    expect(await seen(DEMO.homeroomTeacher)).toEqual(all);
    // A teacher with none of the reading group in class sees open groups, never the support group.
    expect(await seen(DEMO.teacher)).toEqual({ "group-hifdh": 6, "group-soccer": 10 });
    // A family sees only its own children, in only the groups they are in.
    expect(await seen(DEMO.parent)).toEqual({
      "group-hifdh": 1,
      "group-reading": 1,
      "group-soccer": 1,
    });
    expect(await seen(otherParent)).toEqual({ "group-reading": 1 });
    expect(await seen(DEMO.student612)).toEqual({ "group-hifdh": 1, "group-soccer": 1 });
    expect(await seen(DEMO.studentHigh)).toEqual({});
    // Billing sees no class lists, so no group at all, open or not.
    expect(await seen(DEMO.billing)).toEqual({});

    // A family gets names, never another family's children or anyone's contact details.
    const family = await as(otherParent).groups.list();
    expect(family.groups[0]?.studentIds).toEqual([otherChild]);
    expect(family.people.map((p) => p.id)).not.toContain(DEMO.studentK5);
    expect(family.people.some((p) => "email" in p || "phone" in p)).toBe(false);

    // A manager picks from every student and staff member, by role or by staff group, and no one else.
    const principal = as(DEMO.principal);
    const byHand = await principal.core.saveGroup({
      name: "Front desk",
      members: { kind: "people", personIds: [PersonId.parse(DEMO.billing)] },
      roles: [],
    });
    const pickable = data.people
      .filter(
        (p) =>
          p.id === DEMO.billing ||
          p.roles.some((r) => r === "student" || r === "teacher" || r === "admin"),
      )
      .map((p) => p.id)
      .sort();
    const managed = await principal.groups.list();
    await principal.core.deleteGroup({ groupId: byHand.id });
    expect(managed.people.map((p) => p.id).sort()).toEqual(pickable);
  });

  it("puts a group's meetings on its members', their families' and its staff's calendars (issue 510)", async () => {
    // Monday 14 to Sunday 20 December 2026: reading meets Tuesday and Thursday, soccer Monday and Wednesday.
    const week = { from: "2026-12-14", to: "2026-12-20" };
    const meetings = async (personId: string, studentId?: string) => {
      const events = await as(personId).calendar.events({
        ...week,
        ...(studentId && { studentId: PersonId.parse(studentId) }),
      });
      const groupEvents = events.filter((e) => e.id.startsWith("group-meeting-"));
      expect(groupEvents.some(isSchoolEvent)).toBe(false);
      return groupEvents.map((e) =>
        `${e.startsAt} ${e.title} ${e.studentIds?.join() ?? ""}`.trim(),
      );
    };
    const readingMeets = (who = "") =>
      ["2026-12-15", "2026-12-17"].map((d) =>
        `${d}T09:00:00 Reading intervention (Library) ${who}`.trim(),
      );
    expect(await meetings(DEMO.homeroomTeacher)).toEqual(readingMeets());
    expect(await meetings(DEMO.studentK5)).toEqual(readingMeets());
    expect((await meetings(DEMO.parent)).filter((m) => m.includes("Reading"))).toEqual(
      readingMeets(DEMO.studentK5),
    );
    expect(await meetings(otherParent)).toEqual(readingMeets(otherChild));
    expect(await meetings(DEMO.student612)).toEqual([
      "2026-12-14T15:30:00 Soccer team (Field)",
      "2026-12-16T15:30:00 Soccer team (Field)",
    ]);
    // Seeing a group isn't being in it: managers and the office keep their calendars clear.
    expect(await meetings(DEMO.principal)).toEqual([]);
    expect(await meetings(DEMO.office)).toEqual([]);
    // Someone who already sees a student may look at that student's calendar, private groups included.
    expect(await meetings(DEMO.office, DEMO.studentK5)).toEqual(readingMeets(DEMO.studentK5));
  });

  it("sends a group's notice only to its families or its staff, as the group stands now (issue 509)", async () => {
    const office = as(DEMO.office);
    const ids = async (personId: string) =>
      (await as(personId).announcements.list({})).map((a) => a.id);
    const families = { scope: "group" as const, groupId: reading.id, to: "families" as const };
    const staff = { ...families, to: "staff" as const };
    // Only those who post school-wide list groups or post to one.
    expect(await code(as(DEMO.homeroomTeacher).announcements.groups())).toBe("FORBIDDEN");
    expect(
      await code(
        as(DEMO.homeroomTeacher).announcements.create({
          title: "x",
          body: "y",
          audience: families,
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(await office.announcements.groups()).toContainEqual({
      id: reading.id,
      name: reading.name,
    });
    expect(
      await code(office.announcements.reach({ audience: { ...families, groupId: "group-none" } })),
    ).toBe("NOT_FOUND");
    expect((await office.announcements.reach({ audience: staff })).staff).toBe(1);
    const reach = await office.announcements.reach({ audience: families });
    expect(reach.families).toBeGreaterThan(1);

    const toFamilies = await office.announcements.create({
      title: "Reading books home",
      body: "Please read together each night.",
      audience: families,
    });
    // Readers see the group's name, never who else is in it.
    expect(toFamilies.groupName).toBe(reading.name);
    expect(Object.keys(toFamilies)).not.toContain("studentIds");
    for (const id of [DEMO.parent, otherParent, DEMO.studentK5, DEMO.homeroomTeacher])
      expect(await ids(id)).toContain(toFamilies.id);
    for (const id of [DEMO.teacher, DEMO.student612, DEMO.studentHigh])
      expect(await ids(id)).not.toContain(toFamilies.id);

    const toStaff = await office.announcements.create({
      title: "Reading rota",
      body: "Swap Thursday with me.",
      audience: staff,
    });
    expect(await ids(DEMO.homeroomTeacher)).toContain(toStaff.id);
    for (const id of [DEMO.parent, DEMO.studentK5, DEMO.teacher])
      expect(await ids(id)).not.toContain(toStaff.id);
    // A group's staff notice keeps read marks for its staff alone (issue 470).
    expect(await as(DEMO.homeroomTeacher).announcements.markRead({ id: toStaff.id })).toEqual({
      ok: true,
    });
    expect(await code(as(DEMO.teacher).announcements.markRead({ id: toStaff.id }))).toBe(
      "NOT_FOUND",
    );
    expect(await code(as(DEMO.parent).announcements.markRead({ id: toFamilies.id }))).toBe(
      "NOT_FOUND",
    );
    const marks = await office.announcements.readers({ id: toStaff.id });
    expect(marks.read.map((p) => p.id)).toEqual([DEMO.homeroomTeacher]);
    expect(marks.unread).toEqual([]);

    // A child who leaves the group takes their family out of its notices.
    const { schoolId: _, ...group } = reading;
    const principal = as(DEMO.principal);
    await principal.groups.save({
      ...group,
      studentIds: group.studentIds.filter((s) => s !== otherChild),
    });
    try {
      expect(await ids(otherParent)).not.toContain(toFamilies.id);
      expect((await office.announcements.reach({ audience: families })).families).toBe(
        reach.families - 1,
      );
    } finally {
      await principal.groups.save(group);
    }
  });

  it("lets only managers change groups and kinds, logs each change, and keeps kinds in use", async () => {
    const draft = {
      name: "Chess club",
      kindId: "activity",
      ownerId: DEMO.teacher,
      studentIds: [DEMO.student612],
      staffIds: [DEMO.teacher],
      schedule: { days: [5], startsAt: 900, endsAt: 960, room: "Room 12" },
    };
    expect(await code(as(DEMO.teacher).groups.save(draft))).toBe("FORBIDDEN");
    expect(await code(as(DEMO.office).groups.save(draft))).toBe("FORBIDDEN");
    expect(await code(as(DEMO.parent).groups.delete({ id: reading.id }))).toBe("FORBIDDEN");
    expect(await code(as(DEMO.teacher).groups.saveKinds({ kinds: [...DEFAULT_GROUP_KINDS] }))).toBe(
      "FORBIDDEN",
    );

    const principal = as(DEMO.principal);
    // Members must be students, and the people who run it staff; the kind must be the school's.
    expect(await code(principal.groups.save({ ...draft, studentIds: [DEMO.teacher] }))).toBe(
      "BAD_REQUEST",
    );
    expect(await code(principal.groups.save({ ...draft, staffIds: [DEMO.parent] }))).toBe(
      "BAD_REQUEST",
    );
    expect(await code(principal.groups.save({ ...draft, kindId: "nope" }))).toBe("BAD_REQUEST");
    expect(
      await code(principal.groups.save({ ...draft, schedule: { ...draft.schedule, endsAt: 800 } })),
    ).toBe("BAD_REQUEST");
    // A date the calendar can't count from would break the calendar of everyone in the group.
    expect(
      await code(
        principal.groups.save({
          ...draft,
          schedule: { ...draft.schedule, startsOn: "2026-12-15x" },
        }),
      ),
    ).toBe("BAD_REQUEST");

    const chess = await principal.groups.save(draft);
    // A changed member reaches everyone who reads the group.
    await principal.groups.save({ ...chess, studentIds: [DEMO.student612, DEMO.studentK5] });
    expect(
      (await as(DEMO.parent).groups.list()).groups.find((g) => g.id === chess.id)?.studentIds,
    ).toEqual([DEMO.student612, DEMO.studentK5]);

    // The support kind is in use, so it can't go; renaming it and adding a kind can.
    const kinds = (await principal.groups.list()).kinds;
    expect(
      await code(principal.groups.saveKinds({ kinds: kinds.filter((k) => k.id !== "support") })),
    ).toBe("BAD_REQUEST");
    const renamed = [
      ...kinds.map((k) => (k.id === "support" ? { ...k, name: "Learning support" } : k)),
      { id: "team", name: "Team", private: false },
    ];
    expect((await principal.groups.saveKinds({ kinds: renamed })).kinds).toEqual(renamed);
    expect((await principal.groups.list()).kinds).toEqual(renamed);

    await principal.groups.delete({ id: chess.id });
    expect(await code(principal.groups.delete({ id: chess.id }))).toBe("NOT_FOUND");
    const { db } = await (await import("./admin.ts")).connect(data.school.id);
    const { auditEntry } = index.schoolSchema;
    const log = await db.select().from(auditEntry).where(eq(auditEntry.subjectId, chess.id));
    expect(
      log.map((e) => `${e.action} ${e.actorId}`).toSorted((a, b) => a.localeCompare(b)),
    ).toEqual([
      `group.deleted ${DEMO.principal}`,
      `group.saved ${DEMO.principal}`,
      `group.saved ${DEMO.principal}`,
    ]);
  });

  it("keeps attendance off until the school and the group turn it on, for the group's staff only (issue 511)", async () => {
    const principal = as(DEMO.principal);
    const coach = as(DEMO.teacher); // Runs the soccer team, which has its switch on in the fake school.
    const soccer = data.groups.find((g) => g.id === "group-soccer")!;
    expect((await principal.groups.list()).attendance).toBe(false);
    expect(await code(coach.attendance.groupToday({ groupId: soccer.id }))).toBe("NOT_FOUND");
    // The owner can't turn a group on while the school is off; only a manager turns the school on.
    expect(
      await code(as(DEMO.homeroomTeacher).groups.setAttendance({ id: reading.id, on: true })),
    ).toBe("BAD_REQUEST");
    expect(await code(as(DEMO.office).groups.allowAttendance({ allowed: true }))).toBe("FORBIDDEN");
    await principal.groups.allowAttendance({ allowed: true });
    expect((await principal.groups.list()).attendance).toBe(true);
    // A group's owner or a manager switches it; anyone else can't.
    expect(await code(coach.groups.setAttendance({ id: reading.id, on: true }))).toBe("FORBIDDEN");
    const on = await as(DEMO.homeroomTeacher).groups.setAttendance({ id: reading.id, on: true });
    expect(on.takesAttendance).toBe(true);
    await principal.groups.setAttendance({ id: reading.id, on: false });

    // An edit keeps the switch; with no schedule the group meets any day.
    const { takesAttendance: _, ...edit } = soccer;
    expect((await principal.groups.save({ ...edit, schedule: null })).takesAttendance).toBe(true);
    const today = await coach.attendance.groupToday({ groupId: soccer.id });
    expect(today).toMatchObject({ meets: true, taken: false });
    expect(today.entries).toHaveLength(soccer.studentIds.length);
    // Only the staff who run it take it: not a manager, the office or a family.
    for (const id of [DEMO.principal, DEMO.office, DEMO.parent])
      expect(await code(as(id).attendance.groupToday({ groupId: soccer.id }))).toBe("FORBIDDEN");

    const daily = () => principal.attendance.register({ from: today.date, to: today.date });
    const dailyBefore = await daily();
    const entries = [{ studentId: DEMO.student612, status: "absent" as const }];
    expect(
      await code(
        coach.attendance.takeGroup({
          groupId: soccer.id,
          date: today.date,
          entries: [{ studentId: DEMO.studentK5, status: "present" }],
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await coach.attendance.takeGroup({ groupId: soccer.id, date: today.date, entries }),
    ).toEqual({ saved: 1 });
    // Taken once every student has a mark (issue 804), not on the first one.
    expect((await coach.attendance.groupToday({ groupId: soccer.id })).taken).toBe(false);
    await coach.attendance.takeGroup({
      groupId: soccer.id,
      date: today.date,
      entries: soccer.studentIds.map((studentId) => ({
        studentId,
        status: studentId === DEMO.student612 ? "absent" : "present",
      })),
    });
    const after = await coach.attendance.groupToday({ groupId: soccer.id });
    expect(after.taken).toBe(true);
    expect(after.entries.find((e) => e.student.id === DEMO.student612)?.status).toBe("absent");
    // Kept apart from the daily register.
    expect(await daily()).toEqual(dailyBefore);

    // Not on a day it doesn't meet.
    const weekday = new Date(`${today.date}T00:00:00Z`).getUTCDay() || 7;
    const otherDay = (weekday % 7) + 1;
    await principal.groups.save({
      ...edit,
      schedule: { days: [otherDay], startsAt: 900, endsAt: 960 },
    });
    expect((await coach.attendance.groupToday({ groupId: soccer.id })).meets).toBe(false);
    expect(
      await code(coach.attendance.takeGroup({ groupId: soccer.id, date: today.date, entries })),
    ).toBe("BAD_REQUEST");

    // The calendar and the register agree on which days a group meets (issue 614).
    const shift = (n: number) =>
      new Date(Date.parse(`${today.date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    for (const schedule of [
      { days: [weekday], startsAt: 900, endsAt: 960 },
      { days: [otherDay], startsAt: 900, endsAt: 960 },
      { days: [weekday], startsAt: 900, endsAt: 960, startsOn: shift(1) },
      { days: [weekday], startsAt: 900, endsAt: 960, endsOn: shift(-1) },
      { days: [weekday], startsAt: 900, endsAt: 960, startsOn: today.date, endsOn: today.date },
    ]) {
      await principal.groups.save({ ...edit, schedule });
      const { meets } = await coach.attendance.groupToday({ groupId: soccer.id });
      const onCalendar = (await coach.calendar.events({ from: today.date, to: today.date })).some(
        (e) => e.id.startsWith(`group-meeting-${soccer.id}-`),
      );
      expect({ schedule, onCalendar }).toEqual({ schedule, onCalendar: meets });
    }

    // Turning the school off closes every group's register.
    await principal.groups.allowAttendance({ allowed: false });
    expect(await code(coach.attendance.groupToday({ groupId: soccer.id }))).toBe("NOT_FOUND");
    const { db } = await (await import("./admin.ts")).connect(data.school.id);
    const { auditEntry } = index.schoolSchema;
    const log = await db
      .select()
      .from(auditEntry)
      .where(eq(auditEntry.action, "groupAttendance.allowed"));
    expect(log.map((e) => `${e.actorId} ${e.subjectId}`)).toEqual([
      `${DEMO.principal} ${data.school.id}`,
      `${DEMO.principal} ${data.school.id}`,
    ]);
  });
});
