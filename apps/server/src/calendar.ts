// The calendar with its iCal feeds (#36; loop 3 of the pilot, issue 131), served from PostgreSQL.
// The rules are docs/privacy.md's.
import { ORPCError } from "@orpc/server";
import {
  type CalendarEvent,
  type CalendarEventDetail,
  type FeedEvent,
  GROUP_EVENT,
  hasNoRole,
  holds,
  isSchoolEvent,
  onOwnDueDates,
  type PersonId,
  SchoolEventKind,
  SectionId,
  toICalendar,
} from "@school-os/contract";
import { and, asc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import {
  type SignedIn,
  type Viewing,
  type Reach,
  can,
  factsOf,
  isStaffAdmin,
  mayChangeEvent as mayChange,
  seesEveryClass,
  inForceOn,
  mustExist,
  reachOf,
  knowsProjectDate,
  seesEvent,
  authed,
  withAccess,
} from "./access.ts";
import { recipients } from "./announcements.ts";
import * as audit from "./audit.ts";
import { addDays, now, school, schoolNow as stamp, schoolToday } from "./clock.ts";
import { conferenceMeetings } from "./conferences.ts";
import { changedSince, contentsVersion } from "./versions.ts";
import { noteEventChange } from "./memo-changes.ts";
import { peopleById, sectionsWhere } from "./core.ts";
import { studentDueDates } from "./assignments.ts";
import { shared } from "./db/share.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { groupMeetings } from "./groups.ts";

import { recordMatch, rankedText, type SearchTerms } from "./search-query.ts";
const os = authed;
const KEEP_DELETED = 30 * 86_400_000;

/**
 * Purges events deleted over 30 days ago, far longer than Undo is on screen. The server's sweep
 * (main.ts) runs it for every school.
 */
export async function purgeDeletedEvents(db: SchoolDb) {
  const old = new Date(now().getTime() - KEEP_DELETED).toISOString();
  const gone = await db
    .delete(t.deletedCalendarEvent)
    .where(lt(t.deletedCalendarEvent.deletedAt, old))
    .returning({ id: t.deletedCalendarEvent.id });
  return gone.length;
}
type PersonRow = typeof t.person.$inferSelect;
type EventRow = typeof t.calendarEvent.$inferSelect;

const toEvent = ({
  public: _public,
  workKind,
  ownerId,
  place,
  note,
  ...e
}: EventRow): CalendarEvent => ({
  ...e,
  ...(workKind && { workKind }),
  ...(place && { place }),
  ...(note && { note }),
  ...(ownerId && { ownerId }),
});

/** The assignment behind a work event: its id is "due-" or, for a test, "event-" and the assignment's. */
const lineItemIdOf = (e: { id: string; kind: string }) =>
  e.kind === "due" || e.kind === "exam" ? e.id.replace(/^(due|event)-/, "") : undefined;

/** Events in the window, and the work events of line items moved to a student's own date. */
const eventRows = shared((db: SchoolDb, from: string, to: string, movedIds: string[]) => {
  // Times are "YYYY-MM-DDTHH:MM:SS" text, so plain comparisons match whole days and use the index.
  const inWindow = and(
    gte(t.calendarEvent.endsAt, from),
    lt(t.calendarEvent.startsAt, addDays(to, 1)),
  );
  const moved = movedIds.flatMap((id) => [`due-${id}`, `event-${id}`]);
  return db
    .select()
    .from(t.calendarEvent)
    .where(moved.length ? or(inWindow, inArray(t.calendarEvent.id, moved)) : inWindow);
});

/**
 * Calendar events the person sees on school dates from..to, both inclusive, each with the
 * children it is for when that is only some of them (see onOwnDueDates).
 */
async function datedFor(
  v: Viewing,
  from: string,
  to: string,
  studentId?: PersonId,
  includeOtherSections = false,
  otherSectionIds?: readonly SectionId[],
) {
  const { db, viewer: person } = v;
  if (includeOtherSections) can.seeOtherCalendarSections(person);
  const reach = await reachOf(v, studentId);
  const { teaches } = await factsOf(v);
  const studentIds = reach.students.map((s) => s.id);
  // Each child's work sits on their own due date, siblings in one class too (issues 197, 309).
  const dueDates = (await Promise.all(studentIds.map((id) => studentDueDates(db, id)))).flat();
  const movedIds = [...new Set(dueDates.map((d) => d.lineItemId))];
  const rows = await eventRows(db, from, to, movedIds.toSorted());
  const items = movedIds.length
    ? await db
        .select({ id: t.lineItem.id, dueAt: t.lineItem.dueAt, sectionId: t.lineItem.sectionId })
        .from(t.lineItem)
        .where(inArray(t.lineItem.id, movedIds))
    : [];
  const members = items.length
    ? await db
        .select({ personId: t.sectionMember.personId, sectionId: t.sectionMember.sectionId })
        .from(t.sectionMember)
        .where(
          and(
            inArray(t.sectionMember.personId, studentIds),
            inArray(
              t.sectionMember.sectionId,
              items.map((li) => li.sectionId),
            ),
            inForceOn(t.sectionMember.startsOn, t.sectionMember.endsOn, v.today),
          ),
        )
    : [];
  const seen = rows.filter((e) =>
    seesEvent(person, e, reach, studentId, includeOtherSections, otherSectionIds),
  );
  // A project for only the people on it keeps its date to them (issue 843).
  const projectDates = seen.flatMap((e) => (e.kind === "project" ? [e.id] : []));
  const known = projectDates.length
    ? await db
        .select({ id: t.calendarEvent.id })
        .from(t.calendarEvent)
        .where(and(inArray(t.calendarEvent.id, projectDates), knowsProjectDate(person)))
    : [];
  return seen
    .filter((e) => e.kind !== "project" || known.some((k) => k.id === e.id))
    .flatMap((row): { event: CalendarEvent; studentIds?: PersonId[] }[] => {
      const event = toEvent(row);
      const li = items.find((x) => x.id === lineItemIdOf(row));
      if (!li) return [{ event }];
      const ids = studentIds.filter((id) =>
        members.some((m) => m.personId === id && m.sectionId === li.sectionId),
      );
      // A teacher whose own child is in the class still sees the class's date.
      const classToo = !studentId && teaches.has(SectionId.parse(li.sectionId));
      return onOwnDueDates(event, li, ids, dueDates, classToo);
    })
    .filter(({ event: e }) => e.endsAt.slice(0, 10) >= from && e.startsAt.slice(0, 10) <= to)
    .concat(
      [
        ...(await conferenceMeetings(v, from, to, studentId)),
        ...(await groupMeetings(v, from, to, studentId)),
      ].map((event) => ({ event })),
    )
    .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt));
}

