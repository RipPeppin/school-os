// Assignments (issue 128): teachers set work, students hand it in, teachers grade it on one screen.
// Each assignment is a gradebook line item and its grades are the gradebook's results (ADR 0005).
// The access rules match packages/fake-data (docs/privacy.md).
// Line items, results and categories belong to the gradebook (ADR 0005): every write goes through
// gradebook.ts. shortcut: list, queue, todo and toGrade still read those tables directly and both
// modules share one schema; move the reads behind gradebook.ts and split schemas when it pays.
import { implement, ORPCError } from "@orpc/server";
import {
  type Assignment,
  contract,
  hasRole,
  heldResult,
  Person,
  type PersonId,
  type Submission,
} from "@school-os/contract";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  type Context,
  can,
  inForceOn,
  isStudentOf,
  present,
  schoolNow,
  sectionOf,
  schoolToday,
  sectionIdsOf,
  viewer,
} from "./access.ts";
import {
  lineItemFor,
  recordHandIn,
  resultOf,
  saveLineItem,
  setLineItemPosted,
  toLineItem,
  toResult,
  writeResult,
} from "./gradebook.ts";
import { sectionsWhere } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = implement(contract).$context<Context>();

type LineItemRow = typeof t.lineItem.$inferSelect;
export const toAssignment = ({
  attachments,
  submission,
  posted,
  ...li
}: LineItemRow): Assignment => ({
  lineItem: toLineItem(li),
  attachments,
  submission,
  posted,
});
const toSubmission = ({ schoolId: _s, ...s }: typeof t.submission.$inferSelect): Submission => s;

async function submissionOf(db: SchoolDb, lineItemId: string, studentId: PersonId) {
  const [row] = await db
    .select()
    .from(t.submission)
    .where(and(eq(t.submission.lineItemId, lineItemId), eq(t.submission.studentId, studentId)));
  return row ? toSubmission(row) : null;
}

