// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Issue 483: groups that aren't classes. A
// support group says something about a student's needs, so only its staff, the people who manage
// groups, and those who already see a student see that student in it (docs/privacy.md).
import { ORPCError } from "@orpc/server";
import {
  type Ability,
  type AnnouncementAudience,
  DEFAULT_GROUP_KINDS,
  isSchoolEvent,
  PersonId,
} from "@school-os/contract";
import { eq } from "drizzle-orm";
import { DEMO, generateDataset } from "@school-os/fake-data";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { serverAs, suiteDatabases } from "./test-databases.ts";

describePostgres("groups on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let setNow: (typeof import("./clock.ts"))["setNow"];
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
    // The fake school's Wednesday: the real day may be in its winter break, when no group meets.
    // Before any import that loads the config: clock.ts does.
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    ({ setNow } = await import("./clock.ts"));
    setNow("2026-12-09T15:00:00Z");
    index = await import("./db/index.ts");
    ({ app } = await import("./app.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbs.url("a") });
  }, 120_000);

  afterAll(async () => {
    setNow(undefined);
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

  it("never shows a hidden group's notice to someone who only reads every notice (issue 1005)", async () => {
    const principal = as(DEMO.principal);
    const billing = as(DEMO.billing);
    const school = { kind: "school" as const };
    const families = { scope: "group" as const, groupId: reading.id, to: "families" as const };
    const post = (who: string, title: string, audience: AnnouncementAudience) =>
      as(who).announcements.create({ title, body: "Bring the folder.", audience });
    const ids = async (personId: string) =>
      (await as(personId).announcements.list({})).map((a) => a.id);
    const role = (name: string, abilities: Ability[]) =>
      principal.core.saveRole({ name, abilities, confirmed: true });

    const hidden = await post(DEMO.office, "Readers folder day", families);
    const staffOnly = await post(DEMO.office, "Readers rota", { ...families, to: "staff" });
    // Those it was sent to, who runs the group and who may post to it.
    for (const who of [DEMO.principal, DEMO.office, DEMO.homeroomTeacher])
      expect(await ids(who)).toEqual(expect.arrayContaining([hidden.id, staffOnly.id]));
    for (const who of [DEMO.parent, otherParent, DEMO.studentK5])
      expect(await ids(who)).toContain(hidden.id);

    // Billing: not on the page, by link or in search, and every action answers as for no such notice.
    for (const who of [DEMO.billing, DEMO.teacher, DEMO.student612])
      for (const id of [hidden.id, staffOnly.id]) {
        expect(await ids(who)).not.toContain(id);
        expect(await as(who).announcements.list({ announcementId: id })).toEqual([]);
      }
    const hits = async (
      who: string,
      search: Parameters<ReturnType<typeof as>["core"]["find"]>[0],
    ) => (await as(who).core.find(search)).items.map((i) => i.id);
    const recent = [{ kind: "announcement" as const, id: hidden.id }];
    for (const search of [{ query: "Readers" }, { query: "", recent }]) {
      expect(await hits(DEMO.parent, search)).toContain(hidden.id);
      expect(await hits(DEMO.billing, search)).not.toContain(hidden.id);
    }

    // Someone who may change any notice but can't see the group learns nothing either.
    const editor = await role("Notice editor", ["readNotices", "changeAnnouncements"]);
    const billingPerson = PersonId.parse(DEMO.billing);
    const give = (roleId: string, personId = billingPerson) =>
      principal.core.giveRole({ roleId, personId, scope: school });
    await give(editor.id);
    for (const id of [staffOnly.id, "announcement-none"]) {
      const change = { id, title: "x", body: "y" };
      expect(await code(billing.announcements.update(change))).toBe("NOT_FOUND");
      expect(await code(billing.announcements.delete({ id }))).toBe("NOT_FOUND");
      expect(await code(billing.announcements.readers({ id }))).toBe("NOT_FOUND");
      expect(await code(billing.announcements.remind({ id }))).toBe("NOT_FOUND");
      expect(await code(billing.announcements.markRead({ id }))).toBe("NOT_FOUND");
    }
    await principal.core.takeRole({ roleId: editor.id, personId: billingPerson });

    // Whoever manages groups reads it, and so does a staff member whose own child is in the group.
    const manager = await role("Group keeper", ["readNotices", "manageGroups"]);
    await give(manager.id);
    expect(await ids(DEMO.billing)).toContain(hidden.id);
    await principal.core.takeRole({ roleId: manager.id, personId: billingPerson });
    expect(await ids(DEMO.billing)).not.toContain(hidden.id);
    const { schoolId: _, ...group } = reading;
    const teacherParent = PersonId.parse(DEMO.teacherParent);
    await give("role-billing", teacherParent);
    expect(await ids(DEMO.teacherParent)).not.toContain(hidden.id);
    const child = PersonId.parse("student-1");
    const kids = new Set(
      data.guardianships.filter((x) => x.guardianId === teacherParent).map((x) => x.studentId),
    );
    const taught = data.sections
      .filter((x) => x.teacherIds.includes(teacherParent))
      .flatMap((x) => x.studentIds)
      .find((id) => !kids.has(id))!;
    const save = (studentIds: PersonId[], staffIds = group.staffIds) =>
      principal.groups.save({ ...group, studentIds, staffIds });
    const got = async (id: string) => [
      (await ids(DEMO.teacherParent)).includes(id),
      (await as(DEMO.teacherParent).announcements.list({ announcementId: id })).length === 1,
      (await hits(DEMO.teacherParent, { query: "Readers" })).includes(id),
      (await hits(DEMO.teacherParent, { query: "", recent: [{ kind: "announcement", id }] }))
        .length > 0,
    ];
    const all = [true, true, true, true];
    const none = [false, false, false, false];
    try {
      // Seen only through their own child: the families' notices, never the staff's.
      await save([child]);
      expect(await got(hidden.id)).toEqual(all);
      expect(await got(staffOnly.id)).toEqual(none);
      // A student they teach, or running the group, brings the staff's too.
      await save([child, taught]);
      expect(await got(staffOnly.id)).toEqual(all);
      await save([child], [...group.staffIds, teacherParent]);
      expect(await got(hidden.id)).toEqual(all);
      expect(await got(staffOnly.id)).toEqual(all);
    } finally {
      await principal.groups.save(group);
      await principal.core.takeRole({ roleId: "role-billing", personId: teacherParent });
    }

    // Who posted it keeps it after losing the role, whether or not they read every notice.
    const poster = await role("Notice poster", ["sendAnnouncements"]);
    // A parent too, who counts as staff only while they hold a role.
    for (const who of [DEMO.billing, DEMO.teacher, DEMO.parent]) {
      const personId = PersonId.parse(who);
      await give(poster.id, personId);
      const own = await post(who, "Readers note from a poster", families);
      await principal.core.takeRole({ roleId: poster.id, personId });
      expect(await ids(who)).toContain(own.id);
      // Posting didn't open the group to them: the parent has a child in it already.
      expect((await ids(who)).includes(hidden.id)).toBe(who === DEMO.parent);
      expect(await as(who).announcements.list({ announcementId: own.id })).toHaveLength(1);
    }

    // Open groups stay readable; a kind made private, or a deleted group, hides its old notices.
    const chess = await principal.groups.save({
      name: "Chess club",
      kindId: "activity",
      ownerId: PersonId.parse(DEMO.teacher),
      staffIds: [],
      studentIds: [],
      schedule: null,
    });
    const open = await post(DEMO.office, "Chess boards", { ...families, groupId: chess.id });
    expect(await ids(DEMO.billing)).toContain(open.id);
    const { kinds } = await principal.groups.list();
    await principal.groups.saveKinds({
      kinds: kinds.map((k) => (k.id === "activity" ? { ...k, private: true } : k)),
    });
    try {
      expect(await ids(DEMO.billing)).not.toContain(open.id);
    } finally {
      await principal.groups.saveKinds({ kinds });
    }
    expect(await ids(DEMO.billing)).toContain(open.id);
    await principal.groups.delete({ id: chess.id });
    expect(await ids(DEMO.billing)).not.toContain(open.id);
    expect(await ids(DEMO.principal)).toContain(open.id);
    // Who manages groups still reads a deleted group's notices.
    await give(manager.id);
    expect(await ids(DEMO.billing)).toContain(open.id);
    await principal.core.takeRole({ roleId: manager.id, personId: billingPerson });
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

    // A closure added afterwards leaves the taken register open, and open to correction.
    const closed = {
      title: "Snow day",
      kind: "holiday" as const,
      startsAt: `${today.date}T00:00:00`,
      endsAt: `${today.date}T23:59:00`,
      allDay: true,
      audience: { scope: "school" as const },
    };
    const holiday = await principal.calendar.saveSchoolEvent(closed);
    expect(await coach.attendance.groupToday({ groupId: soccer.id })).toMatchObject({
      meets: true,
      taken: true,
    });
    expect(
      await coach.attendance.takeGroup({ groupId: soccer.id, date: today.date, entries }),
    ).toEqual({ saved: 1 });
    // A group with no marks yet stays closed that day.
    const unmarked = await principal.groups.save({
      name: "Snow club",
      kindId: "activity",
      ownerId: edit.ownerId,
      staffIds: [],
      studentIds: soccer.studentIds,
      schedule: null,
    });
    await principal.groups.setAttendance({ id: unmarked.id, on: true });
    expect((await coach.attendance.groupToday({ groupId: unmarked.id })).meets).toBe(false);
    expect(
      await code(coach.attendance.takeGroup({ groupId: unmarked.id, date: today.date, entries })),
    ).toBe("BAD_REQUEST");
    await principal.groups.delete({ id: unmarked.id });
    await principal.calendar.deleteSchoolEvent({ id: holiday.id });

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

  it("answers one group to each role as the list does, and an unseen one as an unknown one (issue 962)", async () => {
    const soccer = "group-soccer";
    const answer = (personId: string, id: string) =>
      as(personId)
        .groups.get({ id })
        .then(
          (r) => r.groups[0]?.studentIds.length ?? 0,
          (e: unknown) =>
            e instanceof ORPCError ? `${e.code} ${e.status} ${e.message}` : String(e),
        );
    const unknown = await answer(DEMO.teacher, "group-none");
    expect(unknown).toContain("NOT_FOUND");
    // Private reading group, then the open soccer team.
    const table: [string, number | typeof unknown, number | typeof unknown][] = [
      [DEMO.principal, 4, 10],
      [DEMO.office, 4, 10],
      [DEMO.homeroomTeacher, 4, 10], // Runs reading.
      ["staff-homeroom-3", 1, 10], // Teaches one reading student, and doesn't run it.
      [DEMO.teacher, unknown, 10], // Runs soccer; teaches no reading student.
      [DEMO.parent, 1, 1],
      [otherParent, 1, unknown],
      [DEMO.studentK5, 1, unknown],
      [DEMO.student612, unknown, 1],
      [DEMO.billing, unknown, unknown],
    ];
    for (const [personId, reads, plays] of table)
      expect([
        personId,
        await answer(personId, reading.id),
        await answer(personId, soccer),
      ]).toEqual([personId, reads, plays]);

    // A family's answer names no other child anywhere, not even in its list of people.
    const family = await as(otherParent).groups.get({ id: reading.id });
    const others = reading.studentIds.filter((id) => id !== otherChild);
    const text = JSON.stringify(family);
    for (const id of others) expect(text).not.toContain(`"${id}"`);
    expect(family.groups[0]?.yourChildren).toEqual([otherChild]);
    // The teacher sees whom they teach, marked as theirs.
    const taught = (await as("staff-homeroom-3").groups.get({ id: reading.id })).groups[0]!;
    expect(taught.yourStudents).toEqual(taught.studentIds);

    // A substitute gets a class list and register, not the class's private groups.
    const today = "2026-12-09";
    const section = data.sections.find(
      (x) =>
        x.teacherIds.includes(PersonId.parse("staff-homeroom-3")) &&
        x.studentIds.some((id) => reading.studentIds.includes(id)),
    )!;
    await as(DEMO.office).core.grantCover({
      sectionId: section.id,
      teacherId: DEMO.teacher,
      startsOn: today,
      endsOn: today,
    });
    expect(await answer(DEMO.teacher, reading.id)).toBe(unknown);
    expect((await as(DEMO.teacher).groups.list()).groups.map((g) => g.id)).not.toContain(
      reading.id,
    );
  });

  it("gives a group's families only to someone who runs it and may write to them all (issue 962)", async () => {
    const families = (personId: string, groupId: string) =>
      as(personId).messaging.groupRecipients({ groupId });
    // The reading teacher teaches only one of its four, so can't write to "the families".
    expect(await families(DEMO.homeroomTeacher, reading.id)).toEqual({ students: [], some: true });
    // Nothing is said to someone who neither runs it nor manages groups.
    expect(await families("staff-homeroom-3", reading.id)).toEqual({ students: [], some: false });
    expect(await families(DEMO.parent, reading.id)).toEqual({ students: [], some: false });
    expect(await code(families(DEMO.teacher, reading.id))).toBe("NOT_FOUND");
    expect(
      (await families(DEMO.principal, reading.id)).students.map((f) => f.student.id).sort(),
    ).toEqual([...reading.studentIds].sort());
    const send = (personId: string, groupId: string, studentIds: string[]) =>
      as(personId).messaging.start({
        groupId,
        studentIds: studentIds.map((id) => PersonId.parse(id)),
        subject: "Practice",
        body: "See you there.",
      });
    for (const personId of [DEMO.homeroomTeacher, DEMO.parent, DEMO.studentK5])
      expect(await code(send(personId, reading.id, [DEMO.studentK5]))).toBe("FORBIDDEN");

    // A club of one class's students, run by their teacher: every family is theirs to write to.
    const principal = as(DEMO.principal);
    const mine = data.sections.find((x) => x.id === "section-15")!.studentIds.slice(0, 3);
    const club = await principal.groups.save({
      name: "Lunch club",
      kindId: "activity",
      ownerId: PersonId.parse("staff-homeroom-3"),
      staffIds: [],
      studentIds: mine,
      schedule: null,
    });
    try {
      const { students: list, some } = await families("staff-homeroom-3", club.id);
      expect(some).toBe(false);
      expect(list.map((f) => f.student.id).sort()).toEqual([...mine].sort());
      // Not someone outside the group, though the teacher does teach them.
      const outside = data.sections
        .find((x) => x.id === "section-15")!
        .studentIds.find((id) => !mine.includes(id))!;
      expect(await code(send("staff-homeroom-3", club.id, [outside]))).toBe("FORBIDDEN");
      // Separate conversations, so families never see each other.
      const threads = await send("staff-homeroom-3", club.id, mine);
      expect(threads.length).toBeGreaterThan(1);
      for (const thread of threads)
        expect(thread.participants.filter((p) => p.roles.includes("parent")).length).toBeLessThan(
          3,
        );
      expect(new Set(threads.map((th) => th.studentId)).size).toBeGreaterThan(1);

      // A guardian the office has stopped messages with is left out, as from a class (issue 789).
      const two = list.find((s) => s.guardians.length > 1);
      const contact = {
        studentId: PersonId.parse(two?.student.id),
        guardianId: PersonId.parse(two?.guardians[0]?.id),
        reason: "Order on file",
      };
      await as(DEMO.office).students.setNoContact({ ...contact, on: true, was: null });
      try {
        const [again] = await send("staff-homeroom-3", club.id, [contact.studentId]);
        expect(again?.participants.map((p) => p.id)).not.toContain(contact.guardianId);
      } finally {
        await as(DEMO.office).students.setNoContact({
          ...contact,
          on: false,
          was: contact.reason,
        });
      }
    } finally {
      await principal.groups.delete({ id: club.id });
    }
  });

  it("says a Billing person runs a group only while they do, for their menu (issue 962)", async () => {
    const runs = async () => (await as(DEMO.billing).core.me()).person.runsGroup;
    expect(await runs()).toBeUndefined();
    const group = await as(DEMO.principal).groups.save({
      name: "Book fair",
      kindId: "activity",
      ownerId: PersonId.parse("staff-homeroom-3"),
      staffIds: [PersonId.parse(DEMO.billing)],
      studentIds: [],
      schedule: null,
    });
    expect(await runs()).toBe(true);
    await as(DEMO.principal).groups.delete({ id: group.id });
    expect(await runs()).toBeUndefined();
  });

  it("works out the next meeting in the school's time, past no-school days and the last day (issue 962)", async () => {
    // New York. Reading meets Tuesday and Thursday 9:00 to 9:40; soccer Monday and Wednesday until May 28.
    const next = async (at: string, id: string) => {
      setNow(at);
      const found = await as(DEMO.principal).groups.get({ id });
      return found.groups[0]?.next;
    };
    const {
      schoolId: _,
      takesAttendance: __,
      ...soccer
    } = data.groups.find((g) => g.id === "group-soccer")!;
    await as(DEMO.principal).groups.save(soccer);
    // Tuesday 9:39, still going on; 9:40, over.
    expect(await next("2026-12-15T14:39:00Z", reading.id)).toBe("2026-12-15");
    expect(await next("2026-12-15T14:40:00Z", reading.id)).toBe("2026-12-17");
    // One minute before and after midnight in New York, not in UTC.
    expect(await next("2026-12-15T04:59:00Z", reading.id)).toBe("2026-12-15");
    expect(await next("2026-12-16T04:59:00Z", reading.id)).toBe("2026-12-17");
    // Winter break is December 21 to January 1: after the 17th comes January 5.
    expect(await next("2026-12-18T15:00:00Z", reading.id)).toBe("2027-01-05");
    // Clocks go forward on March 14: 11:59 pm on Sunday is still Sunday, one minute later Monday.
    expect(await next("2027-03-15T03:59:00Z", "group-soccer")).toBe("2027-03-15");
    expect(await next("2027-03-15T04:01:00Z", "group-soccer")).toBe("2027-03-15");
    expect(await next("2027-03-15T21:00:00Z", "group-soccer")).toBe("2027-03-17");
    // The last meeting is Wednesday May 26; after it there is none.
    expect(await next("2027-05-26T20:00:00Z", "group-soccer")).toBe("2027-05-26");
    expect(await next("2027-05-26T21:00:00Z", "group-soccer")).toBeNull();
    // No set times.
    expect(await next("2026-12-09T15:00:00Z", "group-hifdh")).toBeNull();
    // The calendar skips the break too, and there is no register to take in it.
    setNow("2026-12-22T15:00:00Z");
    const events = await as(DEMO.studentK5).calendar.events({
      from: "2026-12-21",
      to: "2027-01-05",
    });
    expect(
      events.filter((e) => e.id.startsWith("group-meeting-")).map((e) => e.startsAt.slice(0, 10)),
    ).toEqual(["2027-01-05"]);
  });
});
