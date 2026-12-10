// Loop 3 of the pilot (issue 131): announcements, the calendar with its iCal feeds (#36), and
// messages, served from PostgreSQL. The rules match packages/fake-data (docs/privacy.md).
import { implement, ORPCError } from "@orpc/server";
import {
  type AnnouncementCard,
  type Audience,
  type CalendarEvent,
  canAnnounce,
  canChangeAnnouncement,
  canMarkUrgent,
  contract,
  type FeedEvent,
  hasRole,
  type PersonId,
  SectionId,
  type ThreadWithPeople,
  toICalendar,
} from "@school-os/contract";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  type Context,
  can,
  childrenOf,
  inForceOn,
  isAdmin,
  mustExist,
  schoolToday,
  viewer,
} from "./access.ts";
import * as audit from "./audit.ts";
import type { NewNotice } from "./notifications.ts";
import { sectionsWhere, toPerson } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = implement(contract).$context<Context>();
type PersonRow = typeof t.person.$inferSelect;
type EventRow = typeof t.calendarEvent.$inferSelect;

const peopleById = async (db: SchoolDb, ids: PersonId[]) => {
  const rows = ids.length ? await db.select().from(t.person).where(inArray(t.person.id, ids)) : [];
  return new Map(rows.map((r) => [r.id, r]));
};

async function school(db: SchoolDb) {
  const [row] = await db.select().from(t.school);
  if (!row) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "School not seeded." });
  return row;
}

/** School-local wall time now, "2026-12-09T13:05:00". */
async function stamp(db: SchoolDb) {
  const { timeZone } = await school(db);
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    dateStyle: "short",
    timeStyle: "medium",
  })
    .format(new Date())
    .replace(" ", "T");
}

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Students and sections an announcement or event reaches for this viewer. */
async function reach(db: SchoolDb, person: PersonRow, studentId?: PersonId) {
  if (studentId) await can.seeStudent(db, person, studentId);
  const students = studentId
    ? [...(await peopleById(db, [studentId])).values()]
    : hasRole(person, "parent")
      ? await childrenOf(db, person.id)
      : hasRole(person, "student")
        ? [person]
        : [];
  // Only classes the person (or their child) is in today: leaving a class stops its news and feed.
  const today = await schoolToday(db);
  const members = await db
    .select({ id: t.sectionMember.sectionId })
    .from(t.sectionMember)
    .where(
      and(
        sql`(${t.sectionMember.personId} = ${person.id} and ${t.sectionMember.kind} = 'teacher') or ${inArray(
          t.sectionMember.personId,
          students.map((s) => s.id),
        )}`,
        inForceOn(t.sectionMember.startsOn, t.sectionMember.endsOn, today),
      ),
    );
  return {
    students,
    sectionIds: new Set(members.map((m) => m.id)),
    // Admins see everything school-wide, unless they ask about one student.
    everything: hasRole(person, "admin") && !studentId,
  };
}

const audienceIncludes = (a: Audience, students: PersonRow[], sectionIds: Set<string>) =>
  a.scope === "school" ||
  (a.scope === "grade"
    ? students.some((s) => s.gradeLevel === a.gradeLevel)
    : sectionIds.has(a.sectionId));

/** IDs of the students an audience reaches. */
async function audienceStudents(db: SchoolDb, a: Audience) {
  if (a.scope === "section") {
    const [section] = await sectionsWhere(db, [a.sectionId]);
    return section?.studentIds ?? [];
  }
  const rows = await db
    .select({ id: t.person.id, roles: t.person.roles, gradeLevel: t.person.gradeLevel })
    .from(t.person);
  return rows
    .filter((p) => hasRole(p, "student") && (a.scope === "school" || p.gradeLevel === a.gradeLevel))
    .map((p) => p.id);
}

// ---- Announcements

async function postable(db: SchoolDb, person: PersonRow, audience: Audience) {
  const section =
    audience.scope === "section" ? (await sectionsWhere(db, [audience.sectionId]))[0] : undefined;
  if (audience.scope === "section" && !section) throw new ORPCError("FORBIDDEN");
  if (!canAnnounce(person, audience, section)) throw new ORPCError("FORBIDDEN");
}