export const eventsFor = async (
  v: Viewing,
  from: string,
  to: string,
  studentId?: PersonId,
  includeOtherSections = false,
  otherSectionIds?: readonly SectionId[],
) =>
  (await datedFor(v, from, to, studentId, includeOtherSections, otherSectionIds)).map(
    ({ event, studentIds }) => (studentIds ? { ...event, studentIds } : event),
  );

/** Which of these ids are shared events (the kind staff add by hand) this person sees. */
export async function seenSchoolEvents(v: Viewing, ids: string[], as?: Reach) {
  if (!ids.length) return new Map<string, CalendarEvent>();
  const rows = await v.db.select().from(t.calendarEvent).where(inArray(t.calendarEvent.id, ids));
  const reach = as ?? (await reachOf(v));
  return new Map(
    rows
      .filter((row) => isSchoolEvent(toEvent(row)) && seesEvent(v.viewer, row, reach))
      .map((row) => [row.id, toEvent(row)]),
  );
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
async function classOf(v: Viewing, sectionId: SectionId) {
  const [section] = await sectionsWhere(v.db, [sectionId]);
  if (!section) throw new ORPCError("NOT_FOUND");
  if (!(await reachOf(v)).sectionIds.has(section.id)) throw new ORPCError("FORBIDDEN");
  return section;
}

async function feedLink(context: SignedIn, sectionId: SectionId | undefined, reset = false) {
  const { db } = context;
  const person = context.viewer;
  if (!(await feedsOnFor(db, person))) throw new ORPCError("FORBIDDEN");
  if (sectionId) await classOf(context, sectionId);
  const token = await feedTokenOf(db, person.id, sectionId ?? "", reset);
  return { schoolId: context.schoolId, url: `${context.origin}/calendar/feed/${token}.ics` };
}

const toFeed = (e: CalendarEvent | EventRow, title = e.title): FeedEvent => ({
  id: e.id,
  title,
  start: e.startsAt,
  end: e.endsAt,
  allDay: e.allDay,
  ...(e.place && { location: e.place }),
  ...(e.note && { description: e.note }),
});

/** Some phones show a cancelled event like any other, so its title says it too (issue 964). */
const CALLED_OFF = { en: "Called off: ", ar: "أُلغي: " };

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

/** The person's events as their phone gets them: a parent's class dates name the child. */
async function feedEvents(v: Viewing, dated: Awaited<ReturnType<typeof datedFor>>) {
  const { db, viewer: person } = v;
  const { students, sectionIds, forChildren } = await reachOf(v);
  const { teaches } = await factsOf(v);
  const sections = await sectionsWhere(db, [...sectionIds]);
  const own = await school(db);
  const calledOff = CALLED_OFF[person.language ?? own.defaultLanguage];
  return dated.flatMap(({ event: e, studentIds: only }) => {
    const a = e.audience;
    const section = a.scope === "section" ? sections.find((s) => s.id === a.sectionId) : undefined;
    // A class the parent teaches shows as the teacher sees it, unless the date is their child's own.
    if (e.calledOff) return [{ ...toFeed(e, `${calledOff}${e.title}`), cancelled: true }];
    if (!forChildren || !section || (!only?.length && teaches.has(section.id))) return [toFeed(e)];
    return students
      .filter((st) => section.studentIds.includes(st.id))
      .filter((st) => !only || only.includes(st.id))
      .map((st) => ({ ...toFeed(e, `${st.givenName}: ${e.title}`), id: `${e.id}-${st.id}` }));
  });
}

/** Everything the person sees, a year ahead. No grades. */
async function personalFeed(v: Viewing) {
  const { db, viewer: person, today } = v;
  const dated = await datedFor(v, addDays(today, -30), addDays(today, 365));
  return buildFeed(
    db,
    `${(await school(db)).shortName}: ${person.givenName} ${person.familyName}`,
    "my-school-calendar.ics",
    await feedEvents(v, dated),
  );
}

/**
 * The one event with this ID that the person sees, or NOT_FOUND. A teacher may see every class's,
 * as on Calendar. `date` is the day it is on for them, which only a stored event can do without.
 */
async function findEvent(v: Viewing, id: string, date?: string) {
  const [row] = await v.db.select().from(t.calendarEvent).where(eq(t.calendarEvent.id, id));
  const days = [
    date,
    row?.startsAt.slice(0, 10),
    id.startsWith(GROUP_EVENT) ? id.slice(-10) : undefined,
  ];
  const dated = await Promise.all(
    [...new Set(days)].map((day) =>
      day && /^\d{4}-\d{2}-\d{2}$/.test(day)
        ? datedFor(v, day, day, undefined, seesEveryClass(v.viewer))
        : Promise.resolve([]),
    ),
  );
  const found = dated.flat().find((d) => d.event.id === id);
  if (found) return { ...found, row };
  throw new ORPCError("NOT_FOUND");
}

/** What an editor saves, so a change made since it opened can be told. */
const versionOfEvent = (row: EventRow) => {
  const { title, kind, startsAt, endsAt, allDay, audience, place, note } = row;
  return contentsVersion({
    title,
    kind,
    startsAt,
    endsAt,
    allDay,
    audience,
    ...(place && { place }),
    ...(note && { note }),
  });
};

/** A save over a newer change is refused, unless it says the same, as a resent save does. */
function refuseStaleEvent(before: EventRow, after: EventRow, version: string | undefined) {
  const current = versionOfEvent(before);
  if (version !== undefined && version !== current && versionOfEvent(after) !== current)
    throw changedSince(current);
}

async function eventDetail(v: Viewing, id: string, date?: string): Promise<CalendarEventDetail> {
  const { event, studentIds, row } = await findEvent(v, id, date);
  const change = !!row && mayChange(v.viewer, row);
  const audience = event.audience;
  const [section] =
    audience.scope === "section" ? await sectionsWhere(v.db, [audience.sectionId]) : [];
  const gradeLevel = audience.scope === "grade" ? audience.gradeLevel : section?.gradeLevel;
  const work = event.kind === "exam" || event.kind === "due";
  return {
    event: studentIds ? { ...event, studentIds } : event,
    mayChange: change,
    ...(change && { version: versionOfEvent(row) }),
    ...(section && {
      section: {
        courseName: section.courseName,
        gradeLevel: section.gradeLevel,
        open: isStaffAdmin(v.viewer) || (await reachOf(v)).sectionIds.has(section.id),
      },
    }),
    ...(work &&
      gradeLevel !== undefined &&
      seesEveryClass(v.viewer) && {
        sameDay: await testsThatDay(v, event, gradeLevel),
      }),
  };
}

/** The grade's other tests on the day `event` starts, for a teacher choosing or checking a date. */
async function testsThatDay(v: Viewing, event: CalendarEvent, gradeLevel: number) {
  const day = event.startsAt.slice(0, 10);
  const exams = (await datedFor(v, day, day, undefined, true))
    .map((d) => d.event)
    .filter((e) => e.kind === "exam" && e.id !== event.id);
  const sections = await sectionsWhere(
    v.db,
    exams.flatMap((e) => (e.audience.scope === "section" ? [e.audience.sectionId] : [])),
  );
  return {
    gradeLevel,
    tests: exams.flatMap((e) => {
      const a = e.audience;
      const section =
        a.scope === "section" ? sections.find((s) => s.id === a.sectionId) : undefined;
      const grade = a.scope === "grade" ? a.gradeLevel : section?.gradeLevel;
      if (a.scope !== "school" && grade !== gradeLevel) return [];
      const { id, title, startsAt, allDay } = e;
      return [{ id, title, startsAt, allDay, ...(section && { courseName: section.courseName }) }];
    }),
  };
}

/**
 * School events an admin marked public. Never class or personal events, and never the note, which
 * is free text for the school: so never a student's name from these.
 */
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
    rows
      .filter((e) => e.audience.scope === "school" && !e.ownerId)
      .map((e) => toFeed({ ...e, note: null })),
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
  const found = (await peopleById(db, [row.personId])).get(row.personId);
  const [person] = found ? await withAccess(db, [found]) : [];
  if (!person || hasNoRole(person) || !(await feedsOnFor(db, person))) return undefined;
  // No session here: the feed's token stands in for the signed-in person.
  const viewing = { db, viewer: person, today: await schoolToday(db) };
  if (!row.sectionId) return personalFeed(viewing);
  // Leaving the class stops its feed.
  const section = await classOf(viewing, SectionId.parse(row.sectionId)).catch(() => undefined);
  return section && classFeed(db, section);
}