const turnedIn = ["submitted", "graded", "late"] as const;

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const assignments = {
  list: os.assignments.list.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    await sectionOf(db, input.sectionId);
    await can.readWork(db, viewing, input.sectionId);
    const today = await schoolToday(db);
    const [categories, items, [students], counts] = await Promise.all([
      db.select().from(t.category).where(eq(t.category.sectionId, input.sectionId)),
      db
        .select()
        .from(t.lineItem)
        .where(eq(t.lineItem.sectionId, input.sectionId))
        .orderBy(desc(t.lineItem.dueAt)),
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(t.sectionMember)
        .where(
          and(
            eq(t.sectionMember.sectionId, input.sectionId),
            eq(t.sectionMember.kind, "student"),
            inForceOn(t.sectionMember.startsOn, t.sectionMember.endsOn, today),
          ),
        ),
      db
        .select({ id: t.result.lineItemId, n: sql<number>`count(*)::int` })
        .from(t.result)
        .innerJoin(t.lineItem, eq(t.lineItem.id, t.result.lineItemId))
        .where(
          and(eq(t.lineItem.sectionId, input.sectionId), inArray(t.result.status, [...turnedIn])),
        )
        .groupBy(t.result.lineItemId),
    ]);
    const done = new Map(counts.map((c) => [c.id, c.n]));
    return {
      categories,
      students: students?.n ?? 0,
      assignments: items.map((row) => ({
        assignment: toAssignment(row),
        turnedIn: done.get(row.id) ?? 0,
      })),
    };
  }),

  get: os.assignments.get.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    const row = await lineItemFor(db, input.assignmentId);
    const section = await sectionOf(db, row.sectionId);
    const assignment = toAssignment(row);
    const studentId = input.studentId ?? (hasRole(viewing, "student") ? viewing.id : undefined);
    if (!studentId) {
      await can.readWork(db, viewing, section.id);
      return { assignment, section, submission: null, result: null };
    }
    await can.seeStudentWork(db, viewing, studentId);
    if (!(await isStudentOf(db, section.id, studentId))) throw new ORPCError("NOT_FOUND");
    const result = await resultOf(db, row.id, studentId);
    const staff = hasRole(viewing, "teacher") || hasRole(viewing, "admin");
    return {
      assignment,
      section,
      submission: await submissionOf(db, row.id, studentId),
      // Staff see held scores; students and parents only once posted.
      result: result && !staff && !assignment.posted ? heldResult(result) : result,
    };
  }),

  save: os.assignments.save.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const viewing = await viewer(context);
    await sectionOf(db, input.sectionId);
    await can.gradeWork(db, viewing, input.sectionId);
    const { description, ...fields } = input;
    const row = await saveLineItem(
      db,
      schoolId,
      { ...fields, description: description || null },
      // New work starts held, so the teacher posts scores when the whole class is graded.
      { assignedAt: await schoolNow(db), source: "assignments", posted: false },
    );
    return toAssignment(row);
  }),

  submit: os.assignments.submit.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const viewing = await viewer(context);
    const row = await lineItemFor(db, input.assignmentId);
    if (!hasRole(viewing, "student") || !(await isStudentOf(db, row.sectionId, viewing.id)))
      throw new ORPCError("FORBIDDEN");
    if (row.submission !== "online")
      throw new ORPCError("BAD_REQUEST", { message: "This work is not handed in online." });
    const submittedAt = await schoolNow(db);
    const submission = {
      schoolId,
      lineItemId: row.id,
      studentId: viewing.id,
      text: input.text,
      attachments: input.attachments,
      submittedAt,
    };
    const result = await db.transaction(async (tx) => {
      await tx
        .insert(t.submission)
        .values(submission)
        .onConflictDoUpdate({
          target: [t.submission.lineItemId, t.submission.studentId],
          set: { text: input.text, attachments: input.attachments, submittedAt },
        });
      return recordHandIn(tx, {
        schoolId,
        lineItemId: row.id,
        studentId: viewing.id,
        submittedAt,
        late: submittedAt > row.dueAt,
      });
    });
    return {
      submission: toSubmission(submission),
      result: row.posted ? result : heldResult(result),
    };
  }),

  queue: os.assignments.queue.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    const row = await lineItemFor(db, input.assignmentId);
    await can.readWork(db, viewing, row.sectionId);
    const section = await sectionOf(db, row.sectionId);
    const today = await schoolToday(db);
    const students = await db
      .select({ person: t.person })
      .from(t.sectionMember)
      .innerJoin(t.person, eq(t.person.id, t.sectionMember.personId))
      .where(
        and(
          eq(t.sectionMember.sectionId, section.id),
          eq(t.sectionMember.kind, "student"),
          inForceOn(t.sectionMember.startsOn, t.sectionMember.endsOn, today),
        ),
      );
    const [results, submissions] = await Promise.all([
      db.select().from(t.result).where(eq(t.result.lineItemId, row.id)),
      db.select().from(t.submission).where(eq(t.submission.lineItemId, row.id)),
    ]);
    const entries = students
      .map((s) => Person.parse(present(s.person)))
      .sort((a, b) => a.familyName.localeCompare(b.familyName))
      .map((student) => {
        const r = results.find((x) => x.studentId === student.id);
        const s = submissions.find((x) => x.studentId === student.id);
        return {
          student,
          result: r ? toResult(r) : null,
          submission: s ? toSubmission(s) : null,
        };
      });
    return { assignment: toAssignment(row), section, entries };
  }),

  grade: os.assignments.grade.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const viewing = await viewer(context);
    const row = await lineItemFor(db, input.assignmentId);
    await can.gradeWork(db, viewing, row.sectionId, input.studentId);
    if (!(await isStudentOf(db, row.sectionId, input.studentId))) throw new ORPCError("NOT_FOUND");
    const before = await resultOf(db, row.id, input.studentId);
    const status =
      input.status ?? (input.score === null ? (before?.status ?? "notSubmitted") : "graded");
    const gradedAt =
      input.score !== null || input.status ? await schoolNow(db) : (before?.gradedAt ?? null);
    const comment = input.comment === undefined ? (before?.comment ?? null) : input.comment || null;
    return writeResult(db, {
      schoolId,
      actorId: viewing.id,
      lineItemId: row.id,
      studentId: input.studentId,
      before,
      values: { score: input.score, status, gradedAt, comment },
    });
  }),

  todo: os.assignments.todo.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    await can.seeStudentWork(db, viewing, input.studentId);
    const today = await schoolToday(db);
    const horizon = addDays(today, 14);
    const rows = await db
      .select({ result: t.result, item: t.lineItem })
      .from(t.result)
      .innerJoin(t.lineItem, eq(t.lineItem.id, t.result.lineItemId))
      .where(eq(t.result.studentId, input.studentId));
    const staff = hasRole(viewing, "teacher") || hasRole(viewing, "admin");
    const items = rows
      .map(({ result: r, item }) => {
        const due = item.dueAt.slice(0, 10);
        const result = toResult(r);
        const done = result.status !== "notSubmitted" && result.status !== "missing";
        const state = done
          ? ("done" as const)
          : due < today
            ? ("overdue" as const)
            : due === today
              ? ("dueToday" as const)
              : ("upcoming" as const);
        // Students and parents see held scores only once posted.
        return { item, result: staff || item.posted ? result : heldResult(result), state, due };
      })
      // Overdue work only when marked missing; otherwise what is due in the next two weeks.
      .filter((x) =>
        x.state === "overdue" ? x.result.status === "missing" : x.due >= today && x.due <= horizon,
      )
      .sort(
        (a, b) => a.item.dueAt.localeCompare(b.item.dueAt) || a.item.id.localeCompare(b.item.id),
      );
    if (!items.length) return [];
    const sections = new Map(
      (await sectionsWhere(db, [...new Set(items.map((x) => x.item.sectionId))])).map((s) => [
        s.id,
        s,
      ]),
    );
    return items.flatMap(({ item, result, state }) => {
      const section = sections.get(item.sectionId);
      return section ? [{ lineItem: toAssignment(item).lineItem, section, result, state }] : [];
    });
  }),

  toGrade: os.assignments.toGrade.handler(async ({ context }) => {
    const { db } = context;
    const viewing = await viewer(context);
    const today = await schoolToday(db);
    const ids = await sectionIdsOf(db, viewing.id, "teacher", today);
    if (!ids.length) return [];
    const rows = await db
      .select({ item: t.lineItem, n: sql<number>`count(*)::int` })
      .from(t.lineItem)
      .innerJoin(t.result, eq(t.result.lineItemId, t.lineItem.id))
      .where(
        and(
          inArray(t.lineItem.sectionId, ids),
          eq(t.result.status, "submitted"),
          sql`left(${t.lineItem.dueAt}, 10) <= ${today}`,
        ),
      )
      .groupBy(t.lineItem.id);
    const sections = new Map((await sectionsWhere(db, ids)).map((s) => [s.id, s]));
    return rows
      .sort(
        (a, b) => a.item.dueAt.localeCompare(b.item.dueAt) || a.item.id.localeCompare(b.item.id),
      )
      .flatMap(({ item, n }) => {
        const section = sections.get(item.sectionId);
        return section ? [{ lineItem: toAssignment(item).lineItem, section, waiting: n }] : [];
      });
  }),

  setPosted: os.assignments.setPosted.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    const row = await lineItemFor(db, input.assignmentId);
    await can.gradeWork(db, viewing, row.sectionId);
    return toAssignment(await setLineItemPosted(db, row.id, input.posted));
  }),
};