async function changeable(context: Context, id: string) {
  const actor = await viewer(context);
  const [row] = await context.db.select().from(t.announcement).where(eq(t.announcement.id, id));
  if (!row) throw new ORPCError("NOT_FOUND");
  if (!canChangeAnnouncement(actor, row)) throw new ORPCError("FORBIDDEN");
  return { actor, row };
}

async function cards(db: SchoolDb, rows: (typeof t.announcement.$inferSelect)[]) {
  const authors = await peopleById(db, [...new Set(rows.map((r) => r.authorId))]);
  const sectionIds = rows.flatMap((r) =>
    r.audience.scope === "section" ? [r.audience.sectionId] : [],
  );
  const sections = sectionIds.length
    ? await db.select().from(t.section).where(inArray(t.section.id, sectionIds))
    : [];
  return rows.map(({ editedAt, ...a }): AnnouncementCard => {
    const author = mustExist(authors.get(a.authorId));
    const postedAs =
      a.audience.scope === "section" || !hasRole(author, "admin")
        ? undefined
        : author.permissions.includes("principal")
          ? ("principal" as const)
          : author.permissions.includes("office")
            ? ("office" as const)
            : undefined;
    const sectionId = a.audience.scope === "section" ? a.audience.sectionId : undefined;
    const courseName = sections.find((s) => s.id === sectionId)?.courseName;
    return {
      ...a,
      ...(editedAt && { editedAt }),
      author: {
        givenName: author.givenName,
        familyName: author.familyName,
        ...(author.arabicName && { arabicName: author.arabicName }),
      },
      ...(postedAs && { postedAs }),
      ...(courseName && { courseName }),
    };
  });
}

export const announcements = {
  list: os.announcements.list.handler(async ({ context, input }) => {
    const { db } = context;
    const { students, sectionIds, everything } = await reach(
      db,
      await viewer(context),
      input.studentId,
    );
    const rows = await db.select().from(t.announcement).orderBy(desc(t.announcement.publishedAt));
    return cards(
      db,
      rows.filter((a) => everything || audienceIncludes(a.audience, students, sectionIds)),
    );
  }),
  reach: os.announcements.reach.handler(async ({ context, input }) => {
    const { db } = context;
    await postable(db, await viewer(context), input.audience);
    const students = await audienceStudents(db, input.audience);
    if (students.length === 0) return { families: 0 };
    const rows = await db
      .selectDistinct({ id: t.familyMember.familyId })
      .from(t.familyMember)
      .where(and(eq(t.familyMember.kind, "student"), inArray(t.familyMember.personId, students)));
    return { families: rows.length };
  }),
  create: os.announcements.create.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const author = await viewer(context);
    await postable(db, author, input.audience);
    if (input.urgent && !canMarkUrgent(author)) throw new ORPCError("FORBIDDEN");
    const [row] = await db
      .insert(t.announcement)
      .values({
        id: `announcement-${crypto.randomUUID()}`,
        schoolId,
        authorId: author.id,
        audience: input.audience,
        title: input.title,
        body: input.body,
        publishedAt: await stamp(db),
        urgent: input.urgent,
      })
      .returning();
    // Families by inbox and email; students in their inbox.
    const students = await audienceStudents(db, input.audience);
    await context.notify?.({
      title: input.title,
      body: input.body,
      people: students,
      guardiansOf: students,
    });
    return mustExist((await cards(db, [mustExist(row)]))[0]);
  }),
  update: os.announcements.update.handler(async ({ context, input }) => {
    const { actor, row } = await changeable(context, input.id);
    if (input.urgent && !row.urgent && !canMarkUrgent(actor)) throw new ORPCError("FORBIDDEN");
    const [updated] = await context.db
      .update(t.announcement)
      .set({
        title: input.title,
        body: input.body,
        urgent: input.urgent,
        editedAt: await stamp(context.db),
      })
      .where(eq(t.announcement.id, row.id))
      .returning();
    return mustExist((await cards(context.db, [mustExist(updated)]))[0]);
  }),
  delete: os.announcements.delete.handler(async ({ context, input }) => {
    const { row } = await changeable(context, input.id);
    await context.db.delete(t.announcement).where(eq(t.announcement.id, row.id));
    return { ok: true };
  }),
};

