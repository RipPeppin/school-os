import * as z from "zod";
import { Id, IsoDate, IsoDateTime, SchoolScoped } from "./record.ts";
import { isPushServiceEndpoint } from "./endpoints.ts";

/** IDs that are easy to mix up are branded, so a section ID can't go where a person ID belongs. */
export const PersonId = z.string().brand<"PersonId">();
export type PersonId = z.infer<typeof PersonId>;
export const SectionId = z.string().brand<"SectionId">();
export type SectionId = z.infer<typeof SectionId>;

export const Language = z.enum(["en", "ar"]);

export const School = z
  .object({
    id: Id,
    name: z.string(),
    shortName: z.string(),
    /** OKLCH hue (0–360) of the school's one accent colour (ADR 0006). */
    accentHue: z.number().min(0).max(360),
    timeZone: z.string(),
    /** The tool the school uses for tuition and payments until billing moves in (version 1.0). */
    billingTool: z.object({ name: z.string(), url: z.url() }).optional(),
    /** Letter grades, highest first: a percent at or above `min` gets `label`. */
    scoreScale: z.array(z.object({ label: z.string(), min: z.number() })),
    gradingPeriods: z.array(
      z.object({ id: Id, name: z.string(), startsOn: IsoDate, endsOn: IsoDate }),
    ),
    /** The interface languages this school offers. With one, the language switch is hidden. */
    languages: z.array(Language).nonempty(),
    /** The language for people who haven't chosen one. Must be one of `languages`. */
    defaultLanguage: Language,
  })
  .refine((s) => s.languages.includes(s.defaultLanguage), {
    message: "defaultLanguage must be one of languages",
    path: ["defaultLanguage"],
  });

export const Role = z.enum(["parent", "student", "teacher", "admin"]);
/** Admin permissions (#26). Principal sees everything; Office people and attendance; Billing money only. */
export const AdminPermission = z.enum(["principal", "office", "billing"]);

export const Person = SchoolScoped.extend({
  id: PersonId,
  givenName: z.string(),
  familyName: z.string(),
  /** Name as the school writes it in Arabic, when it has one. */
  arabicName: z.string().optional(),
  /** Given name in Arabic, for greetings. Compound names like عبد الرحمن stay whole. */
  arabicGivenName: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  /**
   * One account per person: a teacher whose children study here is ["teacher", "parent"] (issue 119).
   * Empty for staff an import added whom the principal hasn't given a role yet: they see no data (issue 284).
   */
  roles: z.array(Role),
  /** Students only. 0 is kindergarten. */
  gradeLevel: z.number().int().min(0).max(12).optional(),
  permissions: z.array(AdminPermission).default([]),
  /** Staff only, for example "Science teacher". */
  title: z.string().optional(),
  /** The language this person chose; it follows them to every device (#25). */
  language: Language.optional(),
});

/** Does this person hold this role? Someone can hold several (issue 119). */
export const hasRole = (
  person: { roles: readonly z.infer<typeof Role>[] } | undefined,
  role: z.infer<typeof Role>,
) => person?.roles.includes(role) ?? false;

type Staff = {
  roles: readonly z.infer<typeof Role>[];
  permissions: readonly z.infer<typeof AdminPermission>[];
};

/** The principal. Admin permissions count only together with the admin role (issue 150). */
export const isPrincipal = (person: Staff) =>
  hasRole(person, "admin") && person.permissions.includes("principal");

/** Principal or Office: the admin role with either permission. Billing alone is not the office. */
export const isOffice = (person: Staff) =>
  hasRole(person, "admin") && person.permissions.some((p) => p === "principal" || p === "office");

export const Family = SchoolScoped.extend({
  name: z.string(),
  guardianIds: z.array(PersonId),
  studentIds: z.array(PersonId),
});

/**
 * One guardian's link to one student, with what they may do (docs/privacy.md). A child with two
 * homes has one family record per household and a guardianship per parent.
 */
export const Guardianship = SchoolScoped.extend({
  guardianId: PersonId,
  studentId: PersonId,
  /** May read the child's grades and work. */
  seesGrades: z.boolean(),
  /** Gets school notices and alerts about the child. */
  receivesNotices: z.boolean(),
  /** May collect the child from school. */
  canPickUp: z.boolean(),
  /** Lives apart from the child's other guardians: never shares their threads or contact details. */
  separateHousehold: z.boolean(),
  /** Office only: court orders and pickup limits. Never sent to teachers or other guardians. */
  custodyNote: z.string().optional(),
});

/** Staff see only "ask the office" for a student with a custody note or a pickup limit (docs/privacy.md). */
export const limitsCustody = (g: { custodyNote?: string | null | undefined; canPickUp: boolean }) =>
  Boolean(g.custodyNote) || !g.canPickUp;

