// Gradebook line items and results, shared by the assignments (issue 128) and gradebook (issue 129)
// procedures: each assignment is a line item and its grades are results (ADR 0005).
import { ORPCError } from "@orpc/server";
import {
  type Assignment,
  gradeChange,
  type GradeInput,
  LineItem,
  type PersonId,
  type Result,
  type SectionId,
  type Submission,
} from "@school-os/contract";
import { and, eq } from "drizzle-orm";
import { inForceOn, mustExist } from "./access.ts";
import * as audit from "./audit.ts";
import { schoolNow } from "./clock.ts";
import { present, sectionsWhere } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

type LineItemRow = typeof t.lineItem.$inferSelect;
export const toAssignment = ({
  attachments,
  submission,
  posted,
  ...li
}: LineItemRow): Assignment => ({
  lineItem: LineItem.parse(present(li)),
  attachments,
  submission,
  posted,
});
export const toResult = ({ comment, ...r }: typeof t.result.$inferSelect): Result => ({
  ...r,
  ...(comment !== null && { comment }),
});
export const toSubmission = ({
  schoolId: _s,
  ...s
}: typeof t.submission.$inferSelect): Submission => s;

export async function lineItemFor(db: SchoolDb, id: string) {
  const [row] = await db.select().from(t.lineItem).where(eq(t.lineItem.id, id));
  if (!row) throw new ORPCError("NOT_FOUND");
  return row;
}

export async function sectionOf(db: SchoolDb, id: SectionId) {
  const [section] = await sectionsWhere(db, [id]);
  if (!section) throw new ORPCError("NOT_FOUND");
  return section;
}

/** Was the student ever in the class? Past students keep their results. */
export const wasStudentOf = async (db: SchoolDb, sectionId: SectionId, studentId: PersonId) =>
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
      .limit(1)
  ).length > 0;

/** Students enrolled in the class on `day`. */
export async function studentsOn(db: SchoolDb, sectionId: SectionId, day: string) {
  const rows = await db
    .select({ person: t.person })
    .from(t.sectionMember)
    .innerJoin(t.person, eq(t.person.id, t.sectionMember.personId))
    .where(
      and(
        eq(t.sectionMember.sectionId, sectionId),
        eq(t.sectionMember.kind, "student"),
        inForceOn(t.sectionMember.startsOn, t.sectionMember.endsOn, day),
      ),
    );
  return rows.map((r) => r.person);
}

export async function resultOf(db: SchoolDb, lineItemId: string, studentId: PersonId) {
  const [row] = await db
    .select()
    .from(t.result)
    .where(and(eq(t.result.lineItemId, lineItemId), eq(t.result.studentId, studentId)));
  return row ? toResult(row) : null;
}

export async function submissionOf(db: SchoolDb, lineItemId: string, studentId: PersonId) {
  const [row] = await db
    .select()
    .from(t.submission)
    .where(and(eq(t.submission.lineItemId, lineItemId), eq(t.submission.studentId, studentId)));
  return row ? toSubmission(row) : null;
}

/**
 * A teacher's grade edit, from the gradebook grid or the grading queue: one rule for status, gradedAt
 * and comment (the contract's gradeChange), and an audit entry for any change to score, status or
 * comment in the same transaction (ADR 0007), so every grade edit is traceable.
 */
export async function grade(
  db: SchoolDb,
  w: {
    schoolId: string;
    actorId: PersonId;
    lineItemId: string;
    studentId: PersonId;
    edit: Omit<GradeInput, "assignmentId" | "studentId">;
  },
) {
  const now = await schoolNow(db);
  return db.transaction(async (tx) => {
    const [prev] = await tx
      .select()
      .from(t.result)
      .where(and(eq(t.result.lineItemId, w.lineItemId), eq(t.result.studentId, w.studentId)))
      .for("update");
    const before = prev ? toResult(prev) : null;
    const values = gradeChange(before, w.edit, now);
    const [r] = await tx
      .insert(t.result)
      .values({
        id: `${w.lineItemId}-${w.studentId}`,
        schoolId: w.schoolId,
        lineItemId: w.lineItemId,
        studentId: w.studentId,
        submittedAt: null,
        ...values,
      })
      .onConflictDoUpdate({ target: [t.result.lineItemId, t.result.studentId], set: values })
      .returning();
    const old = {
      score: before?.score ?? null,
      status: before?.status ?? null,
      comment: before?.comment ?? null,
    };
    const statusChanged = old.status !== values.status;
    const commentChanged = old.comment !== values.comment;
    if (old.score !== values.score || statusChanged || commentChanged)
      await audit.record(tx, {
        schoolId: w.schoolId,
        actorId: w.actorId,
        action: "grade.changed",
        subjectId: w.studentId,
        assignmentId: w.lineItemId,
        before: old.score,
        after: values.score,
        ...(statusChanged && { status: { before: old.status, after: values.status } }),
        ...(commentChanged && { comment: { before: old.comment, after: values.comment } }),
      });
    return toResult(mustExist(r));
  });
}
