// The gradebook on PostgreSQL (issue 129): weighted categories, the school's score scale, grading
// periods, missing/late/excused flags and held vs posted work. The grading rules are the contract's
// (grading.ts), shared with the fake school; the access rules are access.ts's (docs/privacy.md).
import { ORPCError } from "@orpc/server";
import {
  gradeChange,
  type GradeInput,
  type GradingRules,
  type GradingSettings,
  type LineItem,
  LineItem as LineItemSchema,
  letterFor,
  noRules,
  periodOn,
  type PersonId,
  type Result,
  type SectionId,
  weightedPercent,
  dueAtFor,
} from "@school-os/contract";
import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import { type SignedIn, authed, can, mustExist } from "./access.ts";
import * as audit from "./audit.ts";
import { addDays, school, schoolNow, todayIn } from "./clock.ts";
import { present, sectionOf, sectionsWhere, toPerson, wasStudentOf } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = authed;

// The gradebook owns line_item, result and category (ADR 0005). Assignments writes them only
// through the functions below.

type LineItemRow = typeof t.lineItem.$inferSelect;
export const toLineItem = ({
  attachments: _a,
  submission: _s,
  posted: _p,
  ...li
}: Omit<LineItemRow, "attachments" | "submission" | "posted"> &
  Partial<Pick<LineItemRow, "attachments" | "submission" | "posted">>): LineItem =>
  LineItemSchema.parse(present(li));

export const toResult = ({
  comment,
  importSource,
  importedScore,
  readOnly,
  ...r
}: typeof t.result.$inferSelect): Result => ({
  ...r,
  ...(comment !== null && { comment }),
  ...(importSource &&
    importedScore !== null && {
      imported: { source: importSource, score: importedScore },
    }),
  ...(readOnly && { readOnly }),
});

/** Every category, line item and result, for an import to compare a file with (ADR 0005: through this module). */
export async function gradebookRecords(db: Pick<SchoolDb, "select">) {
  const [categories, lineItems, results] = await Promise.all([
    db.select().from(t.category),
    db.select().from(t.lineItem),
    db.select().from(t.result),
  ]);
  return { categories, lineItems: lineItems.map(toLineItem), results: results.map(toResult) };
}

export async function lineItemFor(db: SchoolDb, id: string) {
  const [row] = await db.select().from(t.lineItem).where(eq(t.lineItem.id, id));
  if (!row) throw new ORPCError("NOT_FOUND");
  return row;
}

export async function resultOf(db: SchoolDb, lineItemId: string, studentId: PersonId) {
  const [row] = await db
    .select()
    .from(t.result)
    .where(and(eq(t.result.lineItemId, lineItemId), eq(t.result.studentId, studentId)));
  return row ? toResult(row) : null;
}

/**
 * Writes to one student's result for one line item take turns until the transaction ends, even
 * while no row exists yet (`for update` locks nothing then), so an audit `before` is never stale.
 */