/** The public school feed, or undefined until an admin turns it on (#36). */
export async function publicFeedIfOn(db: SchoolDb) {
  return (await school(db)).feedSettings.publicFeed ? publicFeed(db) : undefined;
}

/** One class's events, over the same window as the personal feed. */
async function classFeed(db: SchoolDb, section: Awaited<ReturnType<typeof classOf>>) {
  const today = (await stamp(db)).slice(0, 10);
  const a = t.calendarEvent.audience;
  const rows = await db
    .select()
    .from(t.calendarEvent)
    .where(
      and(
        sql`${a}->>'scope' = 'section'`,
        sql`${a}->>'sectionId' = ${section.id}`,
        gte(t.calendarEvent.endsAt, addDays(today, -30)),
        lt(t.calendarEvent.startsAt, addDays(today, 366)),
      ),
    )
    .orderBy(asc(t.calendarEvent.startsAt));
  return buildFeed(
    db,
    section.courseName,
    `${section.id}.ics`,
    rows.map((e) => toFeed(e)),
  );
}

/** A shared event staff added by hand, read inside the change's transaction; NOT_FOUND for anything else. */
async function schoolEventOf(tx: SchoolDb, id: string) {
  const [row] = await tx
    .select()
    .from(t.calendarEvent)
    .where(eq(t.calendarEvent.id, id))
    .for("update");
  if (!row || !isSchoolEvent(toEvent(row))) throw new ORPCError("NOT_FOUND");
  return row;
}

