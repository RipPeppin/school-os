import { boolean, doublePrecision, integer, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

// ---- school-os tables: every row carries school_id ----
export const school = pgTable("school", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
});

export const role = pgEnum("role", ["teacher", "student"]);

const schoolId = () => uuid("school_id").notNull().references(() => school.id);

export const person = pgTable("person", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: schoolId(),
  role: role().notNull(),
  name: text().notNull(),
  userId: text("user_id").unique().references(() => user.id), // Better Auth user; null for students in this slice
});

export const classSection = pgTable("class_section", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: schoolId(),
  name: text().notNull(),
  teacherId: uuid("teacher_id").notNull().references(() => person.id),
});

export const enrolment = pgTable("enrolment", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: schoolId(),
  classSectionId: uuid("class_section_id").notNull().references(() => classSection.id),
  studentId: uuid("student_id").notNull().references(() => person.id),
}, (t) => [unique().on(t.classSectionId, t.studentId)]);

export const assignment = pgTable("assignment", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: schoolId(),
  classSectionId: uuid("class_section_id").notNull().references(() => classSection.id),
  title: text().notNull(),
  maxPoints: integer("max_points").notNull(),
});

export const grade = pgTable("grade", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: schoolId(),
  assignmentId: uuid("assignment_id").notNull().references(() => assignment.id),
  studentId: uuid("student_id").notNull().references(() => person.id),
  score: doublePrecision().notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [unique().on(t.assignmentId, t.studentId)]);

export const notification = pgTable("notification", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: schoolId(),
  personId: uuid("person_id").notNull().references(() => person.id),
  kind: text().notNull(),
  body: text().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ---- Better Auth tables (hand-written to match its core schema) ----
export const user = pgTable("user", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text().primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text().notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text().primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text(),
  password: text(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text().primaryKey(),
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
