// Assignments (issue 128): teachers set work, students hand it in, teachers grade it on one screen.
// Each assignment is a gradebook line item and its grades are the gradebook's results (ADR 0005).
// The access rules match packages/fake-data (docs/privacy.md).
import { implement, ORPCError } from "@orpc/server";
import {
  type Assignment,
  contract,
  hasRole,
  heldResult,
  LineItem,
  Person,
  type Result,
  type Submission,
} from "@school-os/contract";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { type Context, can, inForceOn, schoolToday, viewer } from "./access.ts";
import * as audit from "./audit.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = implement(contract).$context<Context>();

// The contract's optional fields are absent, never null.
export const present = (row: object) =>
  Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null));

type LineItemRow = typeof t.lineItem.$inferSelect;
const toAssignment = ({ attachments, submission, posted, ...li }: LineItemRow): Assignment => ({
  lineItem: LineItem.parse(present(li)),
  attachments,
  submission,
  posted,
});
export const toResult = ({ comment, ...r }: typeof t.result.$inferSelect): Result => ({
  ...r,
  ...(comment !== null && { comment }),
});
const toSubmission = ({ schoolId: _s, ...s }: typeof t.submission.$inferSelect): Submission => s;

/** The school's wall-clock time, written like the contract's times ("2026-12-09T08:30:00"). */
export async function schoolNow(db: SchoolDb) {
  const [school] = await db.select({ timeZone: t.school.timeZone }).from(t.school);
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: school!.timeZone,
    dateStyle: "short",
    timeStyle: "medium",
  })
    .format()
    .replace(" ", "T");
}

export async function lineItemFor(db: SchoolDb, id: string) {
  const [row] = await db.select().from(t.lineItem).where(eq(t.lineItem.id, id));
  if (!row) throw new ORPCError("NOT_FOUND");
  return row;
}

export async function sectionOf(db: SchoolDb, id: string) {
  const [row] = await db.select().from(t.section).where(eq(t.section.id, id));
  if (!row) throw new ORPCError("NOT_FOUND");
  const members = await db.select().from(t.sectionMember).where(eq(t.sectionMember.sectionId, id));
  const of = (kind: "teacher" | "student") =>
    members.filter((m) => m.kind === kind).map((m) => m.personId);
  return { ...row, teacherIds: of("teacher"), studentIds: of("student") };
}

export const isStudentOf = async (db: SchoolDb, sectionId: string, studentId: string) =>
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

export async function resultOf(db: SchoolDb, lineItemId: string, studentId: string) {
  const [row] = await db
    .select()
    .from(t.result)
    .where(and(eq(t.result.lineItemId, lineItemId), eq(t.result.studentId, studentId)));
  return row ? toResult(row) : null;
}

async function submissionOf(db: SchoolDb, lineItemId: string, studentId: string) {
  const [row] = await db
    .select()
    .from(t.submission)
    .where(and(eq(t.submission.lineItemId, lineItemId), eq(t.submission.studentId, studentId)));
  return row ? toSubmission(row) : null;
}

const turnedIn = ["submitted", "graded", "late"] as const;

/**
 * Write one student's result: the class's teachers and the Principal, never on their own child.
 * A changed score is audit-logged in the same transaction (issue 129).
 */