/**
 * May this person download this stored file? Only when a record links it: an assignment's file for
 * people who may read the class's work or are its students (or their guardians), a submission's
 * file for people who may see that student's work and the class's teachers.
 */
export async function canReadFile(db: SchoolDb, personId: PersonId, key: string) {
  const [viewing] = await db.select().from(t.person).where(eq(t.person.id, personId));
  if (!viewing) return false;
  const linked = sql`@> ${JSON.stringify([{ key }])}::jsonb`;
  const ok = (p: Promise<unknown>) =>
    p.then(
      () => true,
      () => false,
    );
  const items = await db
    .select({ id: t.lineItem.id, sectionId: t.lineItem.sectionId })
    .from(t.lineItem)
    .where(sql`${t.lineItem.attachments} ${linked}`);
  for (const item of items) {
    if (await ok(can.readWork(db, viewing, item.sectionId))) return true;
    const students = await db
      .select({ id: t.sectionMember.personId })
      .from(t.sectionMember)
      .where(
        and(eq(t.sectionMember.sectionId, item.sectionId), eq(t.sectionMember.kind, "student")),
      );
    for (const s of students)
      if (
        (s.id === viewing.id || hasRole(viewing, "parent")) &&
        (await ok(can.seeStudentWork(db, viewing, s.id)))
      )
        return true;
  }
  const subs = await db
    .select({ studentId: t.submission.studentId, sectionId: t.lineItem.sectionId })
    .from(t.submission)
    .innerJoin(t.lineItem, eq(t.lineItem.id, t.submission.lineItemId))
    .where(sql`${t.submission.attachments} ${linked}`);
  const staff = hasRole(viewing, "teacher") || hasRole(viewing, "admin");
  for (const s of subs)
    if (
      // Staff only through the class; the student and their guardians through the student.
      (!staff && (await ok(can.seeStudentWork(db, viewing, s.studentId)))) ||
      (await ok(can.readWork(db, viewing, s.sectionId)))
    )
      return true;
  return false;
}