const recordOf = ({ title, kind, startsAt, endsAt, allDay, audience, place, note }: EventRow) => ({
  ...(place && { place }),
  ...(note && { note }),
  title,
  kind: SchoolEventKind.parse(kind),
  startsAt,
  endsAt,
  allDay,
  audience,
});

/** Classes the teacher doesn't teach: what they may pick under "Other teachers' events". */
async function otherSectionsOf(v: Viewing) {
  can.seeOtherCalendarSections(v.viewer);
  const { sectionIds: own } = await reachOf(v);
  const sections = await v.db
    .select({
      id: t.section.id,
      courseName: t.section.courseName,
      gradeLevel: t.section.gradeLevel,
    })
    .from(t.section)
    .orderBy(asc(t.section.gradeLevel), asc(t.section.courseName));
  return sections
    .map((section) => ({ ...section, id: SectionId.parse(section.id) }))
    .filter((section) => !own.has(section.id));
}

const personalTimes = ({
  date,
  time,
  endDate = date,
  endTime,
}: {
  date: string;
  time?: string | undefined;
  endDate?: string | undefined;
  endTime?: string | undefined;
}) => ({
  startsAt: `${date}T${time ?? "00:00"}:00`,
  endsAt: time ? `${endDate}T${endTime ?? time}:00` : `${endDate}T23:59:00`,
  allDay: !time,
});

