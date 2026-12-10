// Who may see and do what, in one place (issue 109, docs/privacy.md, ADR 0007). Procedures ask
// `can.*`, which throws FORBIDDEN; they never compare roles themselves. The signed-in person comes
// from the session (auth.ts); multi-role people (issue 119), guardianships (issue 120), dated enrolments and
// cover grants (issue 121) all count here.
import { ORPCError } from "@orpc/server";
import { hasRole, type PersonId, type SectionId } from "@school-os/contract";
import { and, asc, eq, gte, inArray, isNull, lte, or, type Column } from "drizzle-orm";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import type { NewNotice } from "./notifications.ts";

export type Context = {
  db: SchoolDb;
  schoolId: string;
  viewerId: PersonId | undefined;
  /** The request's origin, for links such as a calendar feed. */
  origin: string;
  /** Sends a notice through core notifications; unset where none are configured. */
  notify?: ((notice: NewNotice) => Promise<unknown>) | undefined;
};
type PersonRow = typeof t.person.$inferSelect;

export async function viewer({ db, viewerId }: Context) {
  if (!viewerId) throw new ORPCError("UNAUTHORIZED");
  const [row] = await db.select().from(t.person).where(eq(t.person.id, viewerId));
  if (!row) throw new ORPCError("UNAUTHORIZED");
  return row;
}

export const isAdmin = (p: PersonRow, ...perms: PersonRow["permissions"]) =>
  hasRole(p, "admin") &&
  (p.permissions.includes("principal") || perms.some((x) => p.permissions.includes(x)));

/** A parent's children through their guardianships, youngest first. */
export async function childrenOf(db: SchoolDb, guardianId: PersonId) {
  const rows = await db
    .select({ person: t.person })
    .from(t.guardianship)
    .innerJoin(t.person, eq(t.person.id, t.guardianship.studentId))
    .where(eq(t.guardianship.guardianId, guardianId))
    .orderBy(asc(t.person.gradeLevel), asc(t.person.givenName));
  return rows.map((r) => r.person);
}

/** A dated row is in force on `day`; a missing start or end date is open (issue 121). */
export const inForceOn = (startsOn: Column, endsOn: Column, day: string) =>
  and(or(isNull(startsOn), lte(startsOn, day)), or(isNull(endsOn), gte(endsOn, day)));

const memberOn = (day: string | undefined) =>
  day ? inForceOn(t.sectionMember.startsOn, t.sectionMember.endsOn, day) : undefined;

/** IDs of the sections a person is in, as teacher or student; only those in force on `day` if given. */
export async function sectionIdsOf(
  db: SchoolDb,
  personId: PersonId,
  kind?: "teacher" | "student",
  day?: string,
) {
  const rows = await db
    .select({ id: t.sectionMember.sectionId })
    .from(t.sectionMember)
    .where(
      and(
        eq(t.sectionMember.personId, personId),
        kind ? eq(t.sectionMember.kind, kind) : undefined,
        memberOn(day),
      ),
    );
  return rows.map((r) => r.id);
}

/** Staff who are also parents never use staff powers on their own child's record (issue 119). */
const isOwnChild = async (db: SchoolDb, viewing: PersonRow, studentId: PersonId) =>
  hasRole(viewing, "parent") && (await childrenOf(db, viewing.id)).some((c) => c.id === studentId);

