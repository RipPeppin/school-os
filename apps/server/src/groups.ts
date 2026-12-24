// Groups that aren't classes (issue 483): who sees which part of a group is groupFor's, in the
// contract; who may change them is access.ts's. Every change is logged with what it replaced.
import { ORPCError } from "@orpc/server";
import {
  type CalendarEvent,
  canSeeStudent,
  GROUP_EVENT,
  groupFor,
  GroupPerson,
  holds,
  mayManageGroups,
  meetsOn,
  nextMeeting,
  type PersonId,
  runsGroup,
  StudentGroup,
} from "@school-os/contract";
import { and, arrayOverlaps, asc, eq, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";
import {
  authed,
  awayOn,
  memberOn,
  can,
  childrenAmong,
  factsOf,
  GROUP_ROLES,
  groupPlace,
  mustExist,
  namedInGroups,
  present,
  type SignedIn,
  type Viewing,
  goneFrom,
} from "./access.ts";
import * as audit from "./audit.ts";
import { addDays, noSchoolDays, schoolNow } from "./clock.ts";
import { shared } from "./db/share.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { contentsVersion, refuseStaleList } from "./versions.ts";

const os = authed;
const g = t.studentGroup;

// present drops nulls, and a group with no schedule keeps its null.
export const toGroup = (row: typeof g.$inferSelect) =>
  StudentGroup.parse({ ...present(row), schedule: row.schedule });
const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });

const each = (list: readonly (string | number)[]) =>
  [...new Set(list)].map(String).toSorted((a, b) => a.localeCompare(b));

/**
 * What the group's editor saves is its version (issue 983). Not the attendance switch, saved apart,
 * nor the students who left the school, whom the editor never sees.
 */
const versionOfGroup = (
  group: Pick<StudentGroup, "name" | "kindId" | "ownerId" | "staffIds" | "studentIds" | "schedule">,
  away: ReadonlySet<PersonId>,
) =>
  contentsVersion([
    group.name,
    group.kindId,
    group.ownerId,
    each(group.staffIds),
    each(group.studentIds.filter((id) => !away.has(id))),
    group.schedule && { ...group.schedule, days: each(group.schedule.days) },
  ]);

export async function settingsOf(db: SchoolDb, schoolId: string) {
  const [school] = await db
    .select({ kinds: t.school.groupKinds, attendance: t.school.groupAttendance })
    .from(t.school)
    .where(eq(t.school.id, schoolId));
  return mustExist(school);
}
const kindsOf = async (db: SchoolDb, schoolId: string) => (await settingsOf(db, schoolId)).kinds;

/** Each student's classes today, for canSeeStudent. */
export async function classesToday(db: SchoolDb, studentIds: PersonId[], today: string) {
  const rows = studentIds.length
    ? await db
        .select({ personId: t.sectionMember.personId, sectionId: t.sectionMember.sectionId })
        .from(t.sectionMember)
        .where(
          and(
            eq(t.sectionMember.kind, "student"),
            inArray(t.sectionMember.personId, studentIds),
            memberOn(today),
          ),
        )
    : [];
  const map = new Map<PersonId, (typeof rows)[number]["sectionId"][]>();
  for (const r of rows) map.set(r.personId, [...(map.get(r.personId) ?? []), r.sectionId]);
  return map;
}

