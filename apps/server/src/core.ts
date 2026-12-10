// Core procedures the server serves so far: who is signed in, View as, and classes with their rosters.
// The access rules match packages/fake-data (ADR 0007, docs/privacy.md).
import { implement, ORPCError } from "@orpc/server";
import { hasRole } from "@school-os/contract";
import { contract, Person, type Section } from "@school-os/contract";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import {
  type Context,
  can,
  childrenOf,
  coveredSectionIds,
  schoolToday,
  sectionIdsOf,
  todayIn,
  viewer,
} from "./access.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import * as audit from "./audit.ts";

export type { Context };

const os = implement(contract).$context<Context>();

type PersonRow = typeof t.person.$inferSelect;
// The contract's optional fields are absent, never null.
const toPerson = (row: PersonRow) =>
  Person.parse(Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null)));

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
      await can.seeStudent(db, viewing, studentId);
      return sectionsWhere(db, await sectionIdsOf(db, studentId, "student"));
    }
    // Billing sees no class lists (docs/privacy.md).
    if (can.seeAllSections(viewing)) return sectionsWhere(db);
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
    await can.readRoster(db, viewing, section.id, today);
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
    can.grantCover(actor);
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