async function canSeeStudent(db: SchoolDb, viewing: PersonRow, studentId: PersonId) {
  // A teacher-parent sees their own child as a parent, never through the teacher rule below.
  if (
    (hasRole(viewing, "student") && viewing.id === studentId) ||
    (await isOwnChild(db, viewing, studentId))
  )
    return true;
  if (isAdmin(viewing, "office")) return true;
  if (!hasRole(viewing, "teacher")) return false;
  // A teacher sees students enrolled today in classes they teach today.
  const today = await schoolToday(db);
  const rows = await db
    .select({ id: t.sectionMember.sectionId })
    .from(t.sectionMember)
    .where(
      and(
        eq(t.sectionMember.personId, studentId),
        memberOn(today),
        inArray(t.sectionMember.sectionId, await sectionIdsOf(db, viewing.id, "teacher", today)),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** The day the school is on, in its own time zone. */
export const todayIn = (timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date()); // explicit Date so a test clock reaches it; Intl alone reads the real clock

export async function schoolToday(db: SchoolDb) {
  const [school] = await db.select({ timeZone: t.school.timeZone }).from(t.school);
  if (!school) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "School not seeded." });
  return todayIn(school.timeZone);
}

/** Sections a substitute covers on this day (issue 121). */
export async function coveredSectionIds(db: SchoolDb, teacherId: PersonId, day: string) {
  const rows = await db
    .select({ id: t.coverGrant.sectionId })
    .from(t.coverGrant)
    .where(
      and(
        eq(t.coverGrant.teacherId, teacherId),
        inForceOn(t.coverGrant.startsOn, t.coverGrant.endsOn, day),
      ),
    );
  return rows.map((r) => r.id);
}

const allow = (ok: boolean) => {
  if (!ok) throw new ORPCError("FORBIDDEN");
};

/** A row the database must have: one just written or read by key, or one a foreign key guarantees. None is a server bug. */
export function mustExist<T>(row: T | undefined): T {
  if (row === undefined) throw new ORPCError("INTERNAL_SERVER_ERROR");
  return row;
}

export const can = {
  /** A student's classes: the student, their guardians, their teachers, Principal and Office. Billing can't (issue 26). */
  seeStudent: async (db: SchoolDb, viewing: PersonRow, studentId: PersonId) =>
    allow(await canSeeStudent(db, viewing, studentId)),
  /** A class register: its teachers, a substitute covering it today, Principal and Office. */
  readRoster: async (db: SchoolDb, viewing: PersonRow, sectionId: SectionId, today: string) =>
    allow(
      (await sectionIdsOf(db, viewing.id, "teacher", today)).includes(sectionId) ||
        (await coveredSectionIds(db, viewing.id, today)).includes(sectionId) ||
        isAdmin(viewing, "office"),
    ),
  /** A student's grades and work: as seeStudent, but a guardian only with seesGrades. */
  seeStudentWork: async (db: SchoolDb, viewing: PersonRow, studentId: PersonId) => {
    allow(await canSeeStudent(db, viewing, studentId));
    if (hasRole(viewing, "student") || !(await isOwnChild(db, viewing, studentId))) return;
    const [g] = await db
      .select({ seesGrades: t.guardianship.seesGrades })
      .from(t.guardianship)
      .where(
        and(eq(t.guardianship.guardianId, viewing.id), eq(t.guardianship.studentId, studentId)),
      );
    allow(Boolean(g?.seesGrades));
  },
  /** A class's work and results: its teachers, Principal and Office. Cover teachers don't (issue 121). */
  readWork: async (db: SchoolDb, viewing: PersonRow, sectionId: SectionId) =>
    allow(
      isAdmin(viewing, "office") ||
        (await sectionIdsOf(db, viewing.id, "teacher", await schoolToday(db))).includes(sectionId),
    ),
  /** Setting and grading a class's work: its teachers and the Principal; the office only reads. */
  gradeWork: async (
    db: SchoolDb,
    viewing: PersonRow,
    sectionId: SectionId,
    studentId?: PersonId,
  ) => {
    allow(
      isAdmin(viewing) ||
        (await sectionIdsOf(db, viewing.id, "teacher", await schoolToday(db))).includes(sectionId),
    );
    if (studentId) allow(!(await isOwnChild(db, viewing, studentId)));
  },
  /** Every class in the school: Principal and Office. Billing sees no class lists. */
  seeAllSections: (viewing: PersonRow) => isAdmin(viewing, "office"),
  /** Staff never mark or correct their own child's record (issue 119). */
  markStudent: async (db: SchoolDb, viewing: PersonRow, studentId: PersonId) =>
    allow(!(await isOwnChild(db, viewing, studentId))),
  /** The school's daily register: absences, corrections and export. Principal and Office. */
  keepRegister: (viewing: PersonRow) => allow(isAdmin(viewing, "office")),
  /** Granting substitute cover: Principal and Office. */
  grantCover: (actor: PersonRow) => allow(isAdmin(actor, "office")),
  /** Adding students and families from a file: Principal and Office (issue 22). */
  importPeople: (actor: PersonRow) => allow(isAdmin(actor, "office")),
  /** Staff permissions and their audit log: Principal only. */
  readPermissions: (actor: PersonRow) => allow(isAdmin(actor)),
  /** Bulk exports that send records outside the school: Principal only (docs/privacy.md). */
  exportRecords: (actor: PersonRow) => allow(isAdmin(actor)),
  /** Granting admin permission sets: Principal only (#26). */
  setPermissions: (actor: PersonRow) => allow(isAdmin(actor)),
};

// The contract's optional fields are absent, never null.
export const present = (row: object) =>
  Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null));

/** The school's wall-clock time, written like the contract's times ("2026-12-09T08:30:00"). */
export async function schoolNow(db: SchoolDb) {
  const [school] = await db.select({ timeZone: t.school.timeZone }).from(t.school);
  if (!school) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "School not seeded." });
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: school.timeZone,
    dateStyle: "short",
    timeStyle: "medium",
  })
    .format(new Date())
    .replace(" ", "T");
}

export async function sectionOf(db: SchoolDb, id: SectionId) {
  const [row] = await db.select().from(t.section).where(eq(t.section.id, id));
  if (!row) throw new ORPCError("NOT_FOUND");
  const members = await db.select().from(t.sectionMember).where(eq(t.sectionMember.sectionId, id));
  const of = (kind: "teacher" | "student") =>
    members.filter((m) => m.kind === kind).map((m) => m.personId);
  return { ...row, teacherIds: of("teacher"), studentIds: of("student") };
}

export const isStudentOf = async (db: SchoolDb, sectionId: SectionId, studentId: PersonId) =>
  (
    await db
      .select({ id: t.sectionMember.personId })
      .from(t.sectionMember)
      .where(
        and(
          eq(t.sectionMember.sectionId, sectionId),
          eq(t.sectionMember.personId, studentId),
          eq(t.sectionMember.kind, "student"),
        ),
      )
  ).length > 0;