/** Minutes after midnight as "HH:MM:SS"; the end of the day stays on the same date. */
const clock = (minutes: number) => {
  const m = Math.min(minutes, 1439);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00`;
};

const scheduledGroups = shared((db: SchoolDb) => db.select().from(g).where(isNotNull(g.schedule)));

/**
 * Each meeting from..to of the groups the viewer runs, is in, or has a child in, or with
 * `studentId` only that student's (issue 510). Members, their families and the group's staff all
 * already see the student, so a private kind's group needs no more checks (groupFor).
 */
export async function groupMeetings(
  v: Viewing,
  from: string,
  to: string,
  studentId?: PersonId,
): Promise<CalendarEvent[]> {
  const { db, viewer } = v;
  // A child who left brings no more meetings (issue 925).
  const kids = new Set((await factsOf(v)).children.map((c) => c.studentId));
  const gone = await goneFrom(v);
  const rows = (await scheduledGroups(db)).map(toGroup);
  const mine = rows.flatMap((group) => {
    const s = group.schedule;
    const members = group.studentIds.filter((id) => !gone.has(id));
    const childIds = members.filter((id) => kids.has(id));
    const shown = studentId
      ? members.includes(studentId)
      : group.ownerId === viewer.id ||
        group.staffIds.includes(viewer.id) ||
        members.includes(viewer.id) ||
        childIds.length > 0;
    return s && shown ? [{ group, s, childIds }] : [];
  });
  // Read the holidays only for someone with a group to show: most calendars have none.
  if (!mine.length) return [];
  const closed = await noSchoolDays(db, from, to);
  return mine.flatMap(({ group, s, childIds }) => {
    const runsStaff = group.ownerId === viewer.id || group.staffIds.includes(viewer.id);
    const only = studentId ? [studentId] : runsStaff ? undefined : childIds;
    const title = s.room ? `${group.name} (${s.room})` : group.name;
    const events: CalendarEvent[] = [];
    for (let day = from; day <= to; day = addDays(day, 1))
      if (meetsOn(s, day, closed))
        events.push({
          id: `${GROUP_EVENT}${group.id}-${day}`,
          schoolId: group.schoolId,
          title,
          startsAt: `${day}T${clock(s.startsAt)}`,
          endsAt: `${day}T${clock(s.endsAt)}`,
          allDay: false,
          audience: { scope: "school" },
          kind: "meeting",
          ...(only?.length && { studentIds: only }),
        });
    return events;
  });
}

/** Does this person run any group, as its owner or one of its staff? */
export async function runsAnyGroup(db: Pick<SchoolDb, "select">, personId: PersonId) {
  const rows = await db
    .select({ id: g.id })
    .from(g)
    .where(or(eq(g.ownerId, personId), sql`${g.staffIds} ? ${personId}`))
    .limit(1);
  return rows.length > 0;
}

export async function visibleGroups(context: Viewing & { schoolId: string }, where?: SQL) {
  const { db, schoolId, today } = context;
  const facts = await factsOf(context);
  const { kinds, attendance } = await settingsOf(db, schoolId);
  const away = await awayOn(db, today);
  // A student who left the school is off every group's list; the row keeps them (issue 947).
  const rows = (await db.select().from(g).where(where).orderBy(asc(g.name))).map((row) => {
    const group = toGroup(row);
    return { ...group, studentIds: group.studentIds.filter((id) => !away.has(id)) };
  });
  const classes = await classesToday(db, [...new Set(rows.flatMap((r) => r.studentIds))], today);
  const seen = new Map<PersonId, boolean>();
  const sees = (id: PersonId) => {
    let ok = seen.get(id);
    if (ok === undefined) seen.set(id, (ok = canSeeStudent(facts, id, classes.get(id) ?? [])));
    return ok;
  };
  const visible = rows.flatMap((row) => {
    const shown = groupFor(
      facts,
      row,
      kinds.find((k) => k.id === row.kindId),
      sees,
    );
    return shown ? [shown] : [];
  });
  return { visible, kinds, attendance };
}

/**
 * The students in each of these groups whom only the office may mark (issue 815): everyone who runs
 * the group is their parent. Someone who has left the school can't mark, so they don't count.
 */
export async function leftToOffice(db: SchoolDb, of: StudentGroup[]) {
  const ids = [...new Set(of.flatMap((x) => [x.ownerId, ...x.staffIds]))];
  const staff = ids.length
    ? await db
        .select({ id: t.person.id })
        .from(t.person)
        .where(and(inArray(t.person.id, ids), eq(t.person.disabled, false)))
    : [];
  const links = await childrenAmong(
    db,
    staff.map((s) => s.id),
    of.flatMap((x) => x.studentIds),
  );
  return new Map(
    of.map((x) => {
      const runners = staff.filter((s) => runsGroup(s.id, x));
      const left = x.studentIds.filter(
        (id) =>
          runners.length > 0 &&
          runners.every((s) => links.some((l) => l.staffId === s.id && l.studentId === id)),
      );
      return [x.id, left] as const;
    }),
  );
}

/** The groups the viewer may see (those matching `where`), with what their pages show. */
async function listed(context: SignedIn, where?: SQL) {
  const { db, viewer, today } = context;
  const { visible, kinds, attendance } = await visibleGroups(context, where);
  const named = new Set(visible.flatMap((v) => [v.ownerId, ...v.staffIds, ...v.studentIds]));
  const manages = mayManageGroups(viewer);
  const away = await awayOn(db, context.today);
  const staffGroups = manages ? await db.select().from(t.staffGroup) : [];
  const inStaffGroups = new Set(namedInGroups(staffGroups));
  // Someone who manages groups picks from every student and staff member; anyone else gets names only for what they see.
  const columns = {
    id: t.person.id,
    givenName: t.person.givenName,
    familyName: t.person.familyName,
    arabicName: t.person.arabicName,
    roles: t.person.roles,
    gradeLevel: t.person.gradeLevel,
    title: t.person.title,
  };
  // Same people as groupPlace: students, teachers, admins and staff groups' members, plus anyone named.
  const people = manages
    ? await db
        .select(columns)
        .from(t.person)
        .where(
          or(
            arrayOverlaps(t.person.roles, [...GROUP_ROLES]),
            inArray(t.person.id, [...named, ...inStaffGroups]),
          ),
        )
    : named.size
      ? await db
          .select(columns)
          .from(t.person)
          .where(inArray(t.person.id, [...named]))
      : [];
  const left = holds(viewer, "keepRegister")
    ? await leftToOffice(
        db,
        visible.filter((v) => attendance && v.takesAttendance),
      )
    : new Map<string, PersonId[]>();
  const facts = await factsOf(context);
  const mine = new Set<PersonId>(facts.children.map((c) => c.studentId));
  const classes = await classesToday(db, [...new Set(visible.flatMap((v) => v.studentIds))], today);
  const now = await schoolNow(db);
  // Every no-school day from today on, in one query however many groups there are.
  const closed = await noSchoolDays(db, today, addDays(today, 800));
  return {
    today,
    ...(manages && { kindsVersion: contentsVersion(kinds) }),
    groups: visible.map((v) => ({
      ...v,
      // Only for those who may save over it.
      ...(manages && { version: versionOfGroup(v, away) }),
      next: nextMeeting(v.schedule, now, closed),
      yourChildren: v.studentIds.filter((id) => mine.has(id)),
      yourStudents: v.studentIds.filter((id) =>
        (classes.get(id) ?? []).some((section) => facts.teaches.has(section)),
      ),
    })),
    kinds,
    attendance,
    officeMarks: [...left].flatMap(([id, students]) => (students.length > 0 ? [id] : [])),
    people: people.filter((p) => !away.has(p.id)).map((p) => GroupPerson.parse(present(p))),
  };
}

export const groups = {
  list: os.groups.list.handler(({ context }) => listed(context)),

  get: os.groups.get.handler(async ({ context, input }) => {
    const found = await listed(context, eq(g.id, input.id));
    // One they may not see answers as one that doesn't exist.
    if (found.groups.length === 0) throw new ORPCError("NOT_FOUND");
    return found;
  }),

  save: os.groups.save.handler(async ({ context, input }) => {
    const { db, schoolId, viewer } = context;
    can.manageGroups(viewer);
    const { version, ...draft } = input;
    return audit.change(db, async (tx) => {
      const [before] = draft.id
        ? await tx.select().from(g).where(eq(g.id, draft.id)).for("update")
        : [];
      if (draft.id && !before) throw new ORPCError("NOT_FOUND");
      // The editor never saw members who left the school; an edit keeps them (issue 947).
      const away = await awayOn(tx, context.today);
      if (before && version !== undefined) {
        const now = versionOfGroup(toGroup(before), away);
        refuseStaleList({ version: now, contents: now }, versionOfGroup(draft, away), version);
      }
      const kinds = await kindsOf(tx, schoolId);
      if (!kinds.some((k) => k.id === draft.kindId))
        throw refuse("Choose one of the school's kinds.");
      const gone = before?.studentIds.filter((id) => away.has(id)) ?? [];
      const group: StudentGroup = {
        ...draft,
        id: draft.id ?? `group-${crypto.randomUUID()}`,
        schoolId,
        studentIds: [...new Set([...draft.studentIds, ...gone])],
        staffIds: [...new Set(draft.staffIds)],
        takesAttendance: before?.takesAttendance ?? false,
      };
      const ids = [...new Set([group.ownerId, ...group.staffIds, ...group.studentIds])];
      const people = await tx
        .select({ id: t.person.id, roles: t.person.roles })
        .from(t.person)
        .where(inArray(t.person.id, ids));
      const staffGroups = await tx.select({ members: t.staffGroup.members }).from(t.staffGroup);
      const named = new Set(namedInGroups(staffGroups));
      const place = new Map(people.map((p) => [p.id, groupPlace(p, named)]));
      const staff = (id: PersonId) => place.get(id) === "staff";
      if (!group.studentIds.every((id) => place.get(id) === "student"))
        throw refuse("Only students can be a group's members.");
      if (!staff(group.ownerId) || !group.staffIds.every(staff))
        throw refuse("A group's owner and the people who run it must be staff.");
      // The attendance switch is setAttendance's alone, so an edit never writes back a stale value.
      const { id, takesAttendance: _, ...values } = group;
      await tx.insert(g).values(group).onConflictDoUpdate({ target: g.id, set: values });
      return {
        result: group,
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: id,
          action: "group.saved",
          before: before ? toGroup(before) : null,
          after: group,
        },
      };
    });
  }),

  delete: os.groups.delete.handler(async ({ context, input }) => {
    const { db, schoolId, viewer } = context;
    can.manageGroups(viewer);
    return audit.change(db, async (tx) => {
      const [before] = await tx.select().from(g).where(eq(g.id, input.id));
      if (!before) throw new ORPCError("NOT_FOUND");
      await tx.delete(g).where(eq(g.id, before.id));
      return {
        result: { ok: true },
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: before.id,
          action: "group.deleted",
          before: toGroup(before),
        },
      };
    });
  }),

  saveKinds: os.groups.saveKinds.handler(async ({ context, input }) => {
    const { db, schoolId, viewer } = context;
    can.manageGroups(viewer);
    const { kinds, version } = input;
    if (new Set(kinds.map((k) => k.id)).size !== kinds.length)
      throw refuse("Each kind needs its own ID.");
    if (new Set(kinds.map((k) => k.name.toLowerCase())).size !== kinds.length)
      throw refuse("Each kind needs its own name.");
    return audit.change(db, async (tx) => {
      // Saves of the list take turns. "No key": rows that name the school don't wait for it.
      await tx
        .select({ id: t.school.id })
        .from(t.school)
        .where(eq(t.school.id, schoolId))
        .for("no key update");
      const before = await kindsOf(tx, schoolId);
      const mine = contentsVersion(kinds);
      if (version !== undefined) {
        const now = contentsVersion(before);
        refuseStaleList({ version: now, contents: now }, mine, version);
      }
      const used = await tx.selectDistinct({ kindId: g.kindId }).from(g);
      if (used.some((u) => !kinds.some((k) => k.id === u.kindId)))
        throw refuse("A kind that groups still use can't be removed.");
      await tx.update(t.school).set({ groupKinds: kinds }).where(eq(t.school.id, schoolId));
      return {
        result: { kinds, version: mine },
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: schoolId,
          action: "groupKinds.saved",
          before,
          after: kinds,
        },
      };
    });
  }),

  allowAttendance: os.groups.allowAttendance.handler(async ({ context, input }) => {
    const { db, schoolId, viewer } = context;
    can.manageGroups(viewer);
    return audit.change(db, async (tx) => {
      await tx
        .update(t.school)
        .set({ groupAttendance: input.allowed })
        .where(eq(t.school.id, schoolId));
      return {
        result: input,
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: schoolId,
          action: "groupAttendance.allowed",
          allowed: input.allowed,
        },
      };
    });
  }),

  setAttendance: os.groups.setAttendance.handler(async ({ context, input }) => {
    const { db, schoolId, viewer } = context;
    return audit.change(db, async (tx) => {
      const [row] = await tx.select().from(g).where(eq(g.id, input.id)).for("update");
      if (!row) throw new ORPCError("NOT_FOUND");
      const before = toGroup(row);
      // Its owner, as the owner decided (issue 511), or whoever manages groups.
      if (before.ownerId !== viewer.id) can.manageGroups(viewer);
      if (input.on && !(await settingsOf(tx, schoolId)).attendance)
        throw refuse("The school hasn't let groups take attendance.");
      await tx.update(g).set({ takesAttendance: input.on }).where(eq(g.id, row.id));
      const after = { ...before, takesAttendance: input.on };
      return {
        result: after,
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: row.id,
          action: "group.saved",
          before,
          after,
        },
      };
    });
  }),
};
