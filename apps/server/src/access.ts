// Who may see and do what, in one place (issue 109, docs/privacy.md, ADR 0007). Procedures ask
// `can.*`, which throws FORBIDDEN; they never compare roles themselves. The signed-in person comes
// from the session (auth.ts); multi-role people (issue 119), guardianships (issue 120), dated enrolments and
// cover grants (issue 121) all count here.
import { ORPCError } from "@orpc/server";
import { hasRole } from "@school-os/contract";
import { and, eq, gte, inArray, lte, asc } from "drizzle-orm";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

export type Context = { db: SchoolDb; schoolId: string; viewerId: string | undefined };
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
export async function childrenOf(db: SchoolDb, guardianId: string) {
  const rows = await db
    .select({ person: t.person })
    .from(t.guardianship)
    .innerJoin(t.person, eq(t.person.id, t.guardianship.studentId))
    .where(eq(t.guardianship.guardianId, guardianId))
    .orderBy(asc(t.person.gradeLevel), asc(t.person.givenName));
  return rows.map((r) => r.person);
}

/** IDs of the sections a person is in, as teacher or student. */
export async function sectionIdsOf(db: SchoolDb, personId: string, kind?: "teacher" | "student") {
  const rows = await db
    .select({ id: t.sectionMember.sectionId })
    .from(t.sectionMember)
    .where(
      and(
        eq(t.sectionMember.personId, personId),
        kind ? eq(t.sectionMember.kind, kind) : undefined,
      ),
    );
  return rows.map((r) => r.id);
}

async function canSeeStudent(db: SchoolDb, viewing: PersonRow, studentId: string) {
  const ok =
    (hasRole(viewing, "student") && viewing.id === studentId) ||
    (hasRole(viewing, "parent") &&
      (await childrenOf(db, viewing.id)).some((c) => c.id === studentId)) ||
    (hasRole(viewing, "teacher") &&
      (await db
        .select({ id: t.sectionMember.sectionId })
        .from(t.sectionMember)
        .where(
          and(
            eq(t.sectionMember.personId, studentId),
            inArray(t.sectionMember.sectionId, await sectionIdsOf(db, viewing.id, "teacher")),
          ),
        )
        .limit(1)
        .then((r) => r.length > 0))) ||
    isAdmin(viewing, "office");
  return ok;
}

/** The day the school is on, in its own time zone. */
export const todayIn = (timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone }).format();

export async function schoolToday(db: SchoolDb) {
  const [school] = await db.select({ timeZone: t.school.timeZone }).from(t.school);
  if (!school) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "School not seeded." });
  return todayIn(school.timeZone);
}

/** Sections a substitute covers on this day (issue 121). */
export async function coveredSectionIds(db: SchoolDb, teacherId: string, day: string) {
  const rows = await db
    .select({ id: t.coverGrant.sectionId })
    .from(t.coverGrant)
    .where(
      and(
        eq(t.coverGrant.teacherId, teacherId),
        lte(t.coverGrant.startsOn, day),
        gte(t.coverGrant.endsOn, day),
      ),
    );
  return rows.map((r) => r.id);
}

const allow = (ok: boolean) => {
  if (!ok) throw new ORPCError("FORBIDDEN");
};

export const can = {
  /** A student's classes: the student, their guardians, their teachers, Principal and Office. Billing can't (issue 26). */
  seeStudent: async (db: SchoolDb, viewing: PersonRow, studentId: string) =>
    allow(await canSeeStudent(db, viewing, studentId)),
  /** A class register: its teachers, a substitute covering it today, Principal and Office. */
  readRoster: async (db: SchoolDb, viewing: PersonRow, sectionId: string, today: string) =>
    allow(
      (await sectionIdsOf(db, viewing.id, "teacher")).includes(sectionId) ||
        (await coveredSectionIds(db, viewing.id, today)).includes(sectionId) ||
        isAdmin(viewing, "office"),
    ),
  /** Every class in the school: Principal and Office. Billing sees no class lists. */
  seeAllSections: (viewing: PersonRow) => isAdmin(viewing, "office"),
  /** Granting substitute cover: Principal and Office. */
  grantCover: (actor: PersonRow) => allow(isAdmin(actor, "office")),
};