/** A section of a course: what people call "a class". */
export const Section = SchoolScoped.extend({
  id: SectionId,
  courseName: z.string(),
  subject: z.string(),
  gradeLevel: z.number().int().min(0).max(12),
  teacherIds: z.array(PersonId),
  studentIds: z.array(PersonId),
  room: z.string(),
  /** Minutes after midnight, school time. */
  startsAt: z.number().int(),
  endsAt: z.number().int(),
  /** Days the class meets, 1 = Monday … 5 = Friday. */
  days: z.array(z.number().int().min(1).max(7)),
});

/**
 * A student's place in a section, with dates. `Section.studentIds` keeps everyone ever enrolled, so
 * past results and attendance stay readable; the register lists only enrolments open on the day.
 */
export const Enrolment = SchoolScoped.extend({
  sectionId: SectionId,
  studentId: PersonId,
  startsOn: IsoDate,
  /** Last day in the class; null while still enrolled. */
  endsOn: IsoDate.nullable(),
});

/** One notice in a person's in-app inbox (issue 124). Email, push and SMS are copies of it. */
export const Notice = z.object({
  id: Id,
  title: z.string(),
  body: z.string(),
  emergency: z.boolean(),
  createdAt: z.iso.datetime({ offset: true }),
  readAt: z.iso.datetime({ offset: true }).optional(),
});
export type Notice = z.infer<typeof Notice>;

/** A browser's Web Push subscription, as `PushManager.subscribe()` returns it (issue 124). */
export const PushSubscription = z.object({
  // The server POSTs here, so it must be a known browser push service, never an arbitrary host.
  endpoint: z
    .url({ protocol: /^https$/ })
    .refine(isPushServiceEndpoint, "A push endpoint must be on a browser push service."),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});
export type PushSubscription = z.infer<typeof PushSubscription>;

/** A substitute's temporary access to one section: the roster and the register, never the gradebook. */
export const CoverGrant = SchoolScoped.extend({
  sectionId: SectionId,
  teacherId: PersonId,
  /** Both inclusive. */
  startsOn: IsoDate,
  endsOn: IsoDate,
  grantedBy: PersonId,
});

/** OneRoster 1.2 terms (GLOSSARY.md). */
export const Category = SchoolScoped.extend({
  sectionId: SectionId,
  name: z.string(),
  /** Share of the grade, 0–1. A section's weights add up to 1. */
  weight: z.number().min(0).max(1),
  /** How many of a student's lowest scores in this category don't count (issue 204). */
  dropLowest: z.number().int().min(0),
});

/** A class's late and missing rules (issue 204). Both 0 by default: missing work counts as zero. */
export const GradingRules = z.object({
  /** Percent of the points possible taken off for each day (or part day) work came in late. */
  latePercentPerDay: z.number().min(0).max(100),
  /** Percent of the points possible that missing work with no score counts as. */
  missingPercent: z.number().min(0).max(100),
});

/** A class's rules plus how many lowest scores each category drops, by category ID. */
export const GradingSettings = GradingRules.extend({
  dropLowest: z.record(z.string(), z.number().int().min(0).max(50)),
});

/** What kind of work a line item is, so screens can mark tests apart from homework. */
export const WorkKind = z.enum(["test", "quiz", "homework", "classwork"]);

export const LineItem = SchoolScoped.extend({
  sectionId: SectionId,
  categoryId: Id,
  gradingPeriodId: Id,
  /** The topic, without the kind ("Revision", not "Test: Revision"). */
  title: z.string(),
  kind: WorkKind,
  description: z.string().optional(),
  assignedAt: IsoDateTime,
  dueAt: IsoDateTime,
  pointsPossible: z.number().positive(),
  source: z.enum(["assignments", "quizzes", "hifdh", "import", "lti"]),
});

export const ResultStatus = z.enum([
  "notSubmitted",
  "submitted",
  "graded",
  "missing",
  "late",
  "excused",
]);

export const Result = SchoolScoped.extend({
  lineItemId: Id,
  studentId: PersonId,
  status: ResultStatus,
  score: z.number().nullable(),
  submittedAt: IsoDateTime.nullable(),
  gradedAt: IsoDateTime.nullable(),
  comment: z.string().optional(),
  /** Imported into a closed grading period: nobody can change it. */
  readOnly: z.literal(true).optional(),
  /** Set when an import brought this score in (#22): where from, and the score it brought, kept after a teacher changes it. */
  imported: z.object({ source: z.enum(["csv", "classroom"]), score: z.number() }).optional(),
});

export const AttendanceStatus = z.enum(["present", "absent", "tardy", "excused"]);