const lockCell = (tx: Pick<SchoolDb, "execute">, lineItemId: string, studentId: PersonId) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`result:${lineItemId}:${studentId}`}))`);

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
    /** An import's score (#22): remembered with its source, so a teacher's later change keeps it. */
    importedFrom?: "csv" | "classroom" | undefined;
    /** Only the import sets it, for a closed grading period; without it a read-only grade is refused. */
    readOnly?: true;
  },
) {
  const now = await schoolNow(db);
  return audit.change(db, async (tx) => {
    await lockCell(tx, w.lineItemId, w.studentId);
    const [prev] = await tx
      .select()
      .from(t.result)
      .where(and(eq(t.result.lineItemId, w.lineItemId), eq(t.result.studentId, w.studentId)))
      .for("update");
    if (prev?.readOnly && !w.readOnly)
      throw new ORPCError("FORBIDDEN", { message: "This grade's grading period is closed." });
    const before = prev ? toResult(prev) : null;
    const values = {
      ...gradeChange(before, w.edit, now),
      ...(w.importedFrom && { importSource: w.importedFrom, importedScore: w.edit.score }),
      ...(w.readOnly && { readOnly: true }),
    };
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
    const changed = old.score !== values.score || statusChanged || commentChanged;
    return {
      result: toResult(mustExist(r)),
      audit: changed
        ? {
            schoolId: w.schoolId,
            actorId: w.actorId,
            action: "grade.changed",
            subjectId: w.studentId,
            assignmentId: w.lineItemId,
            before: old.score,
            after: values.score,
            ...(statusChanged && { status: { before: old.status, after: values.status } }),
            ...(commentChanged && { comment: { before: old.comment, after: values.comment } }),
          }
        : null,
    };
  });
}

/** A student handed work in: graded or excused work keeps its status. Runs in the caller's transaction. */
export async function recordHandIn(
  tx: SchoolDb,
  input: {
    schoolId: string;
    lineItemId: string;
    studentId: PersonId;
    submittedAt: string;
    late: boolean;
  },
) {
  const status = input.late ? ("late" as const) : ("submitted" as const);
  await lockCell(tx, input.lineItemId, input.studentId);
  const [r] = await tx
    .insert(t.result)
    .values({
      id: `${input.lineItemId}-${input.studentId}`,
      schoolId: input.schoolId,
      lineItemId: input.lineItemId,
      studentId: input.studentId,
      status,
      score: null,
      submittedAt: input.submittedAt,
      gradedAt: null,
    })
    .onConflictDoUpdate({
      target: [t.result.lineItemId, t.result.studentId],
      set: {
        submittedAt: input.submittedAt,
        status: sql`case when ${t.result.status} in ('graded', 'excused') then ${t.result.status} else ${status} end`,
      },
    })
    .returning();
  if (!r) throw new ORPCError("INTERNAL_SERVER_ERROR");
  return toResult(r);
}

type NewLineItem = typeof t.lineItem.$inferInsert;
type Created = "assignedAt" | "source" | "posted";

/** Add or change one line item, filed in the grading period its due date falls in. */
export async function saveLineItem(
  db: SchoolDb,
  schoolId: string,
  input: Omit<NewLineItem, "id" | "schoolId" | "gradingPeriodId" | Created> & {
    id?: string | undefined;
    /** A new day students first see it (issue 198). */
    assignedAt?: string | undefined;
  },
  /** Set only when the line item is new. */
  created: Pick<NewLineItem, Created>,
) {
  // One transaction, so the category and grading period checked are the ones the row is saved with.
  return db.transaction(async (tx) => saveLineItemIn(tx, schoolId, input, created));
}

async function saveLineItemIn(
  db: SchoolDb,
  schoolId: string,
  input: Parameters<typeof saveLineItem>[2],
  created: Pick<NewLineItem, Created>,
) {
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
  const { id, ...fields } = input;
  const values = { ...fields, gradingPeriodId: period.id };
  if (id) {
    const existing = await lineItemFor(db, id);
    if (existing.sectionId !== input.sectionId) throw new ORPCError("NOT_FOUND");
    // A closed period's grades are read-only, so its points possible, which scale them, are too (#22).
    // Its line items stay in it, so a due date moved to an open period can't unlock the points.
    const today = todayIn((await school(db)).timeZone);
    const closed = (p: { endsOn: string } | undefined) => !!p && p.endsOn < today;
    const was = periods.find((p) => p.id === existing.gradingPeriodId);
    if (
      (closed(was) && period.id !== existing.gradingPeriodId) ||
      (input.pointsPossible !== existing.pointsPossible && (closed(was) || closed(period)))
    )
      throw new ORPCError("FORBIDDEN", { message: "This grade's grading period is closed." });
    const [row] = await db.update(t.lineItem).set(values).where(eq(t.lineItem.id, id)).returning();
    if (!row) throw new ORPCError("INTERNAL_SERVER_ERROR");
    return row;
  }
  const [row] = await db
    .insert(t.lineItem)
    .values({ ...values, ...created, id: `assignment-${crypto.randomUUID()}`, schoolId })
    .returning();
  if (!row) throw new ORPCError("INTERNAL_SERVER_ERROR");
  return row;
}

/** Post or hold a line item's scores. */
export async function setLineItemPosted(db: SchoolDb, id: string, posted: boolean) {
  const [row] = await db
    .update(t.lineItem)
    .set({ posted })
    .where(eq(t.lineItem.id, id))
    .returning();
  if (!row) throw new ORPCError("NOT_FOUND");
  return row;
}

/** The class glance flags a student below this average, or with this much missing work. */
const STRUGGLING = { belowPercent: 75, missingAtLeast: 2 };

async function scaleAndPeriod(db: SchoolDb, gradingPeriodId?: string) {
  const [{ scoreScale, timeZone }, periods] = await Promise.all([
    school(db),
    db.select().from(t.gradingPeriod).orderBy(asc(t.gradingPeriod.startsOn)),
  ]);
  return {
    scale: scoreScale,
    periodId: gradingPeriodId ?? periodOn(periods, todayIn(timeZone))?.id ?? "",
  };
}

/**
 * Categories, late and missing rules, one grading period's work (due first, as the fake school orders it) and its results.
 * For a student or parent, `shownOn` leaves out work scheduled after that day (issue 198).
 */
async function bookOf(
  db: SchoolDb,
  sectionIds: SectionId[],
  periodId: string,
  studentId?: PersonId,
  shownOn?: string,
) {
  const [categories, rules, items] = await Promise.all([
    // In ID order, which an update doesn't change.
    db
      .select()
      .from(t.category)
      .where(inArray(t.category.sectionId, sectionIds))
      .orderBy(asc(t.category.id)),
    db.select().from(t.gradingRules).where(inArray(t.gradingRules.sectionId, sectionIds)),
    db
      .select()
      .from(t.lineItem)
      .where(
        and(
          inArray(t.lineItem.sectionId, sectionIds),
          eq(t.lineItem.gradingPeriodId, periodId),
          shownOn ? lt(t.lineItem.assignedAt, addDays(shownOn, 1)) : undefined,
        ),
      ),
  ]);
  items.sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.id.localeCompare(b.id));
  const itemIds = items.map((i) => i.id);
  const [results, dueDates] = items.length
    ? await Promise.all([
        db
          .select()
          .from(t.result)
          .where(
            and(
              inArray(t.result.lineItemId, itemIds),
              studentId ? eq(t.result.studentId, studentId) : undefined,
            ),
          ),
        // Students' own due dates (issue 197), which the late penalty counts from (issue 265).
        // shortcut: the server doesn't serve quizzes yet, so there are no accommodation dates to add.
        db
          .select({
            lineItemId: t.dueDate.lineItemId,
            studentId: t.dueDate.studentId,
            dueAt: t.dueDate.dueAt,
          })
          .from(t.dueDate)
          .where(
            and(
              inArray(t.dueDate.lineItemId, itemIds),
              studentId ? eq(t.dueDate.studentId, studentId) : undefined,
            ),
          ),
      ])
    : [[], []];
  const order = new Map(items.map((li, i) => [li.id, i]));
  results.sort(
    (a, b) =>
      (order.get(a.lineItemId) ?? 0) - (order.get(b.lineItemId) ?? 0) ||
      a.studentId.localeCompare(b.studentId),
  );
  const posted = new Set(items.filter((i) => i.posted).map((i) => i.id));
  return {
    categories,
    rules: new Map<string, GradingRules>(
      rules.map((r) => [
        r.sectionId,
        { latePercentPerDay: r.latePercentPerDay, missingPercent: r.missingPercent },
      ]),
    ),
    lineItems: items.map((row) => toLineItem(row)),
    results: results.map(toResult),
    dueDates,
    posted,
  };
}

/** Teachers' final grades for one grading period, keyed `sectionId:studentId` (issue 203). */
async function finalGradesOf(
  db: SchoolDb,
  sectionIds: SectionId[],
  periodId: string,
  studentId?: PersonId,
) {
  const rows = await db
    .select()
    .from(t.finalGrade)
    .where(
      and(
        inArray(t.finalGrade.sectionId, sectionIds),
        eq(t.finalGrade.gradingPeriodId, periodId),
        studentId ? eq(t.finalGrade.studentId, studentId) : undefined,
      ),
    );
  return new Map(rows.map((r) => [`${r.sectionId}:${r.studentId}`, r.percent]));
}

type Book = Awaited<ReturnType<typeof bookOf>>;
const forSection = (book: Book, sectionId: string) => {
  const lineItems = book.lineItems.filter((li) => li.sectionId === sectionId);
  const ids = new Set(lineItems.map((li) => li.id));
  return {
    categories: book.categories.filter((c) => c.sectionId === sectionId),
    rules: book.rules.get(sectionId) ?? noRules,
    lineItems,
    results: book.results.filter((r) => ids.has(r.lineItemId)),
    dueDates: book.dueDates.filter((d) => ids.has(d.lineItemId)),
  };
};

const byName = (a: { familyName: string; givenName: string; id: string }, b: typeof a) =>
  a.familyName.localeCompare(b.familyName) ||
  a.givenName.localeCompare(b.givenName) ||
  a.id.localeCompare(b.id);

/** Every student who was ever in the class, so past students keep their results. */
async function studentsOf(db: SchoolDb, studentIds: PersonId[]) {
  if (!studentIds.length) return [];
  const rows = await db.select().from(t.person).where(inArray(t.person.id, studentIds));
  return rows.map(toPerson).sort(byName);
}

async function readableSection(context: SignedIn, sectionId: SectionId) {
  const section = await sectionOf(context.db, sectionId);
  await can.readWork(context, sectionId);
  return section;
}

export const gradebook = {
  studentGrades: os.gradebook.studentGrades.handler(async ({ context, input }) => {
    const { db } = context;
    const view = await can.studentWork(context, input.studentId);
    if (!view.sectionIds.length) return [];
    const sections = await sectionsWhere(db, view.sectionIds);
    const { scale, periodId } = await scaleAndPeriod(db, input.gradingPeriodId);
    const sectionIds = sections.map((s) => s.id);
    const [book, finals] = await Promise.all([
      bookOf(db, sectionIds, periodId, input.studentId, view.seesHeld ? undefined : context.today),
      finalGradesOf(db, sectionIds, periodId, input.studentId),
    ]);
    const teacherIds = [...new Set(sections.flatMap((s) => s.teacherIds))];
    const teachers = teacherIds.length
      ? await db.select().from(t.person).where(inArray(t.person.id, teacherIds))
      : [];
    const nameOf = new Map(teachers.map((p) => [p.id, `${p.givenName} ${p.familyName}`]));
    return sections.map((section) => {
      const { categories, rules, lineItems, results, dueDates } = forSection(book, section.id);
      // Students and parents see held work only once the teacher posts it; missing work still shows.
      const shown = view.seesHeld ? results : results.filter((r) => book.posted.has(r.lineItemId));
      // A teacher's final grade replaces the calculated one, with no sign that it did.
      const percent =
        finals.get(`${section.id}:${input.studentId}`) ??
        weightedPercent(categories, lineItems, shown, rules, dueDates);
      const recent = shown
        .filter((r) => r.gradedAt)
        .sort(
          (a, b) =>
            (b.gradedAt ?? "").localeCompare(a.gradedAt ?? "") ||
            a.lineItemId.localeCompare(b.lineItemId),
        )
        .slice(0, 3)
        .flatMap((result) => {
          const lineItem = lineItems.find((li) => li.id === result.lineItemId);
          return lineItem ? [{ result, lineItem }] : [];
        });
      return {
        section,
        teacherNames: section.teacherIds.map((id) => nameOf.get(id) ?? ""),
        percent,
        letter: letterFor(percent, scale),
        missingCount: results.filter((r) => r.status === "missing").length,
        rules,
        dueDates,
        recent,
      };
    });
  }),

  section: os.gradebook.section.handler(async ({ context, input }) => {
    const { db } = context;
    const section = await readableSection(context, input.sectionId);
    const { periodId } = await scaleAndPeriod(db, input.gradingPeriodId);
    const [book, students, finals] = await Promise.all([
      bookOf(db, [section.id], periodId),
      studentsOf(db, section.studentIds),
      finalGradesOf(db, [section.id], periodId),
    ]);
    const { categories, rules, lineItems, results, dueDates } = forSection(book, section.id);
    const averages = Object.fromEntries(
      students.map((s) => [
        s.id,
        weightedPercent(
          categories,
          lineItems,
          results.filter((r) => r.studentId === s.id),
          rules,
          dueDates,
        ),
      ]),
    );
    const overrides = Object.fromEntries(
      students.flatMap((s) => {
        const percent = finals.get(`${section.id}:${s.id}`);
        return percent === undefined ? [] : [[s.id, percent]];
      }),
    );
    return {
      section,
      categories,
      rules,
      lineItems,
      students,
      results,
      dueDates,
      averages,
      overrides,
    };
  }),

  setGradingRules: os.gradebook.setGradingRules.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const { sectionId, dropLowest, ...rules } = input;
    await can.gradeWork(context, sectionId);
    await sectionOf(db, sectionId);
    return audit.change(db, async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`rules:${sectionId}`}))`);
      const settings = async (): Promise<GradingSettings> => {
        const categories = await tx
          .select()
          .from(t.category)
          .where(eq(t.category.sectionId, sectionId));
        const [row] = await tx
          .select()
          .from(t.gradingRules)
          .where(eq(t.gradingRules.sectionId, sectionId));
        return {
          latePercentPerDay: row?.latePercentPerDay ?? noRules.latePercentPerDay,
          missingPercent: row?.missingPercent ?? noRules.missingPercent,
          dropLowest: Object.fromEntries(categories.map((c) => [c.id, c.dropLowest])),
        };
      };
      const before = await settings();
      await tx
        .insert(t.gradingRules)
        .values({ schoolId, sectionId, ...rules })
        .onConflictDoUpdate({ target: t.gradingRules.sectionId, set: rules });
      // Only this class's categories; others in the input are ignored.
      for (const [id, n] of Object.entries(dropLowest))
        if (id in before.dropLowest)
          await tx.update(t.category).set({ dropLowest: n }).where(eq(t.category.id, id));
      const after = await settings();
      return {
        result: after,
        audit:
          JSON.stringify(before) === JSON.stringify(after)
            ? null
            : {
                schoolId,
                actorId: context.viewer.id,
                action: "gradingRules.changed",
                subjectId: sectionId,
                before,
                after,
              },
      };
    });
  }),

  setFinalGrade: os.gradebook.setFinalGrade.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const { sectionId, studentId, percent } = input;
    await can.gradeWork(context, sectionId, studentId);
    if (!(await wasStudentOf(db, sectionId, studentId))) throw new ORPCError("NOT_FOUND");
    const { periodId } = await scaleAndPeriod(db, input.gradingPeriodId);
    if (!periodId) throw new ORPCError("NOT_FOUND");
    const key = and(
      eq(t.finalGrade.sectionId, sectionId),
      eq(t.finalGrade.studentId, studentId),
      eq(t.finalGrade.gradingPeriodId, periodId),
    );
    return audit.change(db, async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`final:${sectionId}:${studentId}:${periodId}`}))`,
      );
      const [prev] = await tx.select().from(t.finalGrade).where(key);
      const before = prev?.percent ?? null;
      if (before === percent) return { result: { percent }, audit: null };
      if (percent === null) await tx.delete(t.finalGrade).where(key);
      else
        await tx
          .insert(t.finalGrade)
          .values({ schoolId, sectionId, studentId, gradingPeriodId: periodId, percent })
          .onConflictDoUpdate({
            target: [t.finalGrade.sectionId, t.finalGrade.studentId, t.finalGrade.gradingPeriodId],
            set: { percent },
          });
      return {
        result: { percent },
        audit: {
          schoolId,
          actorId: context.viewer.id,
          action: "grade.overridden",
          subjectId: studentId,
          sectionId,
          gradingPeriodId: periodId,
          before,
          after: percent,
        },
      };
    });
  }),

  setResult: os.gradebook.setResult.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const viewing = context.viewer;
    const item = await lineItemFor(db, input.lineItemId);
    await can.gradeWork(context, item.sectionId, input.studentId);
    if (!(await wasStudentOf(db, item.sectionId, input.studentId)))
      throw new ORPCError("NOT_FOUND");
    const { lineItemId: _l, studentId, ...edit } = input;
    return grade(db, { schoolId, actorId: viewing.id, lineItemId: item.id, studentId, edit });
  }),

  trend: os.gradebook.trend.handler(async ({ context, input }) => {
    const { db } = context;
    const view = await can.studentWork(context, input.studentId);
    const { sectionIds } = view;
    if (!sectionIds.length) return [];
    const { periodId } = await scaleAndPeriod(db);
    const [book, finals] = await Promise.all([
      bookOf(db, sectionIds, periodId, input.studentId, view.seesHeld ? undefined : context.today),
      finalGradesOf(db, sectionIds, periodId, input.studentId),
    ]);
    return sectionIds.map((sectionId) => {
      const { categories, rules, lineItems, results, dueDates } = forSection(book, sectionId);
      const own = results.filter((r) => view.seesHeld || book.posted.has(r.lineItemId));
      // Missing work counts from its due date; graded work from when it was graded.
      const dateOf = (r: Result) => {
        const li = lineItems.find((x) => x.id === r.lineItemId);
        return r.status === "missing"
          ? li && dueAtFor(li, r.studentId, dueDates).slice(0, 10)
          : r.gradedAt?.slice(0, 10);
      };
      const dates = [...new Set(own.map(dateOf).filter((d): d is string => Boolean(d)))].sort();
      const points = dates.flatMap((date) => {
        const p = weightedPercent(
          categories,
          lineItems,
          own.filter((r) => (dateOf(r) ?? "9999") <= date),
          rules,
          dueDates,
        );
        return p === null ? [] : [{ date, percent: p }];
      });
      // An override is the whole line, ending today, so the line never jumps to it (issue 203).
      const final = finals.get(`${sectionId}:${input.studentId}`);
      if (final === undefined) return { sectionId, points };
      const days = [...new Set([...points.map((p) => p.date), context.today])].sort();
      return { sectionId, points: days.map((date) => ({ date, percent: final })) };
    });
  }),

  glance: os.gradebook.glance.handler(async ({ context, input }) => {
    const { db } = context;
    const section = await readableSection(context, input.sectionId);
    const { scale, periodId } = await scaleAndPeriod(db);
    const { categories, rules, lineItems, results, dueDates } = forSection(
      await bookOf(db, [section.id], periodId),
      section.id,
    );
    const perStudent = (await studentsOf(db, section.studentIds)).map((student) => {
      const own = results.filter((r) => r.studentId === student.id);
      return {
        student,
        percent: weightedPercent(categories, lineItems, own, rules, dueDates),
        missing: own.filter((r) => r.status === "missing").length,
      };
    });
    const distribution = scale.map(({ label }) => ({
      letter: label,
      count: perStudent.filter((s) => letterFor(s.percent, scale) === label).length,
    }));
    const struggling = perStudent
      .filter(
        (s) =>
          (s.percent !== null && s.percent < STRUGGLING.belowPercent) ||
          s.missing >= STRUGGLING.missingAtLeast,
      )
      .sort((a, b) => (a.percent ?? 100) - (b.percent ?? 100));
    const hardest = lineItems
      .flatMap((lineItem: LineItem) => {
        const scored = results.filter((r) => r.lineItemId === lineItem.id && r.score !== null);
        if (scored.length === 0) return [];
        const total = scored.reduce((n, r) => n + (r.score ?? 0), 0);
        return [
          { lineItem, averagePercent: (total / scored.length / lineItem.pointsPossible) * 100 },
        ];
      })
      .sort((a, b) => a.averagePercent - b.averagePercent)
      .slice(0, 3)
      .map((x) => ({ ...x, averagePercent: Math.round(x.averagePercent) }));
    const missingByItem = lineItems
      .map((lineItem) => ({
        lineItem,
        missing: results.filter((r) => r.lineItemId === lineItem.id && r.status === "missing")
          .length,
      }))
      .filter((x) => x.missing > 0)
      .sort((a, b) => b.missing - a.missing);
    return { section, distribution, struggling, hardest, missingByItem };
  }),
};
