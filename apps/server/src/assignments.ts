// Assignments (issue 128): teachers set work, students hand it in, teachers grade it on one screen.
// Each assignment is a gradebook line item and its grades are the gradebook's results (ADR 0005):
// every write to those tables goes through gradebook.ts.
// shortcut: list and queue still read line_item/result directly and both modules share one schema;
// move them behind gradebook reads and split schemas when a second school module needs them.
// The access rules match packages/fake-data (docs/privacy.md).
import { implement, ORPCError } from "@orpc/server";
import {
  type Assignment,
  contract,
  hasRole,
  heldResult,
  LineItem,
  Person,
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
  schoolToday,
  sectionOf,
  viewer,
} from "./access.ts";
import {
  lineItemFor,
  recordHandIn,
  resultOf,
  saveLineItem,
  saveResult,
  setLineItemPosted,
  toResult,
} from "./gradebook.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = implement(contract).$context<Context>();

type LineItemRow = typeof t.lineItem.$inferSelect;
const toAssignment = ({ attachments, submission, posted, ...li }: LineItemRow): Assignment => ({
  lineItem: LineItem.parse(present(li)),
  attachments,
  submission,
  posted,
});
const toSubmission = ({ schoolId: _s, ...s }: typeof t.submission.$inferSelect): Submission => s;

async function submissionOf(db: SchoolDb, lineItemId: string, studentId: string) {
  const [row] = await db
    .select()
    .from(t.submission)
    .where(and(eq(t.submission.lineItemId, lineItemId), eq(t.submission.studentId, studentId)));
  return row ? toSubmission(row) : null;
}

const turnedIn = ["submitted", "graded", "late"] as const;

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

  grade: os.assignments.grade.handler(async ({ context, input }) =>
    saveResult(context, { lineItemId: input.assignmentId, ...input }),
  ),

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