export const AttendanceRecord = SchoolScoped.extend({
  studentId: PersonId,
  date: IsoDate,
  /** Null for the daily register the office keeps. */
  sectionId: SectionId.nullable(),
  status: AttendanceStatus,
  /** Set when a parent or the office gave a reason. */
  reason: z.string().optional(),
});

export const Message = z.object({
  id: Id,
  authorId: PersonId,
  body: z.string(),
  sentAt: IsoDateTime,
});

export const Thread = SchoolScoped.extend({
  subject: z.string(),
  participantIds: z.array(PersonId),
  /** The student the conversation is about, if any. */
  studentId: PersonId.optional(),
  /** The class it is about, if any. */
  sectionId: SectionId.optional(),
  messages: z.array(Message),
  /** Last time each participant opened the thread. "" means they marked it unread. */
  readAt: z.record(Id, IsoDateTime),
  /** Each person's own star and archive; nobody else sees them. */
  starredBy: z.array(Id).default([]),
  archivedBy: z.array(Id).default([]),
});

export const Audience = z.discriminatedUnion("scope", [
  z.object({ scope: z.literal("school") }),
  z.object({ scope: z.literal("grade"), gradeLevel: z.number().int() }),
  z.object({ scope: z.literal("section"), sectionId: SectionId }),
]);

export const Announcement = SchoolScoped.extend({
  authorId: PersonId,
  audience: Audience,
  title: z.string(),
  body: z.string(),
  publishedAt: IsoDateTime,
  /** Set when the author changed it after posting, so readers know the text moved. */
  editedAt: IsoDateTime.optional(),
  urgent: z.boolean(),
});

/** An announcement as readers see it: who sent it, and which class for a class notice. */
export const AnnouncementCard = Announcement.extend({
  author: Person.pick({ givenName: true, familyName: true, arabicName: true }),
  /** A school or grade notice from the principal or office shows this role instead of a name. */
  postedAs: z.enum(["principal", "office"]).optional(),
  courseName: z.string().optional(),
});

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
});

export const ProjectStage = z.enum(["idea", "doing", "waiting", "done"]);

const AuditBase = SchoolScoped.extend({
  at: IsoDateTime,
  actorId: PersonId,
  subjectId: Id,
});

/** School-wide feed switches (#36): private feeds on or off, off for some roles, and the public feed. */
export const FeedSettings = z.object({
  enabled: z.boolean(),
  offForRoles: z.array(Role),
  publicFeed: z.boolean(),
});
export type FeedSettings = z.infer<typeof FeedSettings>;

