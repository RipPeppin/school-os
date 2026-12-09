import { oc } from "@orpc/contract";
import type { ContractRouterClient } from "@orpc/contract";
import * as z from "zod";

// Every record carries schoolId, so exports, audits and multi-school accounts never lose track of the school.
const id = z.string().min(1);

export const School = z.object({
  schoolId: id,
  name: z.string().min(1),
});

export const Person = z.object({
  id,
  schoolId: id,
  givenName: z.string().min(1),
  familyName: z.string().min(1),
  kind: z.enum(["student", "staff", "guardian"]),
});

// A small fixed palette, so every tint has a token that passes contrast in both themes (ADR 0006).
export const ClassColor = z.enum(["blue", "teal", "green", "amber", "rose", "violet"]);

export const Class = z.object({
  id,
  schoolId: id,
  name: z.string().min(1),
  subject: z.string().min(1),
  room: z.string().min(1),
  period: z.string().min(1),
  color: ClassColor,
});

export const Enrolment = z.object({
  id,
  schoolId: id,
  classId: id,
  personId: id,
  role: z.enum(["student", "teacher"]),
});

export const RosterEntry = z.object({
  enrolment: Enrolment,
  person: Person,
});

/** Work waiting on the signed-in person, such as submissions to grade. */
export const TodoItem = z.object({
  id,
  schoolId: id,
  classId: id,
  title: z.string().min(1),
  detail: z.string().min(1),
  dueAt: z.iso.datetime(),
});

/** A dated item in the next few days, such as a test or a trip. */
export const UpcomingEvent = z.object({
  id,
  schoolId: id,
  classId: id,
  title: z.string().min(1),
  startsAt: z.iso.datetime(),
});

/**
 * One dated item on the calendar. Other modules add events (ADR 0005): assignments add due dates,
 * classes add class events, the school adds holidays, and each person can add their own.
 */
export const CalendarEvent = z.object({
  id,
  schoolId: id,
  kind: z.enum(["assignment", "class", "school", "personal"]),
  /** Set for assignment and class events only. */
  classId: id.optional(),
  title: z.string().min(1).max(200),
  startsAt: z.iso.datetime(),
  allDay: z.boolean(),
});

const MAX_RANGE_DAYS = 100;
const CalendarRange = z
  .object({ from: z.iso.datetime(), to: z.iso.datetime() })
  .refine((r) => r.from < r.to, "from must be before to")
  .refine(
    (r) => Date.parse(r.to) - Date.parse(r.from) <= MAX_RANGE_DAYS * 86_400_000,
    `A range covers at most ${MAX_RANGE_DAYS} days`,
  );

export const NewPersonalEvent = z.object({
  title: z.string().trim().min(1).max(200),
  startsAt: z.iso.datetime(),
  allDay: z.boolean(),
});

/** A private iCal feed link (#36). A secret: anyone with the link can read the feed. */
export const CalendarFeed = z.object({ schoolId: id, url: z.url() });

export type School = z.infer<typeof School>;
export type CalendarEvent = z.infer<typeof CalendarEvent>;
export type NewPersonalEvent = z.infer<typeof NewPersonalEvent>;
export type CalendarFeed = z.infer<typeof CalendarFeed>;
export type Person = z.infer<typeof Person>;
export type Class = z.infer<typeof Class>;
export type Enrolment = z.infer<typeof Enrolment>;
export type RosterEntry = z.infer<typeof RosterEntry>;
export type ClassColor = z.infer<typeof ClassColor>;
export type TodoItem = z.infer<typeof TodoItem>;
export type UpcomingEvent = z.infer<typeof UpcomingEvent>;

export const contract = {
  school: {
    current: oc
      .route({ method: "GET", path: "/school", summary: "The school this server runs" })
      .output(School),
  },
  people: {
    me: oc.route({ method: "GET", path: "/me", summary: "The signed-in person" }).output(Person),
  },
  classes: {
    mine: oc
      .route({
        method: "GET",
        path: "/me/classes",
        summary: "Classes the signed-in person teaches",
      })
      .output(z.array(Class)),
    roster: oc
      .route({ method: "GET", path: "/classes/{classId}/roster", summary: "Students in a class" })
      .errors({ NOT_FOUND: {} })
      .input(z.object({ classId: id }))
      .output(z.object({ class: Class, students: z.array(RosterEntry) })),
  },
  agenda: {
    mine: oc
      .route({
        method: "GET",
        path: "/me/agenda",
        summary: "The signed-in person's to-do list and what is coming up, soonest first",
      })
      .output(z.object({ todo: z.array(TodoItem), upcoming: z.array(UpcomingEvent) })),
  },
  calendar: {
    events: oc
      .route({
        method: "GET",
        path: "/me/calendar/events",
        summary: "Events the signed-in person sees between from (inclusive) and to, soonest first",
      })
      .input(CalendarRange)
      .output(z.array(CalendarEvent)),
    createPersonal: oc
      .route({
        method: "POST",
        path: "/me/calendar/events",
        summary: "Add a personal event only the signed-in person sees",
      })
      .input(NewPersonalEvent)
      .output(CalendarEvent),
    feed: oc
      .route({
        method: "GET",
        path: "/me/calendar/feed",
        summary: "The person's private feed link",
      })
      .output(CalendarFeed),
    resetFeed: oc
      .route({
        method: "POST",
        path: "/me/calendar/feed/reset",
        summary: "Replace the feed link; the old link stops working",
      })
      .output(CalendarFeed),
  },
};

export type Contract = typeof contract;
export type ApiClient = ContractRouterClient<Contract>;
export type { ModuleManifest } from "./module.ts";
