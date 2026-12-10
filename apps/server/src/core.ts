// Core procedures the server serves so far: who is signed in, View as, and classes with their rosters.
// The access rules match packages/fake-data (ADR 0007, docs/privacy.md).
import { implement, ORPCError } from "@orpc/server";
import { hasRole } from "@school-os/contract";
import { contract, Person, type Section } from "@school-os/contract";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import * as audit from "./audit.ts";

export type Context = { db: SchoolDb; schoolId: string; viewerId: string | undefined };

const os = implement(contract).$context<Context>();

type PersonRow = typeof t.person.$inferSelect;
// The contract's optional fields are absent, never null.
const toPerson = (row: PersonRow) =>
  Person.parse(Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null)));

async function viewer({ db, viewerId }: Context) {
  if (!viewerId) throw new ORPCError("UNAUTHORIZED");
  const [row] = await db.select().from(t.person).where(eq(t.person.id, viewerId));
  if (!row) throw new ORPCError("UNAUTHORIZED");
  return row;
}

const isAdmin = (p: PersonRow, ...perms: PersonRow["permissions"]) =>
  hasRole(p, "admin") &&
  (p.permissions.includes("principal") || perms.some((x) => p.permissions.includes(x)));

/** A parent's children through their guardianships, youngest first. */
async function childrenOf(db: SchoolDb, guardianId: string) {
  const rows = await db
    .select({ person: t.person })
    .from(t.guardianship)
    .innerJoin(t.person, eq(t.person.id, t.guardianship.studentId))
    .where(eq(t.guardianship.guardianId, guardianId))
    .orderBy(asc(t.person.gradeLevel), asc(t.person.givenName));
  return rows.map((r) => r.person);
}

/** Sections with their teacher and student IDs, ordered by start time. */
async function sectionsWhere(db: SchoolDb, ids?: string[]): Promise<Section[]> {
  const rows = await db
    .select()
    .from(t.section)
    .where(ids ? inArray(t.section.id, ids) : undefined)
    .orderBy(asc(t.section.startsAt), asc(t.section.courseName));
  if (rows.length === 0) return [];
  const members = await db
    .select()
    .from(t.sectionMember)
    .where(
      inArray(
        t.sectionMember.sectionId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(t.sectionMember.personId));
  return rows.map((row) => {
    const of = (kind: "teacher" | "student") =>
      members.filter((m) => m.sectionId === row.id && m.kind === kind).map((m) => m.personId);
    return { ...row, teacherIds: of("teacher"), studentIds: of("student") };
  });
}

/** IDs of the sections a person is in, as teacher or student. */
async function sectionIdsOf(db: SchoolDb, personId: string, kind?: "teacher" | "student") {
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

/** Can this viewer see this student's classes? Billing can't (#26). */
async function assertCanSeeStudent(db: SchoolDb, viewing: PersonRow, studentId: string) {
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
  if (!ok) throw new ORPCError("FORBIDDEN");
}

/** The day the school is on, in its own time zone. */
const todayIn = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format();

async function schoolToday(db: SchoolDb) {
  const [school] = await db.select({ timeZone: t.school.timeZone }).from(t.school);
  if (!school) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "School not seeded." });
  return todayIn(school.timeZone);
}