// ---- Calendar

const toEvent = ({ public: _public, workKind, ownerId, ...e }: EventRow): CalendarEvent => ({
  ...e,
  ...(workKind && { workKind }),
  ...(ownerId && { ownerId }),
});

async function eventsFor(
  db: SchoolDb,
  person: PersonRow,
  from: string,
  to: string,
  studentId?: PersonId,
) {
  const { students, sectionIds, everything } = await reach(db, person, studentId);
  const isStaff = hasRole(person, "teacher") || hasRole(person, "admin");
  const rows = await db
    .select()
    .from(t.calendarEvent)
    .where(
      and(
        sql`left(${t.calendarEvent.endsAt}, 10) >= ${from}`,
        sql`left(${t.calendarEvent.startsAt}, 10) <= ${to}`,
      ),
    )
    .orderBy(asc(t.calendarEvent.startsAt));
  return rows
    .filter((e) =>
      e.ownerId !== null
        ? e.ownerId === person.id && !studentId
        : // Project due dates are staff work (#31).
          e.kind === "project"
          ? isStaff && !studentId
          : // The office sees school and grade events, not every class test.
            (everything && e.audience.scope !== "section") ||
            audienceIncludes(e.audience, students, sectionIds),
    )
    .map(toEvent);
}

/** sectionId "" is the person's own feed; each class feed has its own token and its own reset. */
async function feedTokenOf(db: SchoolDb, personId: PersonId, sectionId: string, reset: boolean) {
  const token = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
  if (reset) {
    await db
      .insert(t.calendarFeed)
      .values({ personId, sectionId, token })
      .onConflictDoUpdate({
        target: [t.calendarFeed.personId, t.calendarFeed.sectionId],
        set: { token, fetchCount: 0, lastUsedAt: null },
      });
    return token;
  }
  await db.insert(t.calendarFeed).values({ personId, sectionId, token }).onConflictDoNothing();
  const [row] = await db
    .select()
    .from(t.calendarFeed)
    .where(and(eq(t.calendarFeed.personId, personId), eq(t.calendarFeed.sectionId, sectionId)));
  return mustExist(row).token;
}

/** Private feeds are on unless the admin turned them off school-wide or for any of the person's roles. */
const feedsOnFor = async (db: SchoolDb, person: PersonRow) => {
  const { feedSettings: f } = await school(db);
  return f.enabled && !person.roles.some((r) => f.offForRoles.includes(r));
};

/** A class the person is in today, or NOT_FOUND / FORBIDDEN. */
async function classOf(db: SchoolDb, person: PersonRow, sectionId: SectionId) {
  const [section] = await sectionsWhere(db, [sectionId]);
  if (!section) throw new ORPCError("NOT_FOUND");
  if (!(await reach(db, person)).sectionIds.has(section.id)) throw new ORPCError("FORBIDDEN");
  return section;
}

async function feedLink(context: Context, sectionId: SectionId | undefined, reset = false) {
  const { db } = context;
  const person = await viewer(context);
  if (!(await feedsOnFor(db, person))) throw new ORPCError("FORBIDDEN");
  if (sectionId) await classOf(db, person, sectionId);
  const token = await feedTokenOf(db, person.id, sectionId ?? "", reset);
  return { schoolId: context.schoolId, url: `${context.origin}/calendar/feed/${token}.ics` };
}

const toFeed = (e: CalendarEvent | EventRow, title = e.title): FeedEvent => ({
  id: e.id,
  title,
  start: e.startsAt,
  end: e.endsAt,
  allDay: e.allDay,
});

async function buildFeed(db: SchoolDb, name: string, filename: string, events: FeedEvent[]) {
  const s = await school(db);
  return {
    name,
    filename,
    // shortcut: UIDs use the school ID as host, so they stay stable if the school moves host.
    ics: toICalendar({
      name,
      host: `${s.id}.school-os`,
      timeZone: s.timeZone,
      stamp: await stamp(db),
      events,
    }),
  };
}

