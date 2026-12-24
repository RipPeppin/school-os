// The office's Students list and each student's page (issue 946). Only those who manage people.
import { ORPCError } from "@orpc/server";
import { holds, type PersonId, searchKey } from "@school-os/contract";
import { and, arrayContains, asc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { authed, can, isAtSchool, lastDayOf, sectionIdsOf } from "./access.ts";
import { peopleById, sectionsWhere } from "./core.ts";
import { schoolSchema as t } from "./db/index.ts";
import { recipients } from "./messaging.ts";
import { approved, personNameMatches } from "./search-names.ts";

const os = authed;
type PersonRow = typeof t.person.$inferSelect;

const name = (p: PersonRow) => ({
  id: p.id,
  givenName: p.givenName,
  familyName: p.familyName,
  ...(p.arabicName && { arabicName: p.arabicName }),
});

const summary = (p: PersonRow, today: string) => {
  const here = isAtSchool(p, today);
  // An account disabled before its leaving date left on a day nobody recorded: give no date.
  const lastDay = p.leftOn && (here || p.leftOn <= today) ? lastDayOf(p.leftOn) : undefined;
  return {
    ...name(p),
    ...(p.gradeLevel !== null && { gradeLevel: p.gradeLevel }),
    ...(!here && { left: true as const }),
    ...(lastDay && { lastDay }),
  };
};

const isStudent = arrayContains(t.person.roles, ["student"]);
const byName = [asc(t.person.familyName), asc(t.person.givenName), asc(t.person.id)];

function groupBy<T>(rows: T[], keyOf: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return groups;
}

export const students = {
  list: os.students.list.handler(async ({ context, input }) => {
    const { db, today } = context;
    can.manageStudents(context.viewer);
    // Punctuation alone has nothing to match.
    const text = searchKey(input.query ?? "") ? (input.query ?? "").trim() : "";
    const guardian = alias(t.person, "guardian");
    const nicknamed = text
      ? (await approved(context, { text, intent: "find" }, true)).ids("person")
      : [];
    const rows = await db
      .select()
      .from(t.person)
      .where(
        and(
          isStudent,
          text
            ? or(
                personNameMatches(t.person, text, true).where,
                inArray(sql`${t.person.id}`, nicknamed),
                inArray(
                  t.person.id,
                  db
                    .select({ id: t.guardianship.studentId })
                    .from(t.guardianship)
                    .innerJoin(guardian, eq(guardian.id, t.guardianship.guardianId))
                    .where(personNameMatches(guardian, text, true).where),
                ),
              )
            : undefined,
        ),
      )
      .orderBy(...byName);
    const links = rows.length
      ? await db
          .select({ studentId: t.guardianship.studentId, person: t.person })
          .from(t.guardianship)
          .innerJoin(t.person, eq(t.person.id, t.guardianship.guardianId))
          .where(
            inArray(
              t.guardianship.studentId,
              rows.map((r) => r.id),
            ),
          )
          .orderBy(...byName)
      : [];
    const parents = groupBy(links, (l) => l.studentId);
    return rows.map((r) => ({
      ...summary(r, today),
      parents: (parents.get(r.id) ?? []).map((l) => name(l.person)),
    }));
  }),

  get: os.students.get.handler(async ({ context, input }) => {
    const { db, today, viewer } = context;
    can.manageStudents(viewer);
    const id: PersonId = input.studentId;
    const [student] = await db
      .select()
      .from(t.person)
      .where(and(eq(t.person.id, id), isStudent));
    if (!student) throw new ORPCError("NOT_FOUND");
    const here = isAtSchool(student, today);

    const links = await db
      .select({ separate: t.guardianship.separateHousehold, person: t.person })
      .from(t.guardianship)
      .innerJoin(t.person, eq(t.person.id, t.guardianship.guardianId))
      .where(eq(t.guardianship.studentId, id))
      .orderBy(...byName);
    const guardianIds = links.map((l) => l.person.id);
    const studentFamilies = db
      .select({ id: t.familyMember.familyId })
      .from(t.familyMember)
      .where(and(eq(t.familyMember.personId, id), eq(t.familyMember.kind, "student")));
    const members = await db
      .select()
      .from(t.familyMember)
      .where(
        and(eq(t.familyMember.kind, "guardian"), inArray(t.familyMember.familyId, studentFamilies)),
      );
    // A parent marked as living apart is always alone, whatever the family records say.
    const households = groupBy(links, (l) =>
      l.separate
        ? l.person.id
        : (members.find((m) => m.personId === l.person.id)?.familyId ?? l.person.id),
    );
    // Contacts go to those who see them today, on the office's absence list, and only while both
    // are at the school: a former student keeps only permanent-record fields (docs/privacy.md).
    const contacts = here && holds(viewer, "keepRegister");

    const siblings = guardianIds.length
      ? await db
          .select()
          .from(t.person)
          .where(
            and(
              isStudent,
              ne(t.person.id, id),
              inArray(
                t.person.id,
                db
                  .select({ id: t.guardianship.studentId })
                  .from(t.guardianship)
                  .where(inArray(t.guardianship.guardianId, guardianIds)),
              ),
            ),
          )
          .orderBy(asc(t.person.gradeLevel), ...byName)
      : [];

    // Every class they were ever in: `recipients` keeps those still open to the viewer (issue 947).
    const everIn = await sectionIdsOf(db, id, "student");
    const about = summary(student, today);
    const day = (!here && about.lastDay) || today;
    // The classes they had that day, left or disabled since or not (issue 947).
    const sections = everIn.length
      ? (await sectionsWhere(db, everIn, day, true)).filter((s) => s.studentIds.includes(id))
      : [];
    const teachers = await peopleById(
      db,
      sections.flatMap((s) => s.teacherIds),
    );
    // Exactly who the New message screen offers, so the button never leads to a dead end.
    const writable = await recipients(db, viewer, today, everIn);
    const messageSectionId = writable.find((r) => r.students.some((s) => s.student.id === id))
      ?.section.id;

    return {
      ...about,
      households: [...households.values()].map((household) =>
        household.map(({ person }) => ({
          ...name(person),
          ...(contacts &&
            !person.disabled && {
              ...(person.phone && { phone: person.phone }),
              ...(person.email && { email: person.email }),
            }),
        })),
      ),
      siblings: siblings.filter((s) => isAtSchool(s, today)).map((s) => summary(s, today)),
      classes: sections.map((s) => ({
        id: s.id,
        courseName: s.courseName,
        teachers: s.teacherIds.flatMap((teacher) => {
          const row = teachers.get(teacher);
          return row ? [name(row)] : [];
        }),
      })),
      ...(messageSectionId && { messageSectionId }),
    };
  }),
};