/** Who changed what, for changes that must be traceable (ADR 0007, #26, #31). Append-only. */
export const AuditEntry = z.discriminatedUnion("action", [
  AuditBase.extend({
    action: z.literal("permissions.changed"),
    before: z.array(AdminPermission),
    after: z.array(AdminPermission),
    /** Set when the change granted a role too, as a host's grant-principal does. */
    rolesBefore: z.array(Role).optional(),
    rolesAfter: z.array(Role).optional(),
  }),
  /** The principal gave or took a role, today only the teacher role (issue 284). */
  AuditBase.extend({ action: z.literal("role.granted"), role: Role }),
  AuditBase.extend({ action: z.literal("role.removed"), role: Role }),
  AuditBase.extend({
    action: z.literal("project.moved"),
    title: z.string(),
    from: ProjectStage,
    to: ProjectStage,
  }),
  AuditBase.extend({ action: z.literal("project.deleted"), title: z.string() }),
  /** `subjectId` is the cover teacher. */
  AuditBase.extend({
    action: z.literal("cover.granted"),
    sectionId: SectionId,
    startsOn: IsoDate,
    endsOn: IsoDate,
  }),
  AuditBase.extend({
    action: z.literal("grade.changed"),
    assignmentId: Id,
    /** The score before and after; the same when only the status or comment changed. */
    before: z.number().nullable(),
    after: z.number().nullable(),
    /** Present when the status changed (late, missing, excused, graded…). */
    status: z.object({ before: ResultStatus.nullable(), after: ResultStatus }).optional(),
    /** Present when the teacher's comment changed. */
    comment: z.object({ before: z.string().nullable(), after: z.string().nullable() }).optional(),
  }),
  /** A teacher's final grade replaced the calculated one; `subjectId` is the student (issue 203). */
  AuditBase.extend({
    action: z.literal("grade.overridden"),
    sectionId: SectionId,
    gradingPeriodId: Id,
    before: z.number().nullable(),
    after: z.number().nullable(),
  }),
  /** One student's own due date changed, which moves their late penalty; `subjectId` is the student (issues 197, 152). */
  AuditBase.extend({
    action: z.literal("dueDate.changed"),
    assignmentId: Id,
    /** Null: the class's date. */
    before: IsoDateTime.nullable(),
    after: IsoDateTime.nullable(),
  }),
  /** A class's grading settings changed, which can change every grade in it; the subject is the class (issue 204). */
  AuditBase.extend({
    action: z.literal("gradingRules.changed"),
    before: GradingSettings,
    after: GradingSettings,
  }),
  AuditBase.extend({
    action: z.literal("attendance.changed"),
    date: z.string(),
    before: AttendanceStatus.nullable(),
    after: AttendanceStatus.nullable(),
    sectionId: SectionId.nullable().optional(),
    reason: z.string().optional(),
  }),
  /** A hosting operator opened this school's data; the subject is the school (ADR 0007). */
  AuditBase.extend({ action: z.literal("host.accessed"), reason: z.string() }),
  /** Principal or Office opened a thread they are not in; the subject is the thread. */
  AuditBase.extend({ action: z.literal("thread.opened"), reason: z.string() }),
  /** School records left the school in a bulk export; the subject is the school (disclosure log, docs/privacy.md). */
  AuditBase.extend({
    action: z.literal("records.exported"),
    format: z.enum(["oneroster", "full"]),
    includes: z.array(z.enum(["email", "parents", "messages"])),
    /** The files a full export gave, one per kind of record. */
    files: z.array(z.string()).optional(),
    /** Why a full export included private messages. */
    reason: z.string().optional(),
  }),
  /** The calendar feed switches changed; the subject is the school. */
  AuditBase.extend({
    action: z.literal("feeds.changed"),
    before: FeedSettings,
    after: FeedSettings,
  }),
  /** A students-and-families import; the subject is the school. */
  AuditBase.extend({
    action: z.literal("people.imported"),
    studentsAdded: z.number().int(),
    guardiansAdded: z.number().int(),
    guardiansReused: z.number().int(),
    familiesAdded: z.number().int(),
    studentsUpdated: z.number().int().optional(),
    rowsSkipped: z.number().int().optional(),
    source: z.literal("csv").optional(),
    fileName: z.string().optional(),
  }),
  /** A staff, sections, enrolment or grades import; the subject is the school, or the section for a Classroom import (#22). */
  AuditBase.extend({
    action: z.literal("records.imported"),
    kind: z.enum(["staff", "sections", "enrolment", "grades"]),
    source: z.enum(["csv", "classroom"]),
    fileName: z.string().optional(),
    courseId: z.string().optional(),
    created: z.number().int(),
    updated: z.number().int(),
    rowsSkipped: z.number().int(),
  }),
]);

/**
 * Formatted text from the editor: a Tiptap (ProseMirror) JSON document, never HTML.
 * Screens render it through the editor's schema, so unknown nodes and marks are dropped.
 * shortcut: images ride inside as data URLs and nothing caps the size; move them to file storage with the real server.
 */
export const RichText = z.looseObject({
  type: z.literal("doc"),
  content: z.array(z.unknown()).optional(),
});

export type RichText = z.infer<typeof RichText>;
export type School = z.infer<typeof School>;
export type ProjectStage = z.infer<typeof ProjectStage>;
export type AuditEntry = z.infer<typeof AuditEntry>;
/** The entries the Permissions page's log shows: who may do what, and who changed it. */
export const PERMISSION_LOG_ACTIONS = [
  "permissions.changed",
  "role.granted",
  "role.removed",
  "cover.granted",
] as const satisfies readonly AuditEntry["action"][];
export type Role = z.infer<typeof Role>;
export type AdminPermission = z.infer<typeof AdminPermission>;
export type Language = z.infer<typeof Language>;
export type Person = z.infer<typeof Person>;
export type Family = z.infer<typeof Family>;
export type Guardianship = z.infer<typeof Guardianship>;
export type Section = z.infer<typeof Section>;
export type Enrolment = z.infer<typeof Enrolment>;
export type CoverGrant = z.infer<typeof CoverGrant>;
export type Category = z.infer<typeof Category>;
export type GradingRules = z.infer<typeof GradingRules>;
export type GradingSettings = z.infer<typeof GradingSettings>;
export type LineItem = z.infer<typeof LineItem>;
export type WorkKind = z.infer<typeof WorkKind>;
export type ResultStatus = z.infer<typeof ResultStatus>;
export type Result = z.infer<typeof Result>;
export type AttendanceStatus = z.infer<typeof AttendanceStatus>;
export type AttendanceRecord = z.infer<typeof AttendanceRecord>;
export type Message = z.infer<typeof Message>;
export type Thread = z.infer<typeof Thread>;
export type Audience = z.infer<typeof Audience>;
export type Announcement = z.infer<typeof Announcement>;
export type AnnouncementCard = z.infer<typeof AnnouncementCard>;
export type CalendarEvent = z.infer<typeof CalendarEvent>;
