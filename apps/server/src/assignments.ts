// Assignments (issue 128): teachers set work, students hand it in, teachers grade it on one screen.
// Each assignment is a gradebook line item and its grades are the gradebook's results (ADR 0005,
// results.ts). The access rules are access.ts's and match packages/fake-data (docs/privacy.md).
import { implement, ORPCError } from "@orpc/server";
import { contract, hasRole, heldResult, Person } from "@school-os/contract";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { type Context, can, inForceOn, mustExist, sectionIdsOf, viewer } from "./access.ts";
import { addDays, schoolNow, schoolToday } from "./clock.ts";
import { present, sectionsWhere } from "./core.ts";
import { schoolSchema as t } from "./db/index.ts";
import {
  grade,
  lineItemFor,
  resultOf,
  sectionOf,
  studentsOn,
  submissionOf,
  toAssignment,
  toResult,
  toSubmission,
  wasStudentOf,
} from "./results.ts";

const os = implement(contract).$context<Context>();

const turnedIn = ["submitted", "graded", "late"] as const;

export const assignments = {
  list: os.assignments.list.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    await sectionOf(db, input.sectionId);
    await can.readWork(db, viewing, input.sectionId);
    const today = await schoolToday(db);
    const enrolled = and(
      eq(t.sectionMember.sectionId, input.sectionId),
      eq(t.sectionMember.kind, "student"),
      inForceOn(t.sectionMember.startsOn, t.sectionMember.endsOn, today),
    );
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
        .where(enrolled),
      // Only students on today's register count, so "turned in" never exceeds the class size.
      db
        .select({ id: t.result.lineItemId, n: sql<number>`count(*)::int` })
        .from(t.result)
        .innerJoin(t.lineItem, eq(t.lineItem.id, t.result.lineItemId))
        .innerJoin(t.sectionMember, and(eq(t.sectionMember.personId, t.result.studentId), enrolled))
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
    const view = await can.studentWork(db, viewing, studentId);
    if (!(await wasStudentOf(db, section.id, studentId))) throw new ORPCError("NOT_FOUND");
    if (!view.sectionIds.includes(section.id)) throw new ORPCError("FORBIDDEN");
    const result = await resultOf(db, row.id, studentId);
    return {
      assignment,
      section,
      submission: await submissionOf(db, row.id, studentId),
      result: result && !view.seesHeld && !assignment.posted ? heldResult(result) : result,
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
      return toAssignment(mustExist(row));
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
    return toAssignment(mustExist(row));
  }),

  submit: os.assignments.submit.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const viewing = await viewer(context);
    const row = await lineItemFor(db, input.assignmentId);
    await can.handIn(db, viewing, row.sectionId);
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
      return toResult(mustExist(r));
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
    const students = await studentsOn(db, section.id, await schoolToday(db));
    const [results, submissions] = await Promise.all([
      db.select().from(t.result).where(eq(t.result.lineItemId, row.id)),
      db.select().from(t.submission).where(eq(t.submission.lineItemId, row.id)),
    ]);
    const entries = students
      .map((s) => Person.parse(present(s)))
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
    if (!(await wasStudentOf(db, row.sectionId, input.studentId))) throw new ORPCError("NOT_FOUND");
    const { assignmentId: _a, studentId, ...edit } = input;
    return grade(db, { schoolId, actorId: viewing.id, lineItemId: row.id, studentId, edit });
  }),

  todo: os.assignments.todo.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    const view = await can.studentWork(db, viewing, input.studentId);
    const today = await schoolToday(db);
    const horizon = addDays(today, 14);
    const rows = await db
      .select({ result: t.result, item: t.lineItem })
      .from(t.result)
      .innerJoin(t.lineItem, eq(t.lineItem.id, t.result.lineItemId))
      .where(
        and(
          eq(t.result.studentId, input.studentId),
          inArray(t.lineItem.sectionId, view.sectionIds),
        ),
      );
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
        return {
          item,
          result: view.seesHeld || item.posted ? result : heldResult(result),
          state,
          due,
        };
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
    const [updated] = await db
      .update(t.lineItem)
      .set({ posted: input.posted })
      .where(eq(t.lineItem.id, row.id))
      .returning();
    return toAssignment(mustExist(updated));
  }),
};