/** Everything the person sees, a year ahead; a parent's class dates name the child. No grades, no notes. */
async function personalFeed(db: SchoolDb, person: PersonRow) {
  const today = (await stamp(db)).slice(0, 10);
  const { students, sectionIds } = await reach(db, person);
  const sections = await sectionsWhere(db, [...sectionIds]);
  const events = (await eventsFor(db, person, addDays(today, -30), addDays(today, 365))).flatMap(
    (e) => {
      const a = e.audience;
      const section =
        a.scope === "section" ? sections.find((s) => s.id === a.sectionId) : undefined;
      if (!hasRole(person, "parent") || !section) return [toFeed(e)];
      return students
        .filter((st) => section.studentIds.includes(st.id))
        .map((st) => ({ ...toFeed(e, `${st.givenName}: ${e.title}`), id: `${e.id}-${st.id}` }));
    },
  );
  const s = await school(db);
  return buildFeed(
    db,
    `${s.shortName}: ${person.givenName} ${person.familyName}`,
    "my-school-calendar.ics",
    events,
  );
}

/** School events an admin marked public. Never class or personal events, so never a student's name. */
async function publicFeed(db: SchoolDb) {
  const rows = await db
    .select()
    .from(t.calendarEvent)
    .where(eq(t.calendarEvent.public, true))
    .orderBy(asc(t.calendarEvent.startsAt));
  return buildFeed(
    db,
    (await school(db)).name,
    "school-events.ics",
    rows.filter((e) => e.audience.scope === "school" && !e.ownerId).map((e) => toFeed(e)),
  );
}

/** The feed behind a secret link, counting the fetch so a leaked link can be spotted; undefined if unknown. */
export async function feedForToken(db: SchoolDb, token: string) {
  const [row] = await db
    .update(t.calendarFeed)
    .set({ fetchCount: sql`${t.calendarFeed.fetchCount} + 1`, lastUsedAt: sql`now()` })
    .where(eq(t.calendarFeed.token, token))
    .returning();
  if (!row) return undefined;
  const person = (await peopleById(db, [row.personId])).get(row.personId);
  if (!person || !(await feedsOnFor(db, person))) return undefined;
  if (!row.sectionId) return personalFeed(db, person);
  // Leaving the class stops its feed.
  const section = await classOf(db, person, SectionId.parse(row.sectionId)).catch(() => undefined);
  return section && classFeed(db, section);
}

/** The public school feed, or undefined until an admin turns it on (#36). */
export async function publicFeedIfOn(db: SchoolDb) {
  return (await school(db)).feedSettings.publicFeed ? publicFeed(db) : undefined;
}

async function classFeed(db: SchoolDb, section: Awaited<ReturnType<typeof classOf>>) {
  const rows = await db.select().from(t.calendarEvent).orderBy(asc(t.calendarEvent.startsAt));
  return buildFeed(
    db,
    section.courseName,
    `${section.id}.ics`,
    rows
      .filter((e) => e.audience.scope === "section" && e.audience.sectionId === section.id)
      .map((e) => toFeed(e)),
  );
}

async function principal(context: Context) {
  if (!isAdmin(await viewer(context), "principal")) throw new ORPCError("FORBIDDEN");
}

