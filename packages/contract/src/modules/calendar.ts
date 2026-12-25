import * as z from "zod";
import { api, id } from "../procedure.ts";
import { SchoolScoped } from "../record.ts";
import { Audience, PersonId, Role, Section, SectionId, WorkKind } from "../schemas.ts";

/** School-wide feed switches (#36): private feeds on or off, off for some roles, and the public feed. */
export const FeedSettings = z.object({
  enabled: z.boolean(),
  offForRoles: z.array(Role),
  publicFeed: z.boolean(),
});
export type FeedSettings = z.infer<typeof FeedSettings>;

export const CalendarEvent = SchoolScoped.extend({
  title: z.string(),
  /** School-local wall time, "2026-12-11T13:00:00". */
  startsAt: z.string(),
  endsAt: z.string(),
  allDay: z.boolean(),
  audience: Audience,
  kind: z.enum(["event", "holiday", "exam", "due", "trip", "meeting", "project", "personal"]),
  /** Exam and due events only: the kind of work, for its icon. */
  workKind: WorkKind.optional(),
  /** Personal events only: the one person who sees it. */
  ownerId: PersonId.optional(),
  /**
   * Work on some of a parent's children's own due date: only these children (issue 309). Empty: the
   * class's date a teacher-parent keeps, for none of their children. Absent: for everyone it reaches.
   */
  studentIds: z.array(PersonId).optional(),
});
export type CalendarEvent = z.infer<typeof CalendarEvent>;

const MAX_RANGE_DAYS = 100;
/** School dates, YYYY-MM-DD, both inclusive. */
const CalendarRange = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    studentId: PersonId.optional(),
    otherSectionGrades: z.array(z.number().int().min(0).max(12)).max(13).optional(),
  })
  .refine((r) => r.from <= r.to, "from must not be after to")
  .refine(
    (r) => Date.parse(r.to) - Date.parse(r.from) <= MAX_RANGE_DAYS * 86_400_000,
    `A range covers at most ${MAX_RANGE_DAYS} days`,
  );

/** A personal event: no time means all day. */
export const NewPersonalEvent = z.object({
  title: z.string().trim().min(1).max(200),
  date: z.iso.date(),
  time: z.iso.time({ precision: -1 }).optional(),
});

/** A private iCal feed link (#36). A secret: anyone with the link can read the feed. */
export const CalendarFeedLink = z.object({ schoolId: id, url: z.url() });
/** Which feed link: the person's own (no class) or one class they are in (#36). */
const FeedOf = z.object({ sectionId: SectionId.optional() }).optional();

export type NewPersonalEvent = z.infer<typeof NewPersonalEvent>;
export type CalendarFeedLink = z.infer<typeof CalendarFeedLink>;

export const calendarProcedures = {
  events: api
    .route({
      method: "GET",
      path: "/me/calendar/events",
      summary:
        "Events the signed-in person sees on school dates from to to (both inclusive), soonest first. A parent may narrow to one child; teachers may opt into events from selected grades.",
    })
    .errors({ FORBIDDEN: {} })
    .input(CalendarRange)
    .output(z.array(CalendarEvent)),
  otherGradeLevels: api
    .route({
      method: "GET",
      path: "/me/calendar/other-grade-levels",
      summary: "Grade levels with calendar events from sections outside the teacher's own classes",
    })
    .errors({ FORBIDDEN: {} })
    .output(z.array(z.number().int().min(0).max(12))),
  sections: api
    .route({
      method: "GET",
      path: "/me/calendar/sections",
      summary:
        "Classes whose events the signed-in person sees: taught, taken, or a child's. For a parent, studentIds names which of their children take it.",
    })
    .output(
      z.array(
        Section.pick({ id: true, courseName: true, gradeLevel: true }).extend({
          studentIds: z.array(PersonId),
        }),
      ),
    ),
  createPersonal: api
    .route({
      method: "POST",
      path: "/me/calendar/events",
      summary: "Add a personal event only the signed-in person sees",
    })
    .input(NewPersonalEvent)
    .output(CalendarEvent),
  /**
   * An iCal (RFC 5545) feed: "me" is everything the viewer sees plus due dates,
   * "section" is one class, "public" is school-wide events with no student names.
   */
  feed: api
    .route({ method: "GET", path: "/me/calendar/feed.ics", summary: "A calendar file to import" })
    .errors({ NOT_FOUND: {}, FORBIDDEN: {} })
    .input(
      z.object({
        scope: z.enum(["me", "section", "public"]),
        sectionId: SectionId.optional(),
      }),
    )
    .output(z.object({ name: z.string(), filename: z.string(), ics: z.string() })),
  feedLink: api
    .route({
      method: "GET",
      path: "/me/calendar/feed",
      summary:
        "The person's private feed link, or one class's; FORBIDDEN when feeds are off for them",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(FeedOf)
    .output(CalendarFeedLink),
  resetFeed: api
    .route({
      method: "POST",
      path: "/me/calendar/feed/reset",
      summary: "Replace the feed link; the old link stops working",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(FeedOf)
    .output(CalendarFeedLink),
  feedSettings: api
    .route({
      method: "GET",
      path: "/admin/calendar-feeds",
      summary: "Feed switches. Principal only",
    })
    .errors({ FORBIDDEN: {} })
    .output(FeedSettings),
  setFeedSettings: api
    .route({
      method: "PUT",
      path: "/admin/calendar-feeds",
      summary:
        "Turn feeds off school-wide or by role, and the public feed on or off. Principal only",
    })
    .errors({ FORBIDDEN: {} })
    .input(FeedSettings)
    .output(FeedSettings),
};
