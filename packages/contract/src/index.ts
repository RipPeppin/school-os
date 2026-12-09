import { oc } from "@orpc/contract";
import type { ContractRouterClient } from "@orpc/contract";
import * as z from "zod";
import {
  Announcement,
  AttendanceRecord,
  AttendanceStatus,
  CalendarEvent,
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

export const RosterEntry = z.object({
  enrolment: Enrolment,
  person: LegacyPerson,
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

export const ThreadWithPeople = Thread.extend({ participants: z.array(Person) });

/**
 * One dated item on the calendar. Other modules add events (ADR 0005): assignments add due dates,
 * classes add class events, the school adds holidays, and each person can add their own.
 */
export const LegacyCalendarEvent = z.object({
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
/** One message in a conversation. */
export const LegacyMessage = z.object({
  id,
  schoolId: id,
  conversationId: id,
  authorId: id,
  body: z.string().trim().min(1).max(5000),
  sentAt: z.iso.datetime(),
});

/** Where a conversation shows in the signed-in person's inbox. */
export const Folder = z.enum(["inbox", "unread", "starred", "sent", "archived"]);

/**
 * A conversation as the signed-in person sees it. `unread`, `starred` and `archived` are theirs alone.
 * A conversation holds at most one family: a student, their guardians, or both, plus staff.
 */
export const Conversation = z.object({
  id,
  schoolId: id,
  classId: id,
  subject: z.string().trim().min(1).max(200),
  /** Everyone in it, the signed-in person included. */
  participants: z.array(LegacyPerson),
  lastMessage: LegacyMessage,
  messageCount: z.number().int().positive(),
  unread: z.boolean(),
  starred: z.boolean(),
  archived: z.boolean(),
});

/** Someone the signed-in person may write to about a class. Guardians are reached through their child. */
export const Recipient = z.object({
  person: LegacyPerson,
  role: z.enum(["student", "guardian", "teacher"]),
  /** For a guardian: the child in this class. */
  child: LegacyPerson.optional(),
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
export type LegacyCalendarEvent = z.infer<typeof LegacyCalendarEvent>;
export type NewPersonalEvent = z.infer<typeof NewPersonalEvent>;
export type CalendarFeed = z.infer<typeof CalendarFeed>;
export type Board = z.infer<typeof Board>;
export type BoardColumn = z.infer<typeof BoardColumn>;
export type BoardCard = z.infer<typeof BoardCard>;
export type CardLabel = z.infer<typeof CardLabel>;
export type LegacyPerson = z.infer<typeof LegacyPerson>;
export type Class = z.infer<typeof Class>;
export type Enrolment = z.infer<typeof Enrolment>;
export type RosterEntry = z.infer<typeof RosterEntry>;
export type ClassColor = z.infer<typeof ClassColor>;
export type TodoItem = z.infer<typeof TodoItem>;
export type ClassGrade = z.infer<typeof ClassGrade>;
export type ThreadWithPeople = z.infer<typeof ThreadWithPeople>;
export type LegacyMessage = z.infer<typeof LegacyMessage>;
export type Folder = z.infer<typeof Folder>;
export type Conversation = z.infer<typeof Conversation>;
export type Recipient = z.infer<typeof Recipient>;

const ByConversation = z.object({ conversationId: id });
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
  messaging: {
    threads: oc
      .route({
        method: "GET",
        path: "/me/threads",
        summary: "The signed-in person's conversations, newest first, with everyone in them",
      })
      .output(z.array(ThreadWithPeople)),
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
    roster: oc
      .route({ method: "GET", path: "/classes/{classId}/roster", summary: "Students in a class" })
      .errors({ NOT_FOUND: {} })
      .input(z.object({ classId: id }))
      .output(z.object({ class: Class, students: z.array(RosterEntry) })),
  },
  calendar: {
    events: oc
      .route({
        method: "GET",
        path: "/calendar/events",
        summary:
          "School, grade and class events the signed-in person (or one of their students) sees between two dates, inclusive, soonest first",
      })
      .errors({ FORBIDDEN: {} })
      .input(
        z.object({
          /** YYYY-MM-DD */
          from: z.iso.date(),
          to: z.iso.date(),
          studentId: id.optional(),
        }),
      )
      .output(z.array(CalendarEvent)),
    // shortcut: the older calendar screen's events, until the calendar port (PR 4) moves it to `events`.
    legacyEvents: oc
      .route({
        method: "GET",
        path: "/me/calendar/events",
        summary: "Events the signed-in person sees between from (inclusive) and to, soonest first",
      })
      .input(CalendarRange)
      .output(z.array(LegacyCalendarEvent)),
    createPersonal: oc
      .route({
        method: "POST",
        path: "/me/calendar/events",
        summary: "Add a personal event only the signed-in person sees",
      })
      .input(NewPersonalEvent)
      .output(LegacyCalendarEvent),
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
  messages: {
    list: oc
      .route({
        method: "GET",
        path: "/me/conversations",
        summary: "The signed-in person's conversations in one folder, newest first",
      })
      .input(
        z.object({
          folder: Folder.default("inbox"),
          classId: id.optional(),
          /** Matches subject, message text and names. */
          q: z.string().trim().max(100).optional(),
        }),
      )
      .output(z.array(Conversation)),
    unreadCount: oc
      .route({
        method: "GET",
        path: "/me/conversations/unread-count",
        summary: "Unread conversations",
      })
      .output(z.object({ count: z.number().int().nonnegative() })),
    get: oc
      .route({
        method: "GET",
        path: "/conversations/{conversationId}",
        summary: "A conversation and its messages, oldest first",
      })
      .errors({ NOT_FOUND: {} })
      .input(ByConversation)
      .output(z.object({ conversation: Conversation, messages: z.array(LegacyMessage) })),
    recipients: oc
      .route({
        method: "GET",
        path: "/classes/{classId}/recipients",
        summary: "People the signed-in person may message about a class",
      })
      .errors({ NOT_FOUND: {} })
      .input(z.object({ classId: id }))
      .output(z.array(Recipient)),
    send: oc
      .route({
        method: "POST",
        path: "/conversations",
        summary: "Start conversations: one per family, so families never see each other",
      })
      .errors({ NOT_FOUND: {}, FORBIDDEN: {} })
      .input(
        z.object({
          classId: id,
          recipientIds: z.array(id).min(1).max(100),
          subject: Conversation.shape.subject,
          body: LegacyMessage.shape.body,
        }),
      )
      .output(z.array(Conversation)),
    reply: oc
      .route({ method: "POST", path: "/conversations/{conversationId}/messages", summary: "Reply" })
      .errors({ NOT_FOUND: {} })
      .input(ByConversation.extend({ body: LegacyMessage.shape.body }))
      .output(LegacyMessage),
    update: oc
      .route({
        method: "PATCH",
        path: "/conversations/{conversationId}",
        summary: "Mark read or unread, star, or archive, for the signed-in person only",
      })
      .errors({ NOT_FOUND: {} })
      .input(
        ByConversation.extend({
          unread: z.boolean().optional(),
          starred: z.boolean().optional(),
          archived: z.boolean().optional(),
        }),
      )
      .output(Conversation),
  },
};

export type Contract = typeof contract;
export type ApiClient = ContractRouterClient<Contract>;
export type { ModuleManifest, ModuleNavItem } from "./module.ts";
export { navFor } from "./module.ts";
export * from "./schemas.ts";
