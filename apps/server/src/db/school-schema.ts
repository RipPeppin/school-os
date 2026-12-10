// One school's database (ADR 0004). Each table holds one contract record, and every record carries
// its school ID, so an export or audit never loses track of the school.
// After an edit, run `pnpm --filter @school-os/server db:generate` to write the migration.
import { AdminPermission, Language, Role, type School } from "@school-os/contract";
import {
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const role = pgEnum("role", Role.enum);
export const adminPermission = pgEnum("admin_permission", AdminPermission.enum);
export const language = pgEnum("language", Language.enum);

export const school = pgTable("school", {
  id: text().primaryKey(),
  name: text().notNull(),
  shortName: text("short_name").notNull(),
  accentHue: doublePrecision("accent_hue").notNull(),
  timeZone: text("time_zone").notNull(),
  scoreScale: jsonb("score_scale").$type<School["scoreScale"]>().notNull(),
});

const schoolId = () =>
  text("school_id")
    .notNull()
    .references(() => school.id);

export const gradingPeriod = pgTable("grading_period", {
  id: text().primaryKey(),
  schoolId: schoolId(),
  name: text().notNull(),
  startsOn: date("starts_on", { mode: "string" }).notNull(),
  endsOn: date("ends_on", { mode: "string" }).notNull(),
});

export const person = pgTable("person", {
  id: text().primaryKey(),
  schoolId: schoolId(),
  givenName: text("given_name").notNull(),
  familyName: text("family_name").notNull(),
  arabicName: text("arabic_name"),
  arabicGivenName: text("arabic_given_name"),
  email: text(),
  phone: text(),
  role: role().notNull(),
  gradeLevel: integer("grade_level"),
  permissions: adminPermission().array().notNull().default([]),
  title: text(),
  language: language(),
});

export const family = pgTable("family", {
  id: text().primaryKey(),
  schoolId: schoolId(),
  name: text().notNull(),
});

const personId = () =>
  text("person_id")
    .notNull()
    .references(() => person.id);

export const familyMember = pgTable(
  "family_member",
  {
    familyId: text("family_id")
      .notNull()
      .references(() => family.id),
    personId: personId(),
    kind: text({ enum: ["guardian", "student"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.familyId, t.personId] }), index().on(t.personId)],
);

export const section = pgTable("section", {
  id: text().primaryKey(),
  schoolId: schoolId(),
  courseName: text("course_name").notNull(),
  subject: text().notNull(),
  gradeLevel: integer("grade_level").notNull(),
  room: text().notNull(),
  /** Minutes after midnight, school time. */
  startsAt: integer("starts_at").notNull(),
  endsAt: integer("ends_at").notNull(),
  /** 1 = Monday … 7 = Sunday. */
  days: integer().array().notNull(),
});

export const sectionMember = pgTable(
  "section_member",
  {
    sectionId: text("section_id")
      .notNull()
      .references(() => section.id),
    personId: personId(),
    kind: text({ enum: ["teacher", "student"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.sectionId, t.personId] }), index().on(t.personId)],
);

/** Append-only (a trigger refuses update and delete). Fields beyond the common ones go in `details`. */
export const auditEntry = pgTable(
  "audit_entry",
  {
    id: text().primaryKey(),
    schoolId: schoolId(),
    at: timestamp({ withTimezone: true, mode: "string" }).notNull().defaultNow(),
    actorId: text("actor_id").notNull(),
    subjectId: text("subject_id").notNull(),
    action: text().notNull(),
    details: jsonb().$type<Record<string, unknown>>().notNull(),
  },
  (t) => [index().on(t.actorId, t.at), index().on(t.subjectId, t.at)],
);

/** Development only: the people the View as switch offers, in order. Only the seed writes it. */
export const devViewer = pgTable("dev_viewer", {
  personId: personId().primaryKey(),
  position: integer().notNull(),
});