export const calendar = {
  events: os.calendar.events.handler(async ({ context, input }) =>
    eventsFor(context.db, await viewer(context), input.from, input.to, input.studentId),
  ),
  sections: os.calendar.sections.handler(async ({ context }) => {
    const { students, sectionIds } = await reach(context.db, await viewer(context));
    const sections = await sectionsWhere(context.db, [...sectionIds]);
    return sections.map((s) => ({
      id: s.id,
      courseName: s.courseName,
      gradeLevel: s.gradeLevel,
      studentIds: students.filter((st) => s.studentIds.includes(st.id)).map((st) => st.id),
    }));
  }),
  createPersonal: os.calendar.createPersonal.handler(async ({ context, input }) => {
    const startsAt = `${input.date}T${input.time ?? "00:00"}:00`;
    const [row] = await context.db
      .insert(t.calendarEvent)
      .values({
        id: `event-personal-${crypto.randomUUID()}`,
        schoolId: context.schoolId,
        title: input.title,
        startsAt,
        endsAt: input.time ? startsAt : `${input.date}T23:59:00`,
        allDay: !input.time,
        audience: { scope: "school" },
        kind: "personal",
        ownerId: (await viewer(context)).id,
      })
      .returning();
    return toEvent(mustExist(row));
  }),
  feed: os.calendar.feed.handler(async ({ context, input }) => {
    const { db } = context;
    const person = await viewer(context);
    if (input.scope === "public") return publicFeed(db);
    if (input.scope === "me") return personalFeed(db, person);
    if (!input.sectionId) throw new ORPCError("NOT_FOUND");
    return classFeed(db, await classOf(db, person, input.sectionId));
  }),
  feedLink: os.calendar.feedLink.handler(({ context, input }) =>
    feedLink(context, input?.sectionId),
  ),
  resetFeed: os.calendar.resetFeed.handler(({ context, input }) =>
    feedLink(context, input?.sectionId, true),
  ),
  feedSettings: os.calendar.feedSettings.handler(async ({ context }) => {
    await principal(context);
    return (await school(context.db)).feedSettings;
  }),
  setFeedSettings: os.calendar.setFeedSettings.handler(async ({ context, input }) => {
    await principal(context);
    await context.db.update(t.school).set({ feedSettings: input });
    return input;
  }),
};

// ---- Messages

/** Unread when someone else wrote since the person last opened it, or they marked it unread. */
function isUnread(
  messages: { authorId: string; sentAt: string }[],
  readAt: string | undefined,
  personId: string,
) {
  const last = messages.at(-1);
  if (!last) return false;
  return readAt === undefined ? last.authorId !== personId : readAt < last.sentAt;
}

/** Threads as `personId` sees them, in the order of `ids`. */
async function threadViews(
  db: SchoolDb,
  ids: string[],
  personId: string,
): Promise<ThreadWithPeople[]> {
  if (ids.length === 0) return [];
  const [threads, participants, messages] = await Promise.all([
    db.select().from(t.messageThread).where(inArray(t.messageThread.id, ids)),
    db
      .select()
      .from(t.threadParticipant)
      .where(inArray(t.threadParticipant.threadId, ids))
      .orderBy(asc(t.threadParticipant.position)),
    db
      .select()
      .from(t.message)
      .where(inArray(t.message.threadId, ids))
      .orderBy(asc(t.message.sentAt), sql`length(${t.message.id})`, asc(t.message.id)),
  ]);
  const people = await peopleById(db, [...new Set(participants.map((p) => p.personId))]);
  const sectionIds = threads.flatMap((th) => th.sectionId ?? []);
  const sections = sectionIds.length
    ? await db.select().from(t.section).where(inArray(t.section.id, sectionIds))
    : [];
  return ids.map((id) => {
    const { studentId, sectionId, ...th } = mustExist(threads.find((x) => x.id === id));
    const ps = participants.filter((p) => p.threadId === id);
    const ms = messages
      .filter((m) => m.threadId === id)
      .map((m) => ({ id: m.id, authorId: m.authorId, body: m.body, sentAt: m.sentAt }));
    const mine = ps.find((p) => p.personId === personId);
    const sectionName = sections.find((s) => s.id === sectionId)?.courseName;
    return {
      ...th,
      ...(studentId && { studentId }),
      ...(sectionId && { sectionId }),
      participantIds: ps.map((p) => p.personId),
      participants: ps.flatMap((p) => {
        const row = people.get(p.personId);
        return row ? [toPerson(row)] : [];
      }),
      messages: ms,
      readAt: Object.fromEntries(
        ps.flatMap((p) => (p.readAt === null ? [] : [[p.personId, p.readAt]])),
      ),
      ...(sectionName && { sectionName }),
      unread: isUnread(ms, mine?.readAt ?? undefined, personId),
      starred: mine?.starred ?? false,
      archived: mine?.archived ?? false,
    };
  });
}

/** Someone else's thread answers NOT_FOUND, the same as a missing one, so IDs reveal nothing. */
async function ownThread(db: SchoolDb, threadId: string, personId: PersonId) {
  const [row] = await db
    .select()
    .from(t.threadParticipant)
    .where(
      and(eq(t.threadParticipant.threadId, threadId), eq(t.threadParticipant.personId, personId)),
    );
  if (!row) throw new ORPCError("NOT_FOUND");
}

