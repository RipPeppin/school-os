import { oc } from "@orpc/contract";
import type { ContractRouterClient } from "@orpc/contract";
import * as z from "zod";
import {
  Announcement,
  AttendanceRecord,
  AttendanceStatus,
  CalendarEvent,
  Category,
  ResultStatus,
  Language,
  LineItem,
  Person,
  Result,
  School,
  Section,
  Thread,
} from "./schemas.ts";

// Every record carries schoolId, so exports, audits and multi-school accounts never lose track of the school.
const id = z.string().min(1);

// Legacy* types serve the screens not yet moved to the new model (schemas.ts); each area's port deletes them.
export const LegacySchool = z.object({
  schoolId: id,
  name: z.string().min(1),
});

export const LegacyPerson = z.object({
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

/** A student's standing in one class this grading period. */
export const ClassGrade = z.object({
  section: Section,
  teacherNames: z.array(z.string()),
  /** Null until the first graded result. Never show a missing grade as 0. */
  percent: z.number().nullable(),
  letter: z.string().nullable(),
  missingCount: z.number().int(),
  /** Most recent graded results, newest first. */
  recent: z.array(z.object({ lineItem: LineItem, result: Result })),
});

/** One piece of a student's work, with where it stands. */
export const TodoItem = z.object({
  lineItem: LineItem,
  section: Section,
  result: Result.nullable(),
  /** "overdue" is past due and not turned in. */
  state: z.enum(["overdue", "dueToday", "upcoming", "done"]),
});

const MAX_RANGE_DAYS = 100;
/** School dates, YYYY-MM-DD, both inclusive. */
const CalendarRange = z
  .object({ from: z.iso.date(), to: z.iso.date(), studentId: id.optional() })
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
const MessageBody = z.string().trim().min(1).max(5000);

/** A thread as the signed-in person sees it: everyone in it, and their own read, star and archive. */
export const ThreadWithPeople = Thread.omit({ starredBy: true, archivedBy: true }).extend({
  participants: z.array(Person),
  /** The class's name, when the thread is about one. */
  sectionName: z.string().optional(),
  unread: z.boolean(),
  starred: z.boolean(),
  archived: z.boolean(),
});

/** A class the signed-in person may write about. Families are reached through their child. */
export const RecipientClass = z.object({
  section: Section.pick({ id: true, courseName: true }),
  students: z.array(z.object({ student: Person, guardians: z.array(Person) })),
});

/** A staff projects board (issue #31). Staff work only: never student details. */
export const Board = z.object({
  id,
  schoolId: id,
  name: z.string().trim().min(1).max(80),
});

export const BoardColumn = z.object({
  id,
  schoolId: id,
  boardId: id,
  name: z.string().trim().min(1).max(40),
  /** 0-based order on the board. */
  position: z.number().int().min(0),
});

// shortcut: a fixed label set, so each has a tint that passes contrast; make labels per board if schools ask.
export const CardLabel = z.enum(["urgent", "event", "admin", "facilities", "fundraising"]);

export const BoardCard = z.object({
  id,
  schoolId: id,
  boardId: id,
  columnId: id,
  /** 0-based order in its column; the server keeps each column's positions 0..n-1. */
  position: z.number().int().min(0),
  title: z.string().trim().min(1).max(120),
  description: z.string().max(2000),
  /** A staff member, or null when nobody owns it yet. */
  assigneeId: id.nullable(),
  dueOn: z.iso.date().nullable(),
  labels: z.array(CardLabel),
  archived: z.boolean(),
});

const CardFields = BoardCard.pick({
  title: true,
  description: true,
  assigneeId: true,
  dueOn: true,
  labels: true,
});

export type LegacySchool = z.infer<typeof LegacySchool>;
export type NewPersonalEvent = z.infer<typeof NewPersonalEvent>;
export type CalendarFeedLink = z.infer<typeof CalendarFeedLink>;
export type Board = z.infer<typeof Board>;
export type BoardColumn = z.infer<typeof BoardColumn>;
export type BoardCard = z.infer<typeof BoardCard>;
export type CardLabel = z.infer<typeof CardLabel>;
export type LegacyPerson = z.infer<typeof LegacyPerson>;
export type Class = z.infer<typeof Class>;
export type Enrolment = z.infer<typeof Enrolment>;
export type ClassColor = z.infer<typeof ClassColor>;
export type TodoItem = z.infer<typeof TodoItem>;
export type ClassGrade = z.infer<typeof ClassGrade>;
export type ThreadWithPeople = z.infer<typeof ThreadWithPeople>;
export type RecipientClass = z.infer<typeof RecipientClass>;

const ByStudent = z.object({ studentId: id });
const BySection = z.object({ sectionId: id });

export const contract = {
  core: {
    me: oc
      .route({
        method: "GET",
        path: "/me/context",
        summary: "Who is signed in, their school, and the students they can see",
      })
      .output(
        z.object({
          person: Person,
          school: School,
          /** A parent's children, or the student themself. Empty for staff. */
          students: z.array(Person),
          /** The day the school is on, YYYY-MM-DD. Screens treat it as today. */
          today: z.string(),
        }),
      ),
    viewers: oc
      .route({
        method: "GET",
        path: "/dev/viewers",
        summary: "Development only: the people the View as switch offers",
      })
      .output(z.array(Person)),
    setLanguage: oc
      .route({
        method: "PUT",
        path: "/me/language",
        summary: "Save the signed-in person's language on their account (#25)",
      })
      .input(z.object({ language: Language }))
      .output(z.object({ ok: z.boolean() })),
    sections: oc
      .route({
        method: "GET",
        path: "/me/sections",
        summary: "Classes the signed-in person may see: their own, or one child's",
      })
      .errors({ FORBIDDEN: {} })
      .input(ByStudent.partial())
      .output(z.array(Section)),
    roster: oc
      .route({
        method: "GET",
        path: "/sections/{sectionId}/roster",
        summary: "Students in a class, for its teachers, the principal and the office",
      })
      .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
      .input(BySection)
      .output(z.array(Person)),
  },
  gradebook: {
    studentGrades: oc
      .route({
        method: "GET",
        path: "/students/{studentId}/grades",
        summary: "A student's grade in each class this grading period",
      })
      .errors({ FORBIDDEN: {} })
      .input(ByStudent)
      .output(z.array(ClassGrade)),
    section: oc
      .route({
        method: "GET",
        path: "/sections/{sectionId}/gradebook",
        summary:
          "A class's gradebook: categories, work, students, results and each student's average",
      })
      .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
      .input(BySection)
      .output(
        z.object({
          section: Section,
          categories: z.array(Category),
          lineItems: z.array(LineItem),
          students: z.array(Person),
          results: z.array(Result),
          /** Weighted percent per student ID; null when nothing is graded. */
          averages: z.record(z.string(), z.number().nullable()),
        }),
      ),
    setResult: oc
      .route({
        method: "PUT",
        path: "/line-items/{lineItemId}/results/{studentId}",
        summary: "Enter or clear one score; the class's teachers and the principal only",
      })
      .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
      .input(
        z.object({
          lineItemId: id,
          studentId: id,
          score: z.number().min(0).nullable(),
          status: ResultStatus.optional(),
        }),
      )
      .output(Result),
    trend: oc
      .route({
        method: "GET",
        path: "/students/{studentId}/grades/trend",
        summary: "A student's grade in each class after each graded piece of work this quarter",
      })
      .errors({ FORBIDDEN: {} })
      .input(ByStudent)
      .output(
        z.array(
          z.object({
            sectionId: id,
            points: z.array(z.object({ date: z.string(), percent: z.number() })),
          }),
        ),
      ),
    glance: oc
      .route({
        method: "GET",
        path: "/sections/{sectionId}/glance",
        summary: "Class at a glance: grade spread, who is falling behind, and the hardest work",
      })
      .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
      .input(BySection)
      .output(
        z.object({
          section: Section,
          distribution: z.array(z.object({ letter: z.string(), count: z.number().int() })),
          struggling: z.array(
            z.object({
              student: Person,
              percent: z.number().nullable(),
              missing: z.number().int(),
            }),
          ),
          hardest: z.array(z.object({ lineItem: LineItem, averagePercent: z.number() })),
          missingByItem: z.array(z.object({ lineItem: LineItem, missing: z.number().int() })),
        }),
      ),
  },
  assignments: {
    todo: oc
      .route({
        method: "GET",
        path: "/students/{studentId}/todo",
        summary: "A student's due and overdue work, soonest first",
      })
      .errors({ FORBIDDEN: {} })
      .input(ByStudent)
      .output(z.array(TodoItem)),
    toGrade: oc
      .route({
        method: "GET",
        path: "/me/to-grade",
        summary: "Work in the signed-in teacher's classes waiting to be graded",
      })
      .output(
        z.array(z.object({ lineItem: LineItem, section: Section, waiting: z.number().int() })),
      ),
  },
  attendance: {
    forStudent: oc
      .route({
        method: "GET",
        path: "/students/{studentId}/attendance",
        summary: "A student's daily register this grading period, newest first, with totals",
      })
      .errors({ FORBIDDEN: {} })
      .input(ByStudent)
      .output(
        z.object({
          records: z.array(AttendanceRecord),
          /** Days this grading period by status. */
          summary: z.record(AttendanceStatus, z.number().int()),
        }),
      ),
    sectionToday: oc
      .route({
        method: "GET",
        path: "/sections/{sectionId}/attendance/today",
        summary: "Today's attendance in one class, and whether it has been taken",
      })
      .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
      .input(BySection)
      .output(
        z.object({
          date: z.string(),
          taken: z.boolean(),
          entries: z.array(z.object({ student: Person, status: AttendanceStatus.nullable() })),
        }),
      ),
    take: oc
      .route({
        method: "PUT",
        path: "/sections/{sectionId}/attendance/today",
        summary: "Save today's attendance for students in one class",
      })
      .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
      .input(
        BySection.extend({
          entries: z.array(z.object({ studentId: id, status: AttendanceStatus })).max(200),
        }),
      )
      .output(z.object({ saved: z.number().int() })),
    absencesToday: oc
      .route({
        method: "GET",
        path: "/attendance/absences/today",
        summary: "The office's list of today's absences, unexplained first",
      })
      .errors({ FORBIDDEN: {} })
      .output(
        z.array(
          z.object({ record: AttendanceRecord, student: Person, guardians: z.array(Person) }),
        ),
      ),
  },
  announcements: {
    list: oc
      .route({
        method: "GET",
        path: "/announcements",
        summary:
          "Announcements the signed-in person, or one of their students, receives, newest first",
      })
      .errors({ FORBIDDEN: {} })
      .input(ByStudent.partial())
      .output(z.array(Announcement)),
  },
  school: {
    current: oc
      .route({ method: "GET", path: "/school", summary: "The school this server runs" })
      .output(LegacySchool),
  },
  people: {
    me: oc
      .route({ method: "GET", path: "/me", summary: "The signed-in person" })
      .output(LegacyPerson),
    staff: oc
      .route({ method: "GET", path: "/staff", summary: "Staff members, by family name" })
      .output(z.array(LegacyPerson)),
  },
  projects: {
    boards: {
      list: oc
        .route({ method: "GET", path: "/boards", summary: "Project boards, with open card counts" })
        .output(z.array(Board.extend({ openCards: z.number().int().min(0) }))),
      get: oc
        .route({
          method: "GET",
          path: "/boards/{boardId}",
          summary: "A board with its columns and cards that are not archived, in order",
        })
        .errors({ NOT_FOUND: {} })
        .input(z.object({ boardId: id }))
        .output(
          z.object({ board: Board, columns: z.array(BoardColumn), cards: z.array(BoardCard) }),
        ),
      create: oc
        .route({
          method: "POST",
          path: "/boards",
          summary: "A new board with the columns To do, Doing, Waiting and Done",
        })
        .input(Board.pick({ name: true }))
        .output(Board),
    },
    columns: {
      update: oc
        .route({ method: "PATCH", path: "/columns/{columnId}", summary: "Rename a column" })
        .errors({ NOT_FOUND: {} })
        .input(z.object({ columnId: id, name: BoardColumn.shape.name }))
        .output(BoardColumn),
    },
    cards: {
      create: oc
        .route({
          method: "POST",
          path: "/columns/{columnId}/cards",
          summary: "Add a card at the end of a column",
        })
        .errors({ NOT_FOUND: {} })
        .input(CardFields.extend({ columnId: id }))
        .output(BoardCard),
      update: oc
        .route({ method: "PATCH", path: "/cards/{cardId}", summary: "Edit or archive a card" })
        .errors({ NOT_FOUND: {} })
        .input(CardFields.extend({ archived: z.boolean() }).partial().extend({ cardId: id }))
        .output(BoardCard),
      move: oc
        .route({
          method: "POST",
          path: "/cards/{cardId}/move",
          summary:
            "Put a card at a position in a column on the same board; the rest shift to make room",
        })
        .errors({ NOT_FOUND: {} })
        .input(z.object({ cardId: id, columnId: id, position: z.number().int().min(0) }))
        .output(BoardCard),
    },
  },
  classes: {
    mine: oc
      .route({
        method: "GET",
        path: "/me/classes",
        summary: "Classes the signed-in person teaches",
      })
      .output(z.array(Class)),
  },
  calendar: {
    events: oc
      .route({
        method: "GET",
        path: "/me/calendar/events",
        summary:
          "Events the signed-in person sees on school dates from to to (both inclusive), soonest first. A parent may narrow to one child.",
      })
      .errors({ FORBIDDEN: {} })
      .input(CalendarRange)
      .output(z.array(CalendarEvent)),
    sections: oc
      .route({
        method: "GET",
        path: "/me/calendar/sections",
        summary:
          "Classes whose events the signed-in person sees: taught, taken, or a child's. For a parent, studentIds names which of their children take it.",
      })
      .output(
        z.array(
          Section.pick({ id: true, courseName: true, gradeLevel: true }).extend({
            studentIds: z.array(id),
          }),
        ),
      ),
    createPersonal: oc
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
    feed: oc
      .route({ method: "GET", path: "/me/calendar/feed.ics", summary: "A calendar file to import" })
      .errors({ NOT_FOUND: {}, FORBIDDEN: {} })
      .input(
        z.object({
          scope: z.enum(["me", "section", "public"]),
          sectionId: id.optional(),
        }),
      )
      .output(z.object({ name: z.string(), filename: z.string(), ics: z.string() })),
    feedLink: oc
      .route({
        method: "GET",
        path: "/me/calendar/feed",
        summary: "The person's private feed link",
      })
      .output(CalendarFeedLink),
    resetFeed: oc
      .route({
        method: "POST",
        path: "/me/calendar/feed/reset",
        summary: "Replace the feed link; the old link stops working",
      })
      .output(CalendarFeedLink),
  },
  messaging: {
    threads: oc
      .route({
        method: "GET",
        path: "/me/threads",
        summary: "The signed-in person's conversations, newest first. Only threads they are in.",
      })
      .output(z.array(ThreadWithPeople)),
    recipients: oc
      .route({
        method: "GET",
        path: "/me/recipients",
        summary: "The classes the signed-in person may write about, each with its families",
      })
      .output(z.array(RecipientClass)),
    start: oc
      .route({
        method: "POST",
        path: "/threads",
        summary: "Start conversations: one per family, so families never see each other",
      })
      .errors({ FORBIDDEN: {} })
      .input(
        z.object({
          sectionId: id,
          studentIds: z.array(id).min(1).max(100),
          subject: z.string().trim().min(1).max(200),
          body: MessageBody,
        }),
      )
      .output(z.array(ThreadWithPeople)),
    send: oc
      .route({ method: "POST", path: "/threads/{threadId}/messages", summary: "Reply" })
      .errors({ NOT_FOUND: {} })
      .input(z.object({ threadId: id, body: MessageBody }))
      .output(ThreadWithPeople),
    update: oc
      .route({
        method: "PATCH",
        path: "/threads/{threadId}",
        summary: "Mark read or unread, star, or archive, for the signed-in person only",
      })
      .errors({ NOT_FOUND: {} })
      .input(
        z.object({
          threadId: id,
          unread: z.boolean().optional(),
          starred: z.boolean().optional(),
          archived: z.boolean().optional(),
        }),
      )
      .output(ThreadWithPeople),
  },
};

export type Contract = typeof contract;
export type ApiClient = ContractRouterClient<Contract>;
export type { ModuleManifest, ModuleNavItem } from "./module.ts";
export { navFor } from "./module.ts";
export * from "./schemas.ts";
