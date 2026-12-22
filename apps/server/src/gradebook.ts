// The gradebook on PostgreSQL (issue 129): weighted categories, the school's score scale, grading
// periods, missing/late/excused flags and held vs posted work. The grading rules are the contract's
// (grading.ts), shared with the fake school; the access rules are access.ts's (docs/privacy.md).
import { ORPCError } from "@orpc/server";
import {
  classGlance,
  gradeChange,
  gradeTrend,
  type GradeInput,
  type GradingRules,
  type GradingSettings,
  handInStatus,
  type LineItem,
  LineItem as LineItemSchema,
  letterFor,
  lockedByClosedPeriod,
  noRules,
  periodOn,
  type PersonId,
  recentGrades,
  type Result,
  type SectionId,
  weightedPercent,
} from "@school-os/contract";
import { and, asc, eq, getTableColumns, inArray, lt, sql } from "drizzle-orm";
import { type SignedIn, authed, can, mustExist } from "./access.ts";
import * as audit from "./audit.ts";
import { addDays, school, schoolNow, todayIn } from "./clock.ts";
import { peopleById, present, sectionOf, sectionsWhere, toPerson, wasStudentOf } from "./core.ts";
import { batched, both, byId, shared } from "./db/share.ts";
import { excluded, inBatches, schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { refuseStale, versionOf } from "./versions.ts";

const os = authed;

// ---- Records: the gradebook owns line_item, result and category (ADR 0005). Assignments and
// imports write them only through the functions below.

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

const lineItemRows = shared((db: SchoolDb, id: string) =>
  db.select().from(t.lineItem).where(eq(t.lineItem.id, id)),
);

export async function lineItemFor(db: SchoolDb, id: string) {
  const [row] = await lineItemRows(db, id);
  if (!row) throw new ORPCError("NOT_FOUND");
  return row;
}

export async function resultOf(db: SchoolDb, lineItemId: string, studentId: PersonId) {
  return (await seenResultOf(db, lineItemId, studentId))?.result ?? null;
}

/**
 * A result with its line item's posted flag, read in one statement: read apart, a teacher who holds
 * the work and changes the score in between would have the new score shown as posted.
 */
export async function seenResultOf(db: SchoolDb, lineItemId: string, studentId: PersonId) {
  const [found] = await resultRows(db, studentId, [lineItemId]);
  return found ? { result: toResult(found.row), posted: found.posted } : null;
}

/** The line items a student's results mark as missing. */
export async function missingWork(db: SchoolDb, studentId: PersonId) {
  return (await missingRows(db, studentId)).map((r) => r.lineItemId);
}

const missingRows = batched(async (db: SchoolDb, ids: PersonId[]) =>
  byId(
    await db
      .select({ lineItemId: t.result.lineItemId, studentId: t.result.studentId })
      .from(t.result)
      .where(and(inArray(t.result.studentId, ids), eq(t.result.status, "missing"))),
    (r) => r.studentId,
  ),
);

/** One student's result rows for these line items, by line item. */
export async function resultsOf(db: SchoolDb, studentId: PersonId, itemIds: string[]) {
  const rows = await resultRows(db, studentId, itemIds);
  return new Map(rows.map((r) => [r.row.lineItemId, r]));
}

/** Each student's rows for these line items, each with whether its work is posted. */
const resultRows = batched(async (db: SchoolDb, ids: PersonId[], itemIds: string[]) =>
  byId(
    await db
      .select({ row: t.result, posted: t.lineItem.posted })
      .from(t.result)
      .innerJoin(t.lineItem, eq(t.lineItem.id, t.result.lineItemId))
      .where(and(inArray(t.result.lineItemId, itemIds), inArray(t.result.studentId, ids))),
    (r) => r.row.studentId,
  ),
);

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

/**
 * An import's grades, with `grade`'s rules and audit entries, in a few queries however many there are
 * (issue 554): one lock statement, one read, one upsert and one audit insert. Runs in the caller's
 * transaction. Grades apply in order, so a cell graded twice is audited as two changes.
 */
export async function gradeMany(
  tx: SchoolDb,
  w: { schoolId: string; actorId: PersonId; importedFrom: "csv" | "classroom" },
  grades: {
    lineItemId: string;
    studentId: PersonId;
    edit: Omit<GradeInput, "assignmentId" | "studentId">;
    readOnly?: true | undefined;
  }[],
) {
  if (grades.length === 0) return;
  const now = await schoolNow(tx);
  const cell = (g: { lineItemId: string; studentId: string }) => `${g.lineItemId}:${g.studentId}`;
  // Sorted, so two imports lock their shared cells in the same order. Same keys as `lockCell`.
  const keys = [...new Set(grades.map((g) => `result:${cell(g)}`))].toSorted();
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(k)) from unnest(${sql.param(keys)}::text[]) as k`,
  );
  const rows = await tx
    .select()
    .from(t.result)
    .where(
      and(
        inArray(t.result.lineItemId, [...new Set(grades.map((g) => g.lineItemId))]),
        inArray(t.result.studentId, [...new Set(grades.map((g) => g.studentId))]),
      ),
    )
    .for("update");
  type Cell = Pick<Result, "score" | "status" | "gradedAt"> & {
    comment: string | null;
    readOnly: boolean;
  };
  const cells = new Map<string, Cell>(
    rows.map((r) => [
      cell(r),
      {
        score: r.score,
        status: r.status,
        gradedAt: r.gradedAt,
        comment: r.comment,
        readOnly: r.readOnly,
      },
    ]),
  );
  const entries: audit.NewAuditEntry[] = [];
  const saved = new Map<string, (typeof grades)[number] & { values: Cell }>();
  for (const g of grades) {
    const before = cells.get(cell(g));
    if (before?.readOnly && !g.readOnly)
      throw new ORPCError("FORBIDDEN", { message: "This grade's grading period is closed." });
    const values = {
      ...gradeChange(
        before ? { ...before, comment: before.comment ?? undefined } : null,
        g.edit,
        now,
      ),
      readOnly: Boolean(before?.readOnly || g.readOnly),
    };
    cells.set(cell(g), values);
    saved.set(cell(g), { ...g, values });
    const old = {
      score: before?.score ?? null,
      status: before?.status ?? null,
      comment: before?.comment ?? null,
    };
    const statusChanged = old.status !== values.status;
    const commentChanged = old.comment !== values.comment;
    if (old.score !== values.score || statusChanged || commentChanged)
      entries.push({
        schoolId: w.schoolId,
        actorId: w.actorId,
        action: "grade.changed",
        subjectId: g.studentId,
        assignmentId: g.lineItemId,
        before: old.score,
        after: values.score,
        ...(statusChanged && { status: { before: old.status, after: values.status } }),
        ...(commentChanged && { comment: { before: old.comment, after: values.comment } }),
      });
  }
  const r = t.result;
  await inBatches([...saved.values()], (batch) =>
    tx
      .insert(r)
      .values(
        batch.map((g) => ({
          id: `${g.lineItemId}-${g.studentId}`,
          schoolId: w.schoolId,
          lineItemId: g.lineItemId,
          studentId: g.studentId,
          submittedAt: null,
          ...g.values,
          importSource: w.importedFrom,
          importedScore: g.edit.score,
        })),
      )
      .onConflictDoUpdate({
        target: [r.lineItemId, r.studentId],
        set: {
          score: excluded(r.score),
          status: excluded(r.status),
          gradedAt: excluded(r.gradedAt),
          comment: excluded(r.comment),
          readOnly: excluded(r.readOnly),
          importSource: excluded(r.importSource),
          importedScore: excluded(r.importedScore),
        },
      }),
  );
  await audit.record(tx, ...entries);
}

/** A student handed work in, with the status handInStatus gives. Runs in the caller's transaction. */
export async function recordHandIn(
  tx: SchoolDb,
  input: {
    schoolId: string;
    lineItemId: string;
    studentId: PersonId;
    submittedAt: string;
    /** The student's own due time. */
    dueAt: string;
  },
) {
  await lockCell(tx, input.lineItemId, input.studentId);
  // The cell is locked, so the status read here is the one the upsert replaces.
  const prev = await resultOf(tx, input.lineItemId, input.studentId);
  const status = handInStatus(prev?.status, input.submittedAt, input.dueAt);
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
        status,
      },
    })
    .returning();
  if (!r) throw new ORPCError("INTERNAL_SERVER_ERROR");
  return toResult(r);
}

/**
 * A quiz's best marked attempt on one result (issues 194, 307), in the caller's transaction. Excused
 * stays excused. A score other than `placed` (the one the quiz put there last) was typed in the
 * gradebook, and stays, as a closed period's does: only the hand-in time moves. Without a score yet
 * the result is handed in. Null when excused; `placed` is the quiz's score on the result after.
 */
export async function recordQuizScore(
  tx: SchoolDb,
  input: {
    schoolId: string;
    lineItemId: string;
    studentId: PersonId;
    submittedAt: string;
    score: number | null;
    late: boolean;
    placed: number | null;
  },
) {
  await lockCell(tx, input.lineItemId, input.studentId);
  const [prev] = await tx
    .select()
    .from(t.result)
    .where(and(eq(t.result.lineItemId, input.lineItemId), eq(t.result.studentId, input.studentId)))
    .for("update");
  if (prev?.status === "excused") return null;
  const kept =
    prev !== undefined && (prev.readOnly || (prev.score !== null && prev.score !== input.placed));
  const { submittedAt } = input;
  const set = kept
    ? { submittedAt }
    : input.score === null
      ? { submittedAt, status: "submitted" as const }
      : {
          submittedAt,
          score: input.score,
          status: input.late ? ("late" as const) : ("graded" as const),
          gradedAt: await schoolNow(tx),
        };
  const [r] = await tx
    .insert(t.result)
    .values({
      id: `${input.lineItemId}-${input.studentId}`,
      schoolId: input.schoolId,
      lineItemId: input.lineItemId,
      studentId: input.studentId,
      status: "submitted",
      score: null,
      gradedAt: null,
      ...set,
    })
    .onConflictDoUpdate({ target: [t.result.lineItemId, t.result.studentId], set })
    .returning();
  return {
    before: prev ? toResult(prev) : null,
    after: toResult(mustExist(r)),
    placed: kept || input.score === null ? input.placed : input.score,
  };
}

/**
 * What the assignment form saves. The grading period follows from the due date. `assignedAt` is the
 * stored day, so a version doesn't change when that day passes.
 */
const lineItemForm = {
  categoryId: t.lineItem.categoryId,
  title: t.lineItem.title,
  kind: t.lineItem.kind,
  description: t.lineItem.description,
  assignedAt: t.lineItem.assignedAt,
  dueAt: t.lineItem.dueAt,
  pointsPossible: t.lineItem.pointsPossible,
  submission: t.lineItem.submission,
  attachments: t.lineItem.attachments,
};

/** A line item with its version, for the class's staff. */
export async function versionedLineItem(db: SchoolDb, id: string) {
  const [found] = await db
    .select({ ...getTableColumns(t.lineItem), version: versionOf(lineItemForm) })
    .from(t.lineItem)
    .where(eq(t.lineItem.id, id));
  if (!found) throw new ORPCError("NOT_FOUND");
  const { version, ...row } = found;
  return { row, version };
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
  /** An edit is refused if the line item changed since this version. */
  version?: string,
) {
  // One transaction, so the category and grading period checked are the ones the row is saved with.
  return db.transaction(async (tx) => saveLineItemIn(tx, schoolId, input, created, version));
}

async function saveLineItemIn(
  db: SchoolDb,
  schoolId: string,
  input: Parameters<typeof saveLineItem>[2],
  created: Pick<NewLineItem, Created>,
  version: string | undefined,
) {
  const [category] = await db
    .select()
    .from(t.category)
    .where(and(eq(t.category.id, input.categoryId), eq(t.category.sectionId, input.sectionId)));
  if (!category)
    throw new ORPCError("BAD_REQUEST", { message: "Pick one of the class's categories." });
  const due = input.dueAt.slice(0, 10);
  const periods = await db.select().from(t.gradingPeriod).orderBy(asc(t.gradingPeriod.startsOn));
  const period = periodOn(periods, due);
  if (!period) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "No grading periods." });
  const { id, ...fields } = input;
  const values = { ...fields, gradingPeriodId: period.id };
  if (id) {
    const existing = await lineItemFor(db, id);
    if (existing.sectionId !== input.sectionId) throw new ORPCError("NOT_FOUND");
    if (version !== undefined)
      await refuseStale(db, lineItemForm, [t.lineItem.id, id], input, version);
    const today = todayIn((await school(db)).timeZone);
    const next = { gradingPeriodId: period.id, pointsPossible: input.pointsPossible };
    if (lockedByClosedPeriod(periods, today, existing, next))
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

/** New points for a line item (a rubric's total), unless its grading period is closed. `row` is read in `db`'s transaction. */
export async function setLineItemPoints(
  db: SchoolDb,
  today: string,
  row: LineItemRow,
  pointsPossible: number,
) {
  const periods = await db.select().from(t.gradingPeriod);
  const next = { gradingPeriodId: row.gradingPeriodId, pointsPossible };
  if (lockedByClosedPeriod(periods, today, row, next))
    throw new ORPCError("FORBIDDEN", { message: "This grade's grading period is closed." });
  await db.update(t.lineItem).set({ pointsPossible }).where(eq(t.lineItem.id, row.id));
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

// ---- Loading: what the procedures read. The grade calculations are the contract's (grading.ts).

const gradingPeriodRows = shared((db: SchoolDb) =>
  db.select().from(t.gradingPeriod).orderBy(asc(t.gradingPeriod.startsOn)),
);

async function scaleAndPeriod(db: SchoolDb, gradingPeriodId?: string) {
  const [{ scoreScale, timeZone }, periods] = await Promise.all([
    school(db),
    gradingPeriodRows(db),
  ]);
  if (gradingPeriodId && !periods.some((p) => p.id === gradingPeriodId))
    throw new ORPCError("NOT_FOUND", { message: "No such grading period." });
  return {
    scale: scoreScale,
    periodId: gradingPeriodId ?? periodOn(periods, todayIn(timeZone))?.id ?? "",
  };
}

const classBook = shared(
  async (db: SchoolDb, sectionIds: SectionId[], periodId: string, shownOn?: string) => {
    const [[categories, rules], items] = await both(
      db,
      both(
        db,
        // In ID order, which an update doesn't change.
        db
          .select()
          .from(t.category)
          .where(inArray(t.category.sectionId, sectionIds))
          .orderBy(asc(t.category.id)),
        db.select().from(t.gradingRules).where(inArray(t.gradingRules.sectionId, sectionIds)),
      ),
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
    );
    items.sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.id.localeCompare(b.id));
    return [categories, rules, items] as const;
  },
);

const dueDateRows = (db: SchoolDb, itemIds: string[], studentIds?: PersonId[]) =>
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
        studentIds ? inArray(t.dueDate.studentId, studentIds) : undefined,
      ),
    );
const bookDueDates = batched(async (db: SchoolDb, ids: PersonId[], itemIds: string[]) =>
  byId(await dueDateRows(db, itemIds, ids), (d) => d.studentId),
);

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
  const [categories, rules, items] = await classBook(db, sectionIds, periodId, shownOn);
  const itemIds = items.map((i) => i.id);
  const [found, dueDates] = items.length
    ? await Promise.all([
        studentId
          ? resultRows(db, studentId, itemIds)
          : db
              .select()
              .from(t.result)
              .where(inArray(t.result.lineItemId, itemIds))
              .then((rows) => rows.map((row) => ({ row, posted: undefined }))),
        // Students' own due dates (issue 197), which the late penalty counts from (issue 265).
        // shortcut: a quiz accommodation's due date (ownDueDates) isn't added here, nor in assignments'
        // to-do or the calendar; read it through quizzes.ts once those reads leave this module.
        studentId ? bookDueDates(db, studentId, itemIds) : dueDateRows(db, itemIds),
      ])
    : [[], []];
  const order = new Map(items.map((li, i) => [li.id, i]));
  // A student's book takes each posted flag from the read that brought the result (seenResultOf).
  const posted = new Set(
    studentId
      ? found.filter((r) => r.posted).map((r) => r.row.lineItemId)
      : items.filter((i) => i.posted).map((i) => i.id),
  );
  const results = found.map((r) => r.row);
  results.sort(
    (a, b) =>
      (order.get(a.lineItemId) ?? 0) - (order.get(b.lineItemId) ?? 0) ||
      a.studentId.localeCompare(b.studentId),
  );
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

const finalRows = (
  db: SchoolDb,
  sectionIds: SectionId[],
  periodId: string,
  studentIds?: PersonId[],
) =>
  db
    .select()
    .from(t.finalGrade)
    .where(
      and(
        inArray(t.finalGrade.sectionId, sectionIds),
        eq(t.finalGrade.gradingPeriodId, periodId),
        studentIds ? inArray(t.finalGrade.studentId, studentIds) : undefined,
      ),
    );
const studentFinals = batched(
  async (db: SchoolDb, ids: PersonId[], sectionIds: SectionId[], periodId: string) =>
    byId(await finalRows(db, sectionIds, periodId, ids), (r) => r.studentId),
);

/** Teachers' final grades for one grading period, looked up by class and student (issue 203). */
async function finalGradesOf(
  db: SchoolDb,
  sectionIds: SectionId[],
  periodId: string,
  studentId?: PersonId,
) {
  const rows = studentId
    ? await studentFinals(db, studentId, sectionIds, periodId)
    : await finalRows(db, sectionIds, periodId);
  const percents = new Map(rows.map((r) => [`${r.sectionId}:${r.studentId}`, r.percent]));
  return (section: string, student: string) => percents.get(`${section}:${student}`);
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

// ---- Guards

async function readableSection(context: SignedIn, sectionId: SectionId) {
  const section = await sectionOf(context.db, sectionId);
  await can.readWork(context, sectionId);
  return section;
}

// ---- Procedures

/** A student's grade in each class (gradebook.studentGrades, home.student). */
export async function studentGradesFor(
  context: SignedIn,
  input: { studentId: PersonId; gradingPeriodId?: string | undefined },
) {
  const { db } = context;
  const view = await can.studentWork(context, input.studentId);
  if (!view.sectionIds.length) return [];
  const [sections, { scale, periodId }] = await Promise.all([
    sectionsWhere(db, view.sectionIds),
    scaleAndPeriod(db, input.gradingPeriodId),
  ]);
  const sectionIds = sections.map((s) => s.id);
  const [book, finals] = await Promise.all([
    bookOf(db, sectionIds, periodId, input.studentId, view.seesHeld ? undefined : context.today),
    finalGradesOf(db, sectionIds, periodId, input.studentId),
  ]);
  const teacherIds = [...new Set(sections.flatMap((s) => s.teacherIds))];
  const teachers = await peopleById(db, teacherIds);
  const nameOf = (id: PersonId) => {
    const p = teachers.get(id);
    return p ? `${p.givenName} ${p.familyName}` : "";
  };
  return sections.map((section) => {
    const { categories, rules, lineItems, results, dueDates } = forSection(book, section.id);
    // Students and parents see held work only once the teacher posts it; missing work still shows.
    const shown = view.seesHeld ? results : results.filter((r) => book.posted.has(r.lineItemId));
    // A teacher's final grade replaces the calculated one, with no sign that it did.
    const percent =
      finals(section.id, input.studentId) ??
      weightedPercent(categories, lineItems, shown, rules, dueDates);
    return {
      section,
      teacherNames: section.teacherIds.map(nameOf),
      percent,
      letter: letterFor(percent, scale),
      missingCount: results.filter((r) => r.status === "missing").length,
      rules,
      dueDates,
      recent: recentGrades(shown, lineItems),
    };
  });
}

export const gradebook = {
  studentGrades: os.gradebook.studentGrades.handler(({ context, input }) =>
    studentGradesFor(context, input),
  ),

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
        const percent = finals(section.id, s.id);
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
          // oxlint-disable-next-line no-await-in-loop -- a class has a handful of categories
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
      const sectionBook = forSection(book, sectionId);
      const own = sectionBook.results.filter((r) => view.seesHeld || book.posted.has(r.lineItemId));
      const final = finals(sectionId, input.studentId);
      return { sectionId, points: gradeTrend(sectionBook, own, final, context.today) };
    });
  }),

  glance: os.gradebook.glance.handler(async ({ context, input }) => {
    const { db } = context;
    const section = await readableSection(context, input.sectionId);
    const { scale, periodId } = await scaleAndPeriod(db);
    const [book, finals] = await Promise.all([
      bookOf(db, [section.id], periodId),
      finalGradesOf(db, [section.id], periodId),
    ]);
    const students = await studentsOf(db, section.studentIds);
    const glance = classGlance(forSection(book, section.id), students, scale, (id) =>
      finals(section.id, id),
    );
    return { section, ...glance };
  }),
};