export async function saveResult(
  context: Context,
  input: {
    lineItemId: string;
    studentId: string;
    score: number | null;
    status?: Result["status"] | undefined;
    comment?: string | undefined;
  },
) {
  const { db, schoolId } = context;
  const viewing = await viewer(context);
  const row = await lineItemFor(db, input.lineItemId);
  await can.gradeWork(db, viewing, row.sectionId, input.studentId);
  if (!(await isStudentOf(db, row.sectionId, input.studentId))) throw new ORPCError("NOT_FOUND");
  const before = await resultOf(db, row.id, input.studentId);
  const status =
    input.status ?? (input.score === null ? (before?.status ?? "notSubmitted") : "graded");
  const gradedAt =
    input.score !== null || input.status ? await schoolNow(db) : (before?.gradedAt ?? null);
  const comment = input.comment === undefined ? (before?.comment ?? null) : input.comment || null;
  const values = { score: input.score, status, gradedAt, comment };
  return db.transaction(async (tx) => {
    const [r] = await tx
      .insert(t.result)
      .values({
        id: `${row.id}-${input.studentId}`,
        schoolId,
        lineItemId: row.id,
        studentId: input.studentId,
        submittedAt: null,
        ...values,
      })
      .onConflictDoUpdate({ target: [t.result.lineItemId, t.result.studentId], set: values })
      .returning();
    const was = before?.score ?? null;
    if (was !== input.score)
      await audit.record(tx, {
        schoolId,
        actorId: viewing.id,
        subjectId: input.studentId,
        action: "grade.changed",
        assignmentId: row.id,
        before: was,
        after: input.score,
      });
    return toResult(r!);
  });
}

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
    const [category] = await db
      .select()
      .from(t.category)
      .where(and(eq(t.category.id, input.categoryId), eq(t.category.sectionId, input.sectionId)));
    if (!category)
      throw new ORPCError("BAD_REQUEST", { message: "Pick one of the class's categories." });
    const due = input.dueAt.slice(0, 10);
    const periods = await db.select().from(t.gradingPeriod).orderBy(asc(t.gradingPeriod.startsOn));
    const period = periods.find((p) => p.startsOn <= due && due <= p.endsOn) ?? periods.at(-1);
    if (!period) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "No grading periods." });
    const { id, description, ...fields } = input;
    const values = {
      ...fields,
      description: description || null,
      gradingPeriodId: period.id,
    };
    if (id) {
      const existing = await lineItemFor(db, id);
      if (existing.sectionId !== input.sectionId) throw new ORPCError("NOT_FOUND");
      const [row] = await db
        .update(t.lineItem)
        .set(values)
        .where(eq(t.lineItem.id, id))
        .returning();
      return toAssignment(row!);
    }
    const [row] = await db
      .insert(t.lineItem)
      .values({
        ...values,
        id: `assignment-${crypto.randomUUID()}`,
        schoolId,
        assignedAt: await schoolNow(db),
        source: "assignments",
        // New work starts held, so the teacher posts scores when the whole class is graded.
        posted: false,
      })
      .returning();
    return toAssignment(row!);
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
    const status = submittedAt > row.dueAt ? ("late" as const) : ("submitted" as const);
    const result = await db.transaction(async (tx) => {
      await tx
        .insert(t.submission)
        .values(submission)
        .onConflictDoUpdate({
          target: [t.submission.lineItemId, t.submission.studentId],
          set: { text: input.text, attachments: input.attachments, submittedAt },
        });
      const [r] = await tx
        .insert(t.result)
        .values({
          id: `${row.id}-${viewing.id}`,
          schoolId,
          lineItemId: row.id,
          studentId: viewing.id,
          status,
          score: null,
          submittedAt,
          gradedAt: null,
        })
        .onConflictDoUpdate({
          target: [t.result.lineItemId, t.result.studentId],
          // Graded or excused work keeps its status when the student hands in again.
          set: {
            submittedAt,
            status: sql`case when ${t.result.status} in ('graded', 'excused') then ${t.result.status} else ${status} end`,
          },
        })
        .returning();
      return toResult(r!);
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

  grade: os.assignments.grade.handler(async ({ context, input }) =>
    saveResult(context, { lineItemId: input.assignmentId, ...input }),
  ),

  setPosted: os.assignments.setPosted.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    const row = await lineItemFor(db, input.assignmentId);
    await can.gradeWork(db, viewing, row.sectionId);
    const [updated] = await db
      .update(t.lineItem)
      .set({ posted: input.posted })
      .where(eq(t.lineItem.id, row.id))
      .returning();
    return toAssignment(updated!);
  }),
};

/**
 * May this person download this stored file? Only when a record links it: an assignment's file for
 * people who may read the class's work or are its students (or their guardians), a submission's
 * file for people who may see that student's work and the class's teachers.
 */
export async function canReadFile(db: SchoolDb, personId: string, key: string) {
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