/**
 * A new event's ID, from the browser's ID and what it sends: the same again is the same event, and
 * anything else a new one, so creating never changes an event that is there (issue 820).
 */
async function createdId(prefix: string, newId: string | undefined, content: readonly unknown[]) {
  if (!newId) return `${prefix}-${crypto.randomUUID()}`;
  const bytes = new TextEncoder().encode(JSON.stringify([newId, ...content]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest.slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}-${hex}`;
}

/** A save sent again after its event was deleted must not bring it back, or pass for saved. */
async function refuseDeleted(tx: SchoolDb, id: string) {
  const gone = t.deletedCalendarEvent;
  const [kept] = await tx.select({ id: gone.id }).from(gone).where(eq(gone.id, id));
  if (kept) throw new ORPCError("BAD_REQUEST", { data: { reason: "deletedSince" } });
}

/** An end a change leaves out stays: as many days, and the same end time if it had one. */
function keepEnd(
  change: {
    date: string;
    time?: string | undefined;
    endDate?: string | undefined;
    endTime?: string | undefined;
  },
  before: EventRow,
) {
  const days = Date.parse(before.endsAt.slice(0, 10)) - Date.parse(before.startsAt.slice(0, 10));
  const endDate =
    change.endDate ?? new Date(Date.parse(change.date) + days).toISOString().slice(0, 10);
  const had = !before.allDay && before.endsAt !== before.startsAt;
  const endTime = change.endTime ?? (had ? before.endsAt.slice(11, 16) : undefined);
  // A start moved past the old end time ends where it starts.
  const passed =
    change.time && endTime && `${endDate}T${endTime}` < `${change.date}T${change.time}`;
  return { ...change, endDate, endTime: passed ? change.time : endTime };
}

export const calendar = {
  events: os.calendar.events.handler(async ({ context, input }) => {
    if (input.otherSectionIds?.length) {
      const allowed = new Set((await otherSectionsOf(context)).map((section) => section.id));
      if (input.otherSectionIds.some((sectionId) => !allowed.has(sectionId)))
        throw new ORPCError("FORBIDDEN");
    }
    return eventsFor(
      context,
      input.from,
      input.to,
      input.studentId,
      input.includeOtherSections,
      input.otherSectionIds,
    );
  }),
  otherSections: os.calendar.otherSections.handler(({ context }) => otherSectionsOf(context)),
  sections: os.calendar.sections.handler(async ({ context }) => {
    const { students, sectionIds } = await reachOf(context);
    const sections = await sectionsWhere(context.db, [...sectionIds]);
    return sections.map((s) => ({
      id: s.id,
      courseName: s.courseName,
      gradeLevel: s.gradeLevel,
      studentIds: students.filter((st) => s.studentIds.includes(st.id)).map((st) => st.id),
    }));
  }),
  event: os.calendar.event.handler(({ context, input }) =>
    eventDetail(context, input.id, input.date),
  ),
  audience: os.calendar.audience.handler(async ({ context, input }) => {
    const { db, viewer, today } = context;
    can.manageCalendar(viewer);
    const sectionId = input.scope === "section" ? input.sectionId : undefined;
    if (sectionId && !(await sectionsWhere(db, [sectionId]))[0]) throw new ORPCError("NOT_FOUND");
    // A count of a class list the person may not open isn't theirs to see.
    const maySee =
      holds(viewer, "viewStudents", sectionId) ||
      (!!sectionId && (await factsOf(context)).teaches.has(sectionId));
    return {
      // The rule announcements use: who is at the school today and in that grade or class.
      ...(maySee && { students: (await recipients(db, input, today)).students.length }),
      public: input.scope === "school" && (await school(db)).feedSettings.publicFeed,
    };
  }),
  updatePersonal: os.calendar.updatePersonal.handler(async ({ context, input }) => {
    return context.db.transaction(async (tx) => {
      const [before] = await tx
        .select()
        .from(t.calendarEvent)
        .where(eq(t.calendarEvent.id, input.id))
        .for("update");
      if (!before?.ownerId || !mayChange(context.viewer, before)) throw new ORPCError("NOT_FOUND");
      const values = { title: input.title, ...personalTimes(keepEnd(input, before)) };
      refuseStaleEvent(before, { ...before, ...values }, input.version);
      const [row] = await tx
        .update(t.calendarEvent)
        .set(values)
        .where(eq(t.calendarEvent.id, before.id))
        .returning();
      return toEvent(mustExist(row));
    });
  }),
  createPersonal: os.calendar.createPersonal.handler(async ({ context, input }) => {
    const values = { title: input.title, ...personalTimes(input) };
    const owner = context.viewer.id;
    const id = await createdId("event-personal", input.newId, [
      owner,
      values.title,
      values.startsAt,
      values.endsAt,
      values.allDay,
    ]);
    return context.db.transaction(async (tx) => {
      const [added] = await tx
        .insert(t.calendarEvent)
        .values({
          id,
          schoolId: context.schoolId,
          ...values,
          audience: { scope: "school" },
          kind: "personal",
          ownerId: owner,
        })
        .onConflictDoNothing()
        .returning();
      if (added) {
        await refuseDeleted(tx, id);
        return toEvent(added);
      }
      // Sent before: what is stored stays, also if it was changed since.
      const [row] = await tx.select().from(t.calendarEvent).where(eq(t.calendarEvent.id, id));
      return toEvent(mustExist(row));
    });
  }),
  saveSchoolEvent: os.calendar.saveSchoolEvent.handler(async ({ context, input }) => {
    can.manageCalendar(context.viewer);
    const { id, newId, version, audience, place, note, ...rest } = input;
    // No school is always whole days, so it always counts for attendance.
    const allDay = input.allDay || input.kind === "holiday";
    if (audience.scope === "section" && !(await sectionsWhere(context.db, [audience.sectionId]))[0])
      throw new ORPCError("NOT_FOUND");
    const values = {
      ...rest,
      allDay,
      audience,
      ...(place !== undefined && { place: place || null }),
      ...(note !== undefined && { note: note || null }),
      // All day keeps only the dates, as seeded and personal events do.
      ...(allDay && {
        startsAt: `${rest.startsAt.slice(0, 10)}T00:00:00`,
        endsAt: `${rest.endsAt.slice(0, 10)}T23:59:00`,
      }),
      // School-wide events go on the public feed, which shows only when the principal turns it on (#36).
      public: audience.scope === "school",
    };
    const newEventId = await createdId("event", newId, [
      values.title,
      values.kind,
      values.startsAt,
      values.endsAt,
      values.allDay,
      audience.scope,
      audience.scope === "grade" ? audience.gradeLevel : null,
      audience.scope === "section" ? audience.sectionId : null,
      values.place ?? null,
      values.note ?? null,
    ]);
    return audit.change(context.db, async (tx) => {
      // Nothing comes back when this save was sent before, also when the first is still running.
      const [added] = id
        ? []
        : await tx
            .insert(t.calendarEvent)
            .values({ ...values, id: newEventId, schoolId: context.schoolId })
            .onConflictDoNothing()
            .returning();
      if (added) await refuseDeleted(tx, newEventId);
      // What is stored stays, also if it was changed since it was first sent.
      else if (!id) return { result: toEvent(await schoolEventOf(tx, newEventId)), audit: null };
      const before = id ? await schoolEventOf(tx, id) : null;
      if (before) refuseStaleEvent(before, { ...before, ...values }, version);
      const [row] = before
        ? await tx
            .update(t.calendarEvent)
            .set(values)
            .where(eq(t.calendarEvent.id, before.id))
            .returning()
        : [added];
      const saved = mustExist(row);
      // A sent memo item follows its event: the change waits from now (issue 859).
      await noteEventChange(tx, saved.id);
      return {
        result: toEvent(saved),
        audit: {
          schoolId: context.schoolId,
          actorId: context.viewer.id,
          subjectId: saved.id,
          action: "calendarEvent.saved",
          before: before && recordOf(before),
          after: recordOf(saved),
        },
      };
    });
  }),
  deleteEvent: os.calendar.deleteEvent.handler(async ({ context, input }) => {
    const { db, schoolId, viewer } = context;
    const gone = t.deletedCalendarEvent;
    return audit.change(db, async (tx) => {
      const [before] = await tx
        .select()
        .from(t.calendarEvent)
        .where(eq(t.calendarEvent.id, input.id))
        .for("update");
      if (!before) {
        // Sent again after a lost answer: it is gone already.
        const [kept] = await tx.select().from(gone).where(eq(gone.id, input.id));
        if (!kept || !mayChange(viewer, kept.event)) throw new ORPCError("NOT_FOUND");
        return { result: { id: kept.id }, audit: null };
      }
      if (!mayChange(viewer, before)) {
        // Someone who can't see it gets the same answer as for one that doesn't exist.
        await findEvent({ ...context, db: tx }, before.id);
        throw new ORPCError("FORBIDDEN");
      }
      // Hidden now, purged later (purgeDeletedEvents).
      const kept = { schoolId, event: before, deletedAt: now().toISOString() };
      await tx
        .insert(gone)
        .values({ id: before.id, ...kept })
        .onConflictDoUpdate({ target: gone.id, set: kept });
      await tx.delete(t.calendarEvent).where(eq(t.calendarEvent.id, before.id));
      await noteEventChange(tx, before.id);
      return {
        result: { id: before.id },
        audit: before.ownerId
          ? null
          : {
              schoolId,
              actorId: viewer.id,
              subjectId: before.id,
              action: "calendarEvent.deleted",
              before: recordOf(before),
            },
      };
    });
  }),
  restoreEvent: os.calendar.restoreEvent.handler(async ({ context, input }) => {
    const { db, schoolId, viewer } = context;
    const gone = t.deletedCalendarEvent;
    return audit.change(db, async (tx) => {
      const [kept] = await tx.select().from(gone).where(eq(gone.id, input.id)).for("update");
      const [back] = await tx
        .select()
        .from(t.calendarEvent)
        .where(eq(t.calendarEvent.id, input.id));
      const row = back ?? kept?.event;
      if (!row || !mayChange(viewer, row)) throw new ORPCError("NOT_FOUND");
      // Back already (a second press, or a lost answer): whatever it says now stays.
      if (back) return { result: { id: back.id }, audit: null };
      await tx.insert(t.calendarEvent).values(row);
      await tx.delete(gone).where(eq(gone.id, row.id));
      await noteEventChange(tx, row.id);
      return {
        result: { id: row.id },
        audit: row.ownerId
          ? null
          : {
              schoolId,
              actorId: viewer.id,
              subjectId: row.id,
              action: "calendarEvent.restored",
              after: recordOf(row),
            },
      };
    });
  }),
  feed: os.calendar.feed.handler(async ({ context, input }) => {
    const { db } = context;
    if (input.scope === "public") return publicFeed(db);
    if (input.scope === "me") return personalFeed(context);
    if (input.scope === "event") {
      if (!input.eventId) throw new ORPCError("NOT_FOUND");
      const found = await findEvent(context, input.eventId, input.date);
      return buildFeed(
        context.db,
        found.event.title,
        "event.ics",
        await feedEvents(context, [found]),
      );
    }
    if (!input.sectionId) throw new ORPCError("NOT_FOUND");
    return classFeed(db, await classOf(context, input.sectionId));
  }),
  feedLink: os.calendar.feedLink.handler(({ context, input }) =>
    feedLink(context, input?.sectionId),
  ),
  resetFeed: os.calendar.resetFeed.handler(({ context, input }) =>
    feedLink(context, input?.sectionId, true),
  ),
  feedSettings: os.calendar.feedSettings.handler(async ({ context }) => {
    can.setFeeds(context.viewer);
    return (await school(context.db)).feedSettings;
  }),
  setFeedSettings: os.calendar.setFeedSettings.handler(async ({ context, input }) => {
    const actor = context.viewer;
    can.setFeeds(actor);
    const { schoolId } = context;
    await audit.change(context.db, async (tx) => {
      const [before] = await tx
        .select({ feedSettings: t.school.feedSettings })
        .from(t.school)
        .where(eq(t.school.id, schoolId))
        .for("update");
      await tx.update(t.school).set({ feedSettings: input }).where(eq(t.school.id, schoolId));
      return {
        result: null,
        audit: {
          schoolId,
          actorId: actor.id,
          subjectId: schoolId,
          action: "feeds.changed",
          before: mustExist(before).feedSettings,
          after: input,
        },
      };
    });
    return input;
  }),
};

/** Search real events only. Assignments, projects and groups have their own, more specific links. */
export async function searchEvents(c: SignedIn, q: SearchTerms) {
  const e = t.calendarEvent;
  const rows = await c.db
    .select()
    .from(e)
    .where(recordMatch(q, "event", e.id, e.title, e.place, e.note))
    .orderBy(asc(e.startsAt), asc(e.id));
  if (!rows.length) return [];
  const reach = await reachOf(c);
  return rows
    .filter((row) => (row.ownerId || isSchoolEvent(row)) && seesEvent(c.viewer, row, reach))
    .map((row) => {
      const more = [row.place, row.note].filter(Boolean).join(" · ");
      return rankedText(
        q,
        {
          kind: "event",
          id: row.id,
          title: row.title,
          detail: row.startsAt.slice(0, 10),
          href:
            "/calendar?event=" + encodeURIComponent(row.id) + "&date=" + row.startsAt.slice(0, 10),
        },
        // Shows the matched words only when the title doesn't have them.
        row.title.toLowerCase().includes(q.text.toLowerCase()) ? undefined : more,
      );
    });
}
