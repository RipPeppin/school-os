import * as z from "zod";
import { api } from "../procedure.ts";
import { Section, SectionId } from "../schemas.ts";
import { AnnouncementCard } from "./announcements.ts";
import { TodoItem } from "./assignments.ts";
import { CalendarEvent } from "./calendar.ts";
import { LineItem, Result, ScoreAsCounted } from "./gradebook.ts";

// One request per home screen, carrying only what the screen shows (issue 445).

/** How many of each list a home screen shows; the server sends no more. */
export const HOME_LIMITS = { grades: 5, announcements: 3 } as const;

export const StudentHomeData = z.object({
  /** Missing work, and what is due from today to a week from now; none of it turned in. */
  todo: z.array(
    TodoItem.extend({
      canTurnIn: z.boolean().describe("The student can still hand it in in the app."),
    }),
  ),
  /** The newest graded work across every class. */
  recentGrades: z.array(
    z.object({
      lineItem: LineItem,
      result: Result,
      counted: ScoreAsCounted,
      course: z.string(),
      sectionId: SectionId,
    }),
  ),
  announcements: z.array(AnnouncementCard),
  /** Today and the next week, without schoolwork: that is in `todo`. */
  events: z.array(CalendarEvent),
});
export type StudentHomeData = z.infer<typeof StudentHomeData>;

const PersonName = z.object({ givenName: z.string(), familyName: z.string() });

/** Something on the teacher's day: a class they take, or a group they run. Times are minutes. */
export const HomeMeeting = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("class"),
    section: Section,
    /** "none": no register is expected (no students, or a school holiday). */
    register: z.enum(["taken", "missing", "none"]),
  }),
  z.object({
    kind: z.literal("group"),
    id: z.string(),
    title: z.string(),
    startsAt: z.number().int(),
    endsAt: z.number().int(),
  }),
]);
export type HomeMeeting = z.infer<typeof HomeMeeting>;

/** A message that needs the teacher, on their Home. */
export const HomeMessage = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("family"),
    threadId: z.string(),
    from: PersonName,
    role: z.enum(["parent", "student", "staff"]),
    /** The student the conversation is about, when there is one. */
    about: PersonName.optional(),
    excerpt: z.string(),
  }),
  z.object({
    kind: z.literal("staffHub"),
    topicId: z.string(),
    messageId: z.string(),
    from: PersonName.optional().describe("Absent once the writer has left the staff list."),
    excerpt: z.string(),
  }),
]);
export type HomeMessage = z.infer<typeof HomeMessage>;

export const TeacherHomeData = z.object({
  /** The school's wall-clock time when this was read, such as "2026-12-09T10:00:00". */
  now: z.string(),
  /** Today's classes and the groups the teacher runs, earliest first. */
  meetings: z.array(HomeMeeting),
  /** Everything waiting to be graded, and the piece due longest ago. */
  grading: z.object({
    waiting: z.number().int(),
    oldest: z.object({ lineItem: LineItem, section: Section }).optional(),
  }),
  /** Unread family conversations, then what Staff Hub's "Needs you" holds. */
  messages: z.array(HomeMessage),
});
export type TeacherHomeData = z.infer<typeof TeacherHomeData>;

/**
 * The home screens a person can customize (issue 435). The fixed K–5 student home is not one of them:
 * which students get it is the home module's choice, not a widget's.
 */
export const HomeKind = z.enum(["parent", "student", "teacher", "office"]);
export type HomeKind = z.infer<typeof HomeKind>;

/** How much one saved layout may hold: far more than any home has, and small enough to store. */
export const HOME_LAYOUT_LIMITS = { ids: 100, idLength: 100 } as const;

/** Widget ids, such as "attendance.summary". The server doesn't know them: `homeLayout` skips stale ones. */
const WidgetIds = z
  .array(
    z
      .string()
      .max(HOME_LAYOUT_LIMITS.idLength)
      .regex(/^[\w.:-]+$/),
  )
  .max(HOME_LAYOUT_LIMITS.ids);

/** One person's changes to the default layout of one home (issue 438). */
export const SavedHomeLayout = z.object({
  order: WidgetIds.describe("Widget ids in the order the person chose."),
  hidden: WidgetIds.describe("Hidden widgets that are shown by default. Ignored for pinned ones."),
  added: WidgetIds.describe("Widgets the person added that are not shown by default."),
});
export type SavedHomeLayout = z.infer<typeof SavedHomeLayout>;

const ByHome = z.object({ home: HomeKind });

export const homeProcedures = {
  student: api
    .route({
      method: "GET",
      path: "/me/home/student",
      summary: "What the signed-in student's home screen shows",
    })
    .errors({ FORBIDDEN: {} })
    .output(StudentHomeData),
  teacher: api
    .route({
      method: "GET",
      path: "/me/home/teacher",
      summary: "What the signed-in teacher's home screen shows",
    })
    .output(TeacherHomeData),
  layout: api
    .route({
      method: "GET",
      path: "/me/home/layout/{home}",
      summary: "The signed-in person's own changes to one of their home screens; null when none",
    })
    .input(ByHome)
    .output(SavedHomeLayout.nullable()),
  setLayout: api
    .route({
      method: "PUT",
      path: "/me/home/layout/{home}",
      summary: "Save the signed-in person's own changes to one of their home screens",
    })
    .input(ByHome.extend({ layout: SavedHomeLayout }))
    .output(z.object({ ok: z.boolean() })),
  resetLayout: api
    .route({
      method: "DELETE",
      path: "/me/home/layout/{home}",
      summary: "Put one of the signed-in person's home screens back to the default",
    })
    .input(ByHome)
    .output(z.object({ ok: z.boolean() })),
};
