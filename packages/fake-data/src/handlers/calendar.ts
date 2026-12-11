import { ORPCError } from "@orpc/server";
import {
  audienceIncludes,
  type CalendarEvent,
  dueAtFor,
  type FeedEvent,
  type FeedSettings,
  hasRole,
  isPrincipal,
  isScheduled,
  PersonId,
  type SectionId,
  toICalendar,
} from "@school-os/contract";
import { workEventId } from "../data/calendar.ts";
import { addDays } from "../generate.ts";
import { bookedAsEvent, visibleConferenceSlots } from "./conferences.ts";
import { type FakeContext, type Helpers } from "./helpers.ts";

// shortcut: a fixed host for feed UIDs; the real server uses the school's own domain.
const FEED_HOST = "school-os.example";

export function calendarHandlers(h: Helpers) {
  const { db, os, viewer, isStaff, reach, dueDates } = h;
  /** Calendar events this viewer sees on school dates from..to, both inclusive. */
  const eventsFor = (
    context: FakeContext,
    from: string,
    to: string,
    studentId?: PersonId,
    otherSectionGrades: readonly number[] = [],
  ) => {
    const person = viewer(context);
    if (otherSectionGrades.length > 0 && !hasRole(person, "teacher"))
      throw new ORPCError("FORBIDDEN");
    const { students, sectionIds, everything } = reach(context, studentId);
    const otherSectionIds = new Set(
      db.sections
        .filter((s) => otherSectionGrades.includes(s.gradeLevel) && !sectionIds.has(s.id))
        .map((s) => s.id),
    );
    // One student's work moves to their own due dates (issue 197).
    // shortcut: a parent looking at all their children at once sees the class's dates.
    const own = students.length === 1 ? students[0]?.id : undefined;
    const work = new Map(
      dueDates().flatMap((d) => {
        const li = d.studentId === own && db.lineItems.find((x) => x.id === d.lineItemId);
        return li ? [[workEventId(li), li] as const] : [];
      }),
    );
    const moved = (e: CalendarEvent): CalendarEvent => {
      const li = work.get(e.id);
      if (!li || !own) return e;
      const day = dueAtFor(li, own, dueDates()).slice(0, 10);
      return { ...e, startsAt: day + e.startsAt.slice(10), endsAt: day + e.endsAt.slice(10) };
    };
    // Work scheduled for a later day stays off students' and parents' calendars (issue 198).
    const scheduled = new Set(
      db.lineItems.filter((li) => isScheduled(li, db.today)).map(workEventId),
    );
    const seesScheduled = isStaff(person) && !studentId;
    return db.events
      .filter((e) => seesScheduled || !scheduled.has(e.id))
      .map(moved)
      .filter((e) => e.endsAt.slice(0, 10) >= from && e.startsAt.slice(0, 10) <= to)
      .filter((e) => {
        if (e.ownerId !== undefined) return e.ownerId === person.id && !studentId;
        if (e.kind === "project") return isStaff(person) && !studentId;
        return (
          (otherSectionGrades.length > 0 &&
            hasRole(person, "teacher") &&
            !studentId &&
            e.audience.scope === "section" &&
            otherSectionIds.has(e.audience.sectionId)) ||
          // The office sees school and grade events, not every class test.
          (everything && e.audience.scope !== "section") ||
          audienceIncludes(e.audience, { students, sectionIds })
        );
      })
      .concat(
        // Booked conferences show for the teacher and the child's family only (issue 205).
        visibleConferenceSlots(h, context, from)
          .flatMap((s) => bookedAsEvent(s, studentId))
          .filter((e) => e.startsAt.slice(0, 10) <= to),
      )
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  };
  // shortcut: a made-up host and no feed served at the link yet (#36).
  const feedTokens = new Map<string, string>();
  let feedSettings: FeedSettings = { enabled: true, offForRoles: [], publicFeed: false };
  // One token per person and feed: their own (no class) or one class they are in.
  const feedLink = (context: FakeContext, sectionId?: SectionId, reset = false) => {
    const person = viewer(context);
    if (!feedSettings.enabled || person.roles.some((r) => feedSettings.offForRoles.includes(r)))
      throw new ORPCError("FORBIDDEN");
    if (sectionId) {
      if (!db.sections.some((s) => s.id === sectionId)) throw new ORPCError("NOT_FOUND");
      if (!reach(context).sectionIds.has(sectionId)) throw new ORPCError("FORBIDDEN");
    }
    const key = `${person.id}:${sectionId ?? ""}`;
    if (reset || !feedTokens.has(key)) feedTokens.set(key, crypto.randomUUID().replaceAll("-", ""));
    return {
      schoolId: db.school.id,
      url: `https://calendar.school-os.example/feed/${feedTokens.get(key)}.ics`,
    };
  };
  const principalOnly = (context: FakeContext) => {
    if (!isPrincipal(viewer(context))) throw new ORPCError("FORBIDDEN");
  };
  return {
    events: os.calendar.events.handler(({ context, input }) =>
      eventsFor(context, input.from, input.to, input.studentId, input.otherSectionGrades),
    ),
    otherGrades: os.calendar.otherGrades.handler(({ context }) => {
      const person = viewer(context);
      if (!hasRole(person, "teacher")) throw new ORPCError("FORBIDDEN");
      const { sectionIds } = reach(context);
      return [
        ...new Set(db.sections.filter((s) => !sectionIds.has(s.id)).map((s) => s.gradeLevel)),
      ].toSorted((a, b) => a - b);
    }),
    sections: os.calendar.sections.handler(({ context }) => {
      const { students, sectionIds } = reach(context);
      const sections = db.sections.filter((s) => sectionIds.has(s.id));
      return sections.map((s) => ({
        id: s.id,
        courseName: s.courseName,
        gradeLevel: s.gradeLevel,
        studentIds: students.filter((st) => s.studentIds.includes(st.id)).map((st) => st.id),
      }));
    }),
    createPersonal: os.calendar.createPersonal.handler(({ context, input }) => {
      const startsAt = `${input.date}T${input.time ?? "00:00"}:00`;
      const event: CalendarEvent = {
        id: `event-personal-${crypto.randomUUID()}`,
        schoolId: db.school.id,
        title: input.title,
        startsAt,
        endsAt: input.time ? startsAt : `${input.date}T23:59:00`,
        allDay: !input.time,
        audience: { scope: "school" },
        kind: "personal",
        ownerId: viewer(context).id,
      };
      db.events.push(event);
      return event;
    }),
    feed: os.calendar.feed.handler(({ context, input }) => {
      const person = viewer(context);
      const from = addDays(db.today, -30);
      const to = addDays(db.today, 365);
      const toFeed = (e: CalendarEvent, title = e.title): FeedEvent => ({
        id: e.id,
        title,
        start: e.startsAt,
        end: e.endsAt,
        allDay: e.allDay,
      });
      const build = (name: string, filename: string, events: FeedEvent[]) => ({
        name,
        filename,
        ics: toICalendar({
          name,
          host: FEED_HOST,
          timeZone: db.school.timeZone,
          stamp: `${db.today}T${new Date().toTimeString().slice(0, 8)}`,
          events,
        }),
      });
      const inRange = (e: CalendarEvent) =>
        e.endsAt.slice(0, 10) >= from && e.startsAt.slice(0, 10) <= to;

      if (input.scope === "public") {
        // shortcut: school-wide events count as public until admins can mark events public (#36).
        const events = db.events.filter(
          (e) => !e.ownerId && e.kind !== "project" && e.audience.scope === "school" && inRange(e),
        );
        return build(
          db.school.name,
          "school-events.ics",
          events.map((e) => toFeed(e)),
        );
      }

      const { students, sectionIds } = reach(context);
      const sections = db.sections.filter((s) => sectionIds.has(s.id));
      if (input.scope === "section") {
        const section = db.sections.find((s) => s.id === input.sectionId);
        if (!section) throw new ORPCError("NOT_FOUND");
        if (!sections.includes(section)) throw new ORPCError("FORBIDDEN");
        const events = db.events.filter(
          (e) =>
            e.audience.scope === "section" && e.audience.sectionId === section.id && inRange(e),
        );
        return build(
          section.courseName,
          `${section.id}.ics`,
          events.map((e) => toFeed(e)),
        );
      }

      // A parent's feed names the child on each class date; no grades, no notes.
      const events = eventsFor(context, from, to).flatMap((e) => {
        const a = e.audience;
        const section =
          a.scope === "section" ? sections.find((s) => s.id === a.sectionId) : undefined;
        if (!hasRole(person, "parent") || !section) return [toFeed(e)];
        return students
          .filter((st) => section.studentIds.includes(st.id))
          .map((st) => ({ ...toFeed(e, `${st.givenName}: ${e.title}`), id: `${e.id}-${st.id}` }));
      });
      return build(
        `${db.school.shortName}: ${person.givenName} ${person.familyName}`,
        "my-school-calendar.ics",
        events,
      );
    }),
    feedLink: os.calendar.feedLink.handler(({ context, input }) =>
      feedLink(context, input?.sectionId),
    ),
    resetFeed: os.calendar.resetFeed.handler(({ context, input }) =>
      feedLink(context, input?.sectionId, true),
    ),
    feedSettings: os.calendar.feedSettings.handler(({ context }) => {
      principalOnly(context);
      return feedSettings;
    }),
    setFeedSettings: os.calendar.setFeedSettings.handler(({ context, input }) => {
      principalOnly(context);
      feedSettings = input;
      return feedSettings;
    }),
  };
}