/**
 * Adds a message inside the caller's transaction; it brings the thread back to everyone's inbox.
 * Returns the notice for the others, to send once the transaction commits.
 */
async function addMessage(
  tx: SchoolDb,
  threadId: string,
  author: PersonRow,
  body: string,
  sentAt: string,
): Promise<NewNotice> {
  // Lock the thread so two replies at once get consecutive message IDs instead of colliding.
  const [thread] = await tx
    .select()
    .from(t.messageThread)
    .where(eq(t.messageThread.id, threadId))
    .for("update");
  const [{ count } = { count: 0 }] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(t.message)
    .where(eq(t.message.threadId, threadId));
  await tx
    .insert(t.message)
    .values({ id: `${threadId}-m${count}`, threadId, authorId: author.id, body, sentAt });
  await tx
    .update(t.threadParticipant)
    .set({ archived: false })
    .where(eq(t.threadParticipant.threadId, threadId));
  await tx
    .update(t.threadParticipant)
    .set({ readAt: sentAt })
    .where(
      and(eq(t.threadParticipant.threadId, threadId), eq(t.threadParticipant.personId, author.id)),
    );
  const others = (
    await tx.select().from(t.threadParticipant).where(eq(t.threadParticipant.threadId, threadId))
  )
    .map((p) => p.personId)
    .filter((id) => id !== author.id);
  // The notice says who wrote, not what: the message stays behind sign-in.
  return {
    title: `New message: ${mustExist(thread).subject}`,
    body: `${author.givenName} ${author.familyName} wrote to you. Sign in to read and reply.`,
    people: others,
  };
}

/** Families of a student, each with its guardians: one family is one household. */
async function familiesOf(db: SchoolDb, studentIds: PersonId[]) {
  if (studentIds.length === 0) return [];
  const families = await db
    .select({ id: t.familyMember.familyId })
    .from(t.familyMember)
    .where(and(eq(t.familyMember.kind, "student"), inArray(t.familyMember.personId, studentIds)));
  const ids = [...new Set(families.map((f) => f.id))].toSorted();
  if (ids.length === 0) return [];
  const members = await db
    .select()
    .from(t.familyMember)
    .where(inArray(t.familyMember.familyId, ids))
    .orderBy(asc(t.familyMember.personId));
  return ids.map((id) => ({
    id,
    guardianIds: members
      .filter((m) => m.familyId === id && m.kind === "guardian")
      .map((m) => m.personId),
    studentIds: members
      .filter((m) => m.familyId === id && m.kind === "student")
      .map((m) => m.personId),
  }));
}

/**
 * Classes a person may write about: a teacher their own, the principal and office every class.
 * Parents and students reply only. Families are reached through their child.
 */
async function recipients(db: SchoolDb, person: PersonRow) {
  const all = hasRole(person, "admin") && person.permissions.some((p) => p !== "billing");
  if (!hasRole(person, "teacher") && !all) return [];
  const sections = (await sectionsWhere(db)).filter((s) => all || s.teacherIds.includes(person.id));
  const studentIds = [...new Set(sections.flatMap((s) => s.studentIds))];
  const families = await familiesOf(db, studentIds);
  const people = await peopleById(db, [...studentIds, ...families.flatMap((f) => f.guardianIds)]);
  const guardiansOf = (studentId: PersonId) =>
    families
      .filter((f) => f.studentIds.includes(studentId))
      .flatMap((f) => f.guardianIds)
      .flatMap((id) => people.get(id) ?? [])
      .map(toPerson);
  return sections.map((s) => ({
    section: { id: s.id, courseName: s.courseName },
    students: s.studentIds
      .flatMap((id) => people.get(id) ?? [])
      .map((student) => ({ student: toPerson(student), guardians: guardiansOf(student.id) }))
      .filter((r) => r.guardians.length > 0)
      .sort((a, b) => a.student.familyName.localeCompare(b.student.familyName)),
  }));
}