/** Sections a substitute covers on this day (issue 121). */
async function coveredSectionIds(db: SchoolDb, teacherId: string, day: string) {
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

export const core = {
  me: os.core.me.handler(async ({ context }) => {
    const { db, schoolId } = context;
    const person = await viewer(context);
    const [row] = await db.select().from(t.school).where(eq(t.school.id, schoolId));
    if (!row) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "School not seeded." });
    const { billingTool, ...school } = row;
    const gradingPeriods = await db
      .select({
        id: t.gradingPeriod.id,
        name: t.gradingPeriod.name,
        startsOn: t.gradingPeriod.startsOn,
        endsOn: t.gradingPeriod.endsOn,
      })
      .from(t.gradingPeriod)
      .orderBy(asc(t.gradingPeriod.startsOn));
    const students = hasRole(person, "parent")
      ? await childrenOf(db, person.id)
      : hasRole(person, "student")
        ? [person]
        : [];
    return {
      person: toPerson(person),
      school: { ...school, ...(billingTool && { billingTool }), gradingPeriods },
      students: students.map(toPerson),
      today: todayIn(school.timeZone),
    };
  }),

  viewers: os.core.viewers.handler(async ({ context: { db } }) => {
    const rows = await db
      .select({ person: t.person })
      .from(t.devViewer)
      .innerJoin(t.person, eq(t.person.id, t.devViewer.personId))
      .orderBy(asc(t.devViewer.position));
    return rows.map((r) => toPerson(r.person));
  }),

  setLanguage: os.core.setLanguage.handler(async ({ context, input }) => {
    const person = await viewer(context);
    await context.db
      .update(t.person)
      .set({ language: input.language })
      .where(eq(t.person.id, person.id));
    return { ok: true };
  }),

  sections: os.core.sections.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    const { studentId } = input;
    if (studentId) {
      await assertCanSeeStudent(db, viewing, studentId);
      return sectionsWhere(db, await sectionIdsOf(db, studentId, "student"));
    }
    // Billing sees no class lists (docs/privacy.md).
    if (isAdmin(viewing, "office")) return sectionsWhere(db);
    const covered = hasRole(viewing, "teacher")
      ? await coveredSectionIds(db, viewing.id, await schoolToday(db))
      : [];
    return sectionsWhere(db, [...(await sectionIdsOf(db, viewing.id)), ...covered]);
  }),

  roster: os.core.roster.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    const [section] = await db
      .select({ id: t.section.id })
      .from(t.section)
      .where(eq(t.section.id, input.sectionId));
    if (!section) throw new ORPCError("NOT_FOUND");
    const today = await schoolToday(db);
    const teaches = (await sectionIdsOf(db, viewing.id, "teacher")).includes(section.id);
    const covers = (await coveredSectionIds(db, viewing.id, today)).includes(section.id);
    if (!teaches && !covers && !isAdmin(viewing, "office")) throw new ORPCError("FORBIDDEN");
    // The register: students enrolled today. Past students keep their results elsewhere.
    const rows = await db
      .select({ person: t.person })
      .from(t.sectionMember)
      .innerJoin(t.person, eq(t.person.id, t.sectionMember.personId))
      .where(
        and(
          eq(t.sectionMember.sectionId, section.id),
          eq(t.sectionMember.kind, "student"),
          or(isNull(t.sectionMember.startsOn), lte(t.sectionMember.startsOn, today)),
          or(isNull(t.sectionMember.endsOn), gte(t.sectionMember.endsOn, today)),
        ),
      );
    // Staff get only the flag; custody notes stay with the office (docs/privacy.md).
    const limited = new Set(
      (
        await db
          .select({ id: t.guardianship.studentId })
          .from(t.guardianship)
          .where(or(isNotNull(t.guardianship.custodyNote), eq(t.guardianship.canPickUp, false)))
      ).map((r) => r.id),
    );
    return rows
      .map((r) => ({
        ...toPerson(r.person),
        ...(limited.has(r.person.id) && { custody: "askOffice" as const }),
      }))
      .sort((a, b) => a.familyName.localeCompare(b.familyName));
  }),

  grantCover: os.core.grantCover.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const actor = await viewer(context);
    if (!isAdmin(actor, "office")) throw new ORPCError("FORBIDDEN");
    const [section] = await db
      .select({ id: t.section.id })
      .from(t.section)
      .where(eq(t.section.id, input.sectionId));
    if (!section) throw new ORPCError("NOT_FOUND");
    const [teacher] = await db.select().from(t.person).where(eq(t.person.id, input.teacherId));
    if (!teacher || !hasRole(teacher, "teacher"))
      throw new ORPCError("BAD_REQUEST", { message: "Cover goes to a teacher." });
    const grant = { id: crypto.randomUUID(), schoolId, ...input, grantedBy: actor.id };
    // shortcut: grant and audit entry aren't in one transaction; wrap them if record() learns to take a tx.
    await db.insert(t.coverGrant).values(grant);
    await audit.record(db, {
      schoolId,
      actorId: actor.id,
      action: "cover.granted",
      subjectId: teacher.id,
      sectionId: section.id,
      startsOn: input.startsOn,
      endsOn: input.endsOn,
    });
    return grant;
  }),
};
