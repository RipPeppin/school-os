// The legal daily register on PostgreSQL (issue 130, docs/features.md). Teachers and covering
// substitutes mark a class on the day they take it (sent later from the offline queue, it keeps that
// day); the first class to mark a student sets their daily row, which the
// office can correct on any day so far, with a reason and an audit entry. Absent and tardy marks
// tell the guardians who receive notices. A group that takes attendance (issue 511) keeps its own
// register, by `group_id`, apart from the daily one, and sends no notices.
import { ORPCError } from "@orpc/server";
import {
  meetsOn,
  periodOn,
  StudentGroup,
  TAKE_WINDOW_DAYS,
  TAKE_WINDOW_MESSAGE,
  type ErrorData,
  type AttendanceRecord,
  type AttendanceStatus,
  type PersonId,
  type SectionId,
} from "@school-os/contract";
import { and, asc, eq, gte, inArray, isNull, lte, sql, type SQL } from "drizzle-orm";
import { can, inForceOn, isOwnChild, mustExist, authed, type SignedIn } from "./access.ts";
import * as audit from "./audit.ts";
import { addDays, school } from "./clock.ts";
import { toPerson } from "./core.ts";
import { excluded, schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { settingsOf, toGroup } from "./groups.ts";
import { noticeText } from "./notice-text.ts";
import { studentsOn as enrolledOn } from "./core.ts";

const os = authed;
const m = t.attendanceMark;
type MarkRow = typeof m.$inferSelect;
type PersonRow = typeof t.person.$inferSelect;

const markId = (studentId: string, sectionOrGroupId: string | null, date: string) =>
  `${studentId}:${sectionOrGroupId ?? "day"}:${date}`;
/** The daily register's rows: neither a class's nor a group's. */
const daily = () => and(isNull(m.sectionId), isNull(m.groupId));
const toRecord = (row: MarkRow): AttendanceRecord => ({
  id: row.id,
  schoolId: row.schoolId,
  studentId: row.studentId,
  date: row.date,
  sectionId: row.sectionId,
  status: row.status,
  ...(row.reason !== null && { reason: row.reason }),
});

async function sectionOr404(db: SchoolDb, sectionId: SectionId) {
  const [section] = await db
    .select({ id: t.section.id })
    .from(t.section)
    .where(eq(t.section.id, sectionId));
  if (!section) throw new ORPCError("NOT_FOUND");
  return section;
}

/** A register's rows, saying which of them this viewer may not mark: their own child (issue 119). */
const entriesOf = (context: SignedIn, students: PersonRow[], marks: MarkRow[]) =>
  Promise.all(
    students.map(async (s) => ({
      student: toPerson(s),
      status: marks.find((x) => x.studentId === s.id)?.status ?? null,
      ...((await isOwnChild(context, s.id)) && { ownChild: true as const }),
    })),
  );

/** Students enrolled in the class on `day`, by family name. */
const studentsOn = async (db: SchoolDb, sectionId: SectionId, day: string) =>
  (await enrolledOn(db, sectionId, day)).sort((a, b) => a.familyName.localeCompare(b.familyName));

const codesOf = async (db: SchoolDb) => (await school(db)).attendanceCodes;

const alerting = (s: AttendanceStatus | undefined) => s === "absent" || s === "tardy";

/** Refuses a day outside the take window, a student marked twice, or a mark the school doesn't use. */
async function checkMarks(
  db: SchoolDb,
  today: string,
  day: string,
  entries: { studentId: PersonId; status: AttendanceStatus }[],
) {
  if (day > today || day < addDays(today, -TAKE_WINDOW_DAYS))
    throw new ORPCError("BAD_REQUEST", {
      message: TAKE_WINDOW_MESSAGE,
      data: { reason: "takeWindowClosed" } satisfies ErrorData,
    });
  if (new Set(entries.map((e) => e.studentId)).size !== entries.length)
    throw new ORPCError("BAD_REQUEST", { message: "Each student can have only one mark." });
  const codes = await codesOf(db);
  if (entries.some((e) => !codes.includes(e.status)))
    throw new ORPCError("BAD_REQUEST", { message: "The school doesn't use that mark." });
}

/**
 * A group's register, for the staff who run it (issue 511). Not found unless the school lets groups
 * take attendance and this group does; anyone else is refused either way.
 */
async function groupRegister(context: SignedIn, groupId: string) {
  const { db, schoolId } = context;
  const [row] = await db.select().from(t.studentGroup).where(eq(t.studentGroup.id, groupId));
  if (!row) throw new ORPCError("NOT_FOUND");
  const group = toGroup(row);
  can.takeGroupRegister(context.viewer, group);
  if (!group.takesAttendance || !(await settingsOf(db, schoolId)).attendance)
    throw new ORPCError("NOT_FOUND");
  return group;
}

/** A group's students, by family name. */
const groupStudents = async (db: SchoolDb, group: StudentGroup) =>
  group.studentIds.length
    ? (await db.select().from(t.person).where(inArray(t.person.id, group.studentIds))).sort(
        (a, b) => a.familyName.localeCompare(b.familyName),
      )
    : [];

/** Those of these students who are a child of one of these staff, as `can.markStudent` sees it. */
async function childrenAmong(db: SchoolDb, staffIds: PersonId[], studentIds: PersonId[]) {
  if (!staffIds.length || !studentIds.length) return [];
  const links = await db
    .select({
      staffId: t.guardianship.guardianId,
      studentId: t.guardianship.studentId,
      roles: t.person.roles,
    })
    .from(t.guardianship)
    .innerJoin(t.person, eq(t.person.id, t.guardianship.guardianId))
    .where(
      and(
        inArray(t.guardianship.guardianId, staffIds),
        inArray(t.guardianship.studentId, studentIds),
      ),
    );
  return links.filter((l) => l.roles.includes("parent"));
}

/**
 * The one meaning of a class register being taken on `day` (issues 764, 804): every student has a
 * mark in it, except the children of that class's teachers or substitutes, whom they may not mark.
 * For each of the classes `which` picks that has students: `taken`, and `ownChildren`, those
 * still unmarked who are left to the office.
 */
export async function registersOf(db: SchoolDb, day: string, which: SQL) {
  const enrolled = await db
    .select({ sectionId: t.section.id, studentId: t.sectionMember.personId, markId: m.id })
    .from(t.section)
    .innerJoin(
      t.sectionMember,
      and(
        eq(t.sectionMember.sectionId, t.section.id),
        eq(t.sectionMember.kind, "student"),
        inForceOn(t.sectionMember.startsOn, t.sectionMember.endsOn, day),
      ),
    )
    .leftJoin(
      m,
      and(
        eq(m.sectionId, t.section.id),
        eq(m.studentId, t.sectionMember.personId),
        eq(m.date, day),
      ),
    )
    .where(which);
  const unmarked = enrolled.filter((r) => r.markId === null);
  const sectionIds = [...new Set(unmarked.map((r) => r.sectionId))];
  const staff = sectionIds.length
    ? [
        ...(await db
          .select({ sectionId: t.sectionMember.sectionId, staffId: t.sectionMember.personId })
          .from(t.sectionMember)
          .where(
            and(
              inArray(t.sectionMember.sectionId, sectionIds),
              eq(t.sectionMember.kind, "teacher"),
              inForceOn(t.sectionMember.startsOn, t.sectionMember.endsOn, day),
            ),
          )),
        ...(await db
          .select({ sectionId: t.coverGrant.sectionId, staffId: t.coverGrant.teacherId })
          .from(t.coverGrant)
          .where(
            and(
              inArray(t.coverGrant.sectionId, sectionIds),
              inForceOn(t.coverGrant.startsOn, t.coverGrant.endsOn, day),
            ),
          )),
      ]
    : [];
  const links = await childrenAmong(
    db,
    staff.map((s) => s.staffId),
    unmarked.map((r) => r.studentId),
  );
  const own = (sectionId: SectionId, studentId: PersonId) =>
    links.some(
      (l) =>
        l.studentId === studentId &&
        staff.some((s) => s.sectionId === sectionId && s.staffId === l.staffId),
    );
  return new Map(
    [...new Set(enrolled.map((r) => r.sectionId))].map((id) => {
      const left = unmarked.filter((r) => r.sectionId === id);
      const ownChildren = left.filter((r) => own(id, r.studentId)).map((r) => r.studentId);
      return [id, { taken: ownChildren.length === left.length, ownChildren }] as const;
    }),
  );
}

/**
 * The class registers expected on `day`, how many aren't in (issue 764), and the children still
 * waiting for the office's mark in one that is. Only class registers fill the daily register
 * (`take`), so one is expected from each class that meets that weekday and has students, unless a
 * school-wide all-day holiday covers the day. A group's register never counts.
 */
async function registersOn(db: SchoolDb, day: string) {
  const holidays = await db
    .select({ audience: t.calendarEvent.audience })
    .from(t.calendarEvent)
    .where(
      and(
        eq(t.calendarEvent.kind, "holiday"),
        eq(t.calendarEvent.allDay, true),
        lte(t.calendarEvent.startsAt, `${day}T23:59:59`),
        gte(t.calendarEvent.endsAt, `${day}T00:00:00`),
      ),
    );
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
  const classes = holidays.some((h) => h.audience.scope === "school")
    ? []
    : [...(await registersOf(db, day, sql`${weekday} = any(${t.section.days})`))];
  const waiting = classes.flatMap(([sectionId, r]) =>
    r.taken ? r.ownChildren.map((studentId) => ({ sectionId, studentId })) : [],
  );
  const people = waiting.length
    ? await db
        .select()
        .from(t.person)
        .where(
          inArray(
            t.person.id,
            waiting.map((w) => w.studentId),
          ),
        )
    : [];
  const needsMark = waiting
    .map((w) => ({
      sectionId: w.sectionId,
      student: toPerson(mustExist(people.find((p) => p.id === w.studentId))),
    }))
    .sort((a, b) => a.student.familyName.localeCompare(b.student.familyName));
  return {
    registers: { expected: classes.length, missing: classes.filter(([, r]) => !r.taken).length },
    needsMark,
  };
}

/** The longest register export, so one request can't read every year at once. */
const REGISTER_MAX_DAYS = 366;

export const attendance = {
  forStudent: os.attendance.forStudent.handler(async ({ context, input }) => {
    const { db } = context;
    await can.seeStudent(context, input.studentId);
    const today = context.today;
    const periods = await db.select().from(t.gradingPeriod).orderBy(asc(t.gradingPeriod.startsOn));
    // This grading period only, as the contract says; the last year when today is in none.
    const from = periodOn(periods, today)?.startsOn ?? addDays(today, -365);
    const rows = await db
      .select()
      .from(m)
      .where(and(eq(m.studentId, input.studentId), daily(), gte(m.date, from)))
      .orderBy(asc(m.date));
    const records = rows.map(toRecord).reverse();
    const summary: Record<AttendanceStatus, number> = {
      present: 0,
      absent: 0,
      tardy: 0,
      excused: 0,
    };
    for (const r of records) summary[r.status]++;
    return { records, summary };
  }),

  sectionToday: os.attendance.sectionToday.handler(async ({ context, input }) => {
    const { db } = context;
    const section = await sectionOr404(db, input.sectionId);
    const today = context.today;
    await can.readRoster(context, section.id, today);
    const students = await studentsOn(db, section.id, today);
    const marks = await db
      .select()
      .from(m)
      .where(and(eq(m.sectionId, section.id), eq(m.date, today)));
    const state = await registersOf(db, today, eq(t.section.id, section.id));
    return {
      date: today,
      taken: state.get(section.id)?.taken ?? false,
      codes: await codesOf(db),
      entries: await entriesOf(context, students, marks),
    };
  }),

  /** Safe to resend (the offline queue may): marks replace themselves and alert only on a change. */
  take: os.attendance.take.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const section = await sectionOr404(db, input.sectionId);
    const today = context.today;
    // The day the teacher took it (the screen sends it), not the day it reached the server.
    const day = input.date;
    await checkMarks(db, today, day, input.entries);
    await can.takeRegister(context, section.id, day);
    const onRegister = new Set((await studentsOn(db, section.id, day)).map((s) => s.id));
    if (input.entries.some((e) => !onRegister.has(e.studentId))) throw new ORPCError("FORBIDDEN");
    await Promise.all(input.entries.map((e) => can.markStudent(context, e.studentId)));
    if (input.entries.length === 0) return { saved: 0 };

    const ids = input.entries.map((e) => e.studentId);
    const toAlert = await db.transaction(async (tx) => {
      // Saves of one register take turns (a double click), so the second sees the first's marks and
      // doesn't alert families again.
      await tx
        .select({ id: t.section.id })
        .from(t.section)
        .where(eq(t.section.id, section.id))
        .for("update");
      const before = await tx
        .select()
        .from(m)
        .where(and(inArray(m.studentId, ids), eq(m.date, day)));
      const marks = input.entries.map((e) => ({
        schoolId,
        studentId: e.studentId,
        date: day,
        status: e.status,
      }));
      // Two inserts for the whole class, however many students (issue 529).
      const status = { status: excluded(m.status) };
      await tx
        .insert(m)
        .values(
          marks.map((mark) => ({
            ...mark,
            id: markId(mark.studentId, section.id, day),
            sectionId: section.id,
          })),
        )
        .onConflictDoUpdate({ target: m.id, set: status });
      // The first class to mark a student sets the daily register and keeps it in step; another
      // class's mark and the office's word (no fromSectionId) stand.
      await tx
        .insert(m)
        .values(
          marks.map((mark) => ({
            ...mark,
            id: markId(mark.studentId, null, day),
            sectionId: null,
            fromSectionId: section.id,
          })),
        )
        .onConflictDoUpdate({
          target: m.id,
          set: status,
          setWhere: eq(m.fromSectionId, section.id),
        });
      return input.entries
        .filter((e) => {
          const old = before.find((r) => r.sectionId === section.id && r.studentId === e.studentId);
          return alerting(e.status) && old?.status !== e.status;
        })
        .map((e) => e.studentId);
    });
    if (toAlert.length > 0) {
      const people = await db.select().from(t.person).where(inArray(t.person.id, toAlert));
      // Each guardian who receives notices hears in their own language (issue 130).
      const guardians = await db
        .select({
          studentId: t.guardianship.studentId,
          id: t.person.id,
          language: t.person.language,
        })
        .from(t.guardianship)
        .innerJoin(t.person, eq(t.person.id, t.guardianship.guardianId))
        .where(
          and(
            inArray(t.guardianship.studentId, toAlert),
            eq(t.guardianship.receivesNotices, true),
            // A guardian who left the school hears nothing more from it (issue 537).
            eq(t.person.disabled, false),
          ),
        );
      for (const student of people) {
        const status = input.entries.find((e) => e.studentId === student.id)?.status;
        if (!status) continue;
        const { translations, ...en } = (status === "absent" ? noticeText.absent : noticeText.late)(
          student,
          day,
        );
        const text = { en, ar: translations.ar };
        for (const language of ["en", "ar"] as const) {
          const to = guardians
            .filter((g) => g.studentId === student.id && (g.language ?? "en") === language)
            .map((g) => g.id);
          // oxlint-disable-next-line no-await-in-loop -- notify only collects the notice in memory
          if (to.length > 0) await context.notify?.({ ...text[language], people: to });
        }
      }
    }
    return { saved: input.entries.length };
  }),

  absencesToday: os.attendance.absencesToday.handler(async ({ context }) => {
    const { db } = context;
    can.keepRegister(context.viewer);
    const today = context.today;
    // Class marks too: a student present first period can be marked absent later. Not groups'.
    const rows = await db
      .select({ mark: m, person: t.person })
      .from(m)
      .innerJoin(t.person, eq(t.person.id, m.studentId))
      .where(and(eq(m.date, today), isNull(m.groupId)));
    // Unexcused absences only: late and excused students are in school or accounted for (issue 130).
    const away = rows.filter((r) => r.mark.sectionId === null && r.mark.status === "absent");
    const listed = new Set(away.map((r) => r.person.id));
    const otherAway = new Set(
      rows
        .filter((r) => r.mark.status === "absent" || r.mark.status === "excused")
        .map((r) => r.person.id)
        .filter((id) => !listed.has(id)),
    ).size;
    const links = away.length
      ? await db
          .select({ studentId: t.guardianship.studentId, person: t.person })
          .from(t.guardianship)
          .innerJoin(t.person, eq(t.person.id, t.guardianship.guardianId))
          .where(
            and(
              inArray(
                t.guardianship.studentId,
                away.map((r) => r.person.id),
              ),
              // The office never calls a guardian who has left the school (issue 537).
              eq(t.person.disabled, false),
            ),
          )
      : [];
    const absences = away
      .map((r) => ({
        record: toRecord(r.mark),
        student: toPerson(r.person),
        guardians: links.filter((l) => l.studentId === r.person.id).map((l) => toPerson(l.person)),
      }))
      .sort(
        (a, b) =>
          Number(Boolean(a.record.reason)) - Number(Boolean(b.record.reason)) ||
          a.student.familyName.localeCompare(b.student.familyName),
      );
    return { absences, ...(await registersOn(db, today)), otherAway };
  }),

  correct: os.attendance.correct.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const actor = context.viewer;
    can.keepRegister(actor);
    await can.markStudent(context, input.studentId);
    if (input.date > context.today)
      throw new ORPCError("BAD_REQUEST", { message: "That day hasn't happened yet." });
    const [student] = await db
      .select({ id: t.person.id })
      .from(t.person)
      .where(eq(t.person.id, input.studentId));
    if (!student) throw new ORPCError("BAD_REQUEST", { message: "No such student." });
    if (input.sectionId) {
      const [section] = await db
        .select({ id: t.section.id })
        .from(t.section)
        .where(eq(t.section.id, input.sectionId));
      if (!section) throw new ORPCError("BAD_REQUEST", { message: "No such class." });
    }
    const id = markId(input.studentId, input.sectionId, input.date);
    return audit.change(db, async (tx) => {
      // Corrections of one mark take turns, even before its row exists, so `before` is never stale.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`);
      const [old] = await tx.select().from(m).where(eq(m.id, id));
      const values = {
        id,
        schoolId,
        studentId: input.studentId,
        sectionId: input.sectionId,
        date: input.date,
        status: input.status,
        reason: input.reason,
        fromSectionId: null,
      };
      const [row] = await tx
        .insert(m)
        .values(values)
        .onConflictDoUpdate({
          target: m.id,
          set: { status: input.status, reason: input.reason, fromSectionId: null },
        })
        .returning();
      return {
        result: toRecord(mustExist(row)),
        audit: {
          schoolId,
          actorId: actor.id,
          action: "attendance.changed",
          subjectId: input.studentId,
          date: input.date,
          sectionId: input.sectionId,
          before: old?.status ?? null,
          after: input.status,
          reason: input.reason,
        },
      };
    });
  }),

  register: os.attendance.register.handler(async ({ context, input }) => {
    const { db } = context;
    can.keepRegister(context.viewer);
    if (input.from > input.to || input.to > addDays(input.from, REGISTER_MAX_DAYS - 1))
      throw new ORPCError("BAD_REQUEST", {
        message: `Pick up to ${REGISTER_MAX_DAYS} days, the first day before the last.`,
      });
    const rows = await db
      .select({ mark: m, person: t.person })
      .from(m)
      .innerJoin(t.person, eq(t.person.id, m.studentId))
      .where(and(daily(), gte(m.date, input.from), lte(m.date, input.to)))
      .orderBy(asc(m.date), asc(t.person.familyName), asc(t.person.givenName));
    return rows.map((r) => ({ record: toRecord(r.mark), student: toPerson(r.person) }));
  }),

  groupToday: os.attendance.groupToday.handler(async ({ context, input }) => {
    const { db, today } = context;
    const group = await groupRegister(context, input.groupId);
    const marks = await db
      .select()
      .from(m)
      .where(and(eq(m.groupId, group.id), eq(m.date, today)));
    const students = await groupStudents(db, group);
    // Taken as a class register is: every student marked, bar the own children of those who run it.
    const unmarked = students.filter((s) => !marks.some((x) => x.studentId === s.id));
    const own = await childrenAmong(
      db,
      [group.ownerId, ...group.staffIds],
      unmarked.map((s) => s.id),
    );
    return {
      date: today,
      name: group.name,
      meets: meetsOn(group.schedule, today),
      taken: students.length > 0 && unmarked.every((s) => own.some((o) => o.studentId === s.id)),
      codes: await codesOf(db),
      entries: await entriesOf(context, students, marks),
    };
  }),

  /** Safe to resend, as take is: a mark replaces itself. */
  takeGroup: os.attendance.takeGroup.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const group = await groupRegister(context, input.groupId);
    const day = input.date;
    await checkMarks(db, context.today, day, input.entries);
    if (!meetsOn(group.schedule, day))
      throw new ORPCError("BAD_REQUEST", { message: "The group doesn't meet that day." });
    if (input.entries.some((e) => !group.studentIds.includes(e.studentId)))
      throw new ORPCError("FORBIDDEN");
    await Promise.all(input.entries.map((e) => can.markStudent(context, e.studentId)));
    if (input.entries.length === 0) return { saved: 0 };
    // One statement, so the marks save together.
    await db
      .insert(m)
      .values(
        input.entries.map((e) => ({
          id: markId(e.studentId, group.id, day),
          schoolId,
          studentId: e.studentId,
          date: day,
          status: e.status,
          sectionId: null,
          groupId: group.id,
        })),
      )
      .onConflictDoUpdate({ target: m.id, set: { status: excluded(m.status) } });
    return { saved: input.entries.length };
  }),
};