export const messaging = {
  threads: os.messaging.threads.handler(async ({ context }) => {
    const { db } = context;
    const me = await viewer(context);
    const rows = await db
      .select({ id: t.threadParticipant.threadId, last: sql<string>`max(${t.message.sentAt})` })
      .from(t.threadParticipant)
      .innerJoin(t.message, eq(t.message.threadId, t.threadParticipant.threadId))
      .where(eq(t.threadParticipant.personId, me.id))
      .groupBy(t.threadParticipant.threadId)
      .orderBy(sql`max(${t.message.sentAt}) desc`, asc(t.threadParticipant.threadId));
    return threadViews(
      db,
      rows.map((r) => r.id),
      me.id,
    );
  }),
  recipients: os.messaging.recipients.handler(async ({ context }) =>
    recipients(context.db, await viewer(context)),
  ),
  start: os.messaging.start.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const me = await viewer(context);
    const section = (await recipients(db, me)).find((r) => r.section.id === input.sectionId);
    const allowed = new Set(section?.students.map((s) => s.student.id));
    if (!section || !input.studentIds.every((id) => allowed.has(id)))
      throw new ORPCError("FORBIDDEN");
    // One conversation per family, so families never see each other. A child with two homes has two.
    const chosen = new Set(input.studentIds);
    const families = await familiesOf(db, input.studentIds);
    const sentAt = await stamp(db);
    const ids: string[] = [];
    // All families or none, so a failure part-way never leaves some families written to twice on retry.
    const notices = await db.transaction(async (tx) => {
      const out: NewNotice[] = [];
      for (const f of families) {
        if (f.guardianIds.length === 0) continue;
        const id = `thread-${crypto.randomUUID()}`;
        await tx.insert(t.messageThread).values({
          id,
          schoolId,
          subject: input.subject,
          studentId: f.studentIds.find((s) => chosen.has(s)),
          sectionId: input.sectionId,
        });
        await tx.insert(t.threadParticipant).values(
          [me.id, ...f.guardianIds].map((personId, position) => ({
            threadId: id,
            personId,
            position,
          })),
        );
        out.push(await addMessage(tx, id, me, input.body, sentAt));
        ids.push(id);
      }
      return out;
    });
    for (const notice of notices) await context.notify?.(notice);
    return threadViews(db, ids, me.id);
  }),
  send: os.messaging.send.handler(async ({ context, input }) => {
    const me = await viewer(context);
    await ownThread(context.db, input.threadId, me.id);
    const sentAt = await stamp(context.db);
    const notice = await context.db.transaction((tx) =>
      addMessage(tx, input.threadId, me, input.body, sentAt),
    );
    await context.notify?.(notice);
    return mustExist((await threadViews(context.db, [input.threadId], me.id))[0]);
  }),
  update: os.messaging.update.handler(async ({ context, input }) => {
    const { db } = context;
    const me = await viewer(context);
    await ownThread(db, input.threadId, me.id);
    const [last] = await db
      .select({ sentAt: t.message.sentAt })
      .from(t.message)
      .where(eq(t.message.threadId, input.threadId))
      .orderBy(desc(t.message.sentAt))
      .limit(1);
    const changes = {
      ...(input.unread !== undefined && { readAt: input.unread ? "" : (last?.sentAt ?? "") }),
      ...(input.starred !== undefined && { starred: input.starred }),
      ...(input.archived !== undefined && { archived: input.archived }),
    };
    if (Object.keys(changes).length > 0)
      await db
        .update(t.threadParticipant)
        .set(changes)
        .where(
          and(
            eq(t.threadParticipant.threadId, input.threadId),
            eq(t.threadParticipant.personId, me.id),
          ),
        );
    return mustExist((await threadViews(db, [input.threadId], me.id))[0]);
  }),
  oversee: os.messaging.oversee.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const me = await viewer(context);
    if (!isAdmin(me, "office")) throw new ORPCError("FORBIDDEN");
    const [thread] = await db
      .select()
      .from(t.messageThread)
      .where(eq(t.messageThread.id, input.threadId));
    if (!thread) throw new ORPCError("NOT_FOUND");
    await audit.record(db, {
      schoolId,
      actorId: me.id,
      subjectId: thread.id,
      action: "thread.opened",
      reason: input.reason,
    });
    return mustExist((await threadViews(db, [thread.id], me.id))[0]);
  }),
};
