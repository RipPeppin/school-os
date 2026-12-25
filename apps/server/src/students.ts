// The office's Students list and each student's page (issue 946). Only those who manage people.
import { ORPCError } from "@orpc/server";
import { holds, type PersonId, searchKey } from "@school-os/contract";
import {
  and,
  arrayContains,
  asc,
  eq,
  inArray,
  ne,
  or,
  sql,
  TransactionRollbackError,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  authed,
  can,
  isAtSchool,
  keepsStaffNews,
  lastDayOf,
  sectionIdsOf,
  type Context,
} from "./access.ts";
import { addDays, schoolToday } from "./clock.ts";
import { peopleById, sectionsWhere } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { changeLeaving } from "./leaving.ts";
import { homesIn, recipients } from "./messaging.ts";
import { setNoContact } from "./no-contact.ts";
import { approved, personNameMatches } from "./search-names.ts";

const os = authed;
type PersonRow = typeof t.person.$inferSelect;

const name = (p: PersonRow) => ({
  id: p.id,
  givenName: p.givenName,
  familyName: p.familyName,
  ...(p.arabicName && { arabicName: p.arabicName }),
  ...(p.arabicGivenName && { arabicGivenName: p.arabicGivenName }),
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

/**
 * Which of this student's parents stop getting news once they are gone, and which still do, for
 * other children who are still at the school on that day. Staff parents keep staff news, so are
 * not said to stop.
 */
async function families(db: SchoolDb, studentId: PersonId, day: string) {
  const g = t.guardianship;
  const parents = await db
    .select({ person: t.person })
    .from(g)
    .innerJoin(t.person, eq(t.person.id, g.guardianId))
    // Only those who get this child's notices can stop getting them.
    .where(
      and(eq(g.studentId, studentId), eq(g.receivesNotices, true), eq(t.person.disabled, false)),
    )
    .orderBy(...byName);
  const others = parents.length
    ? await db
        .select({ parentId: g.guardianId, child: t.person })
        .from(g)
        .innerJoin(t.person, eq(t.person.id, g.studentId))
        .where(
          and(
            isStudent,
            ne(t.person.id, studentId),
            eq(g.receivesNotices, true),
            inArray(
              g.guardianId,
              parents.map((p) => p.person.id),
            ),
          ),
        )
        .orderBy(asc(t.person.gradeLevel), ...byName)
    : [];
  const stops: ReturnType<typeof name>[] = [];
  const stays = new Map<
    string,
    { parents: ReturnType<typeof name>[]; children: ReturnType<typeof name>[] }
  >();
  for (const { person } of parents) {
    const children = others
      .filter((o) => o.parentId === person.id && isAtSchool(o.child, day))
      .map((o) => name(o.child));
    if (!children.length) {
      if (!keepsStaffNews(person)) stops.push(name(person));
      continue;
    }
    const key = children.map((c) => c.id).join();
    const group = stays.get(key) ?? { parents: [], children };
    group.parents.push(name(person));
    stays.set(key, group);
  }
  return { stops, stays: [...stays.values()] };
}

/** One change to a student's last day, its notices stored with it. */
async function save(
  context: Context & { db: SchoolDb },
  input: Parameters<typeof changeLeaving>[1],
) {
  return context.db.transaction(async (tx) => {
    const done = await changeLeaving(tx, input);
    if (!done) throw new ORPCError("NOT_FOUND");
    if (done === "changed") throw new ORPCError("CONFLICT");
    const { notices, ...result } = done;
    if (notices.length) await context.storeNotices?.(tx, notices);
    return result;
  });
}

function groupBy<T>(rows: T[], keyOf: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return groups;
}

export const students = {
  setNoContact,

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

  leavingPreview: os.students.leavingPreview.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    can.manageStudents(viewer);
    const { studentId } = input;
    const leftOn = addDays(input.lastDay, 1);
    // The save itself, then rolled back: what it says is what saving does.
    let done: Awaited<ReturnType<typeof changeLeaving>>;
    await db
      .transaction(async (tx) => {
        done = await changeLeaving(tx, { actorId: viewer.id, studentId, leftOn });
        tx.rollback();
      })
      .catch((error: unknown) => {
        if (!(error instanceof TransactionRollbackError)) throw error;
      });
    if (!done || done === "changed") throw new ORPCError("NOT_FOUND");
    const today = await schoolToday(db);
    const { cancelled, restored, lost, familyTold } = done;
    return {
      familyTold,
      ...(await families(db, studentId, leftOn > today ? leftOn : today)),
      cancelled,
      restored,
      lost,
    };
  }),

  setLeaving: os.students.setLeaving.handler(({ context, input }) => {
    can.manageStudents(context.viewer);
    const { studentId, lastDay, reason, seen } = input;
    return save(context, {
      actorId: context.viewer.id,
      studentId,
      leftOn: lastDay && addDays(lastDay, 1),
      reason,
      seen: seen && { leftOn: seen.lastDay && addDays(seen.lastDay, 1), reason: seen.reason },
    });
  }),

  undoLeaving: os.students.undoLeaving.handler(({ context, input }) => {
    can.manageStudents(context.viewer);
    return save(context, {
      actorId: context.viewer.id,
      studentId: input.studentId,
      undoOf: input.saveId,
    });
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
      .select({ noContact: t.noSchoolContact.reason, person: t.person })
      .from(t.guardianship)
      .innerJoin(t.person, eq(t.person.id, t.guardianship.guardianId))
      .leftJoin(
        t.noSchoolContact,
        and(
          eq(t.noSchoolContact.guardianId, t.guardianship.guardianId),
          eq(t.noSchoolContact.studentId, t.guardianship.studentId),
        ),
      )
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
    const homeOf = await homesIn(db, [...new Set(members.map((m) => m.familyId))]);
    const households = groupBy(links, (l) => {
      const family = members.find((m) => m.personId === l.person.id)?.familyId;
      return family === undefined ? l.person.id : homeOf(family, l.person.id);
    });
    const mayClose = await can.maySetNoContact(context, id);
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
    const messageSectionId = writable.find((r) =>
      r.students.some((s) => s.student.id === id && s.guardians.length > 0),
    )?.section.id;

    const [kept] = await db
      .select({ reason: t.studentLeaving.reason })
      .from(t.studentLeaving)
      .where(eq(t.studentLeaving.studentId, id));

    return {
      ...about,
      ...(student.leftOn && {
        leaving: {
          lastDay: lastDayOf(student.leftOn),
          ...(kept?.reason && { reason: kept.reason }),
        },
      }),
      ...(student.disabled && { locked: true as const }),
      households: [...households.values()].map((household) =>
        household.map(({ person, noContact }) => ({
          ...name(person),
          ...(mayClose && { noContact: noContact === null ? null : { reason: noContact } }),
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
