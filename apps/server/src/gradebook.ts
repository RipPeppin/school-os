// The gradebook on PostgreSQL (issue 129): weighted categories, the school's score scale, grading
// periods, missing/late/excused flags and held vs posted work. The grading rules are the contract's
// (grading.ts), shared with the fake school; the access rules are access.ts's (docs/privacy.md).
import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import {
  type Category,
  classGlance,
  type ClassRules,
  countedScore,
  dueAtFor,
  gradeChange,
  gradeMove,
  lastDayOf,
  gradeTrend,
  type GradeInput,
  type GradingRules,
  type GradingSettings,
  handInStatus,
  handsInOnline,
  type LineItem,
  LineItem as LineItemSchema,
  letterFor,
  lockedByClosedPeriod,
  noRules,
  periodOn,
  type PersonId,
  recentGrades,
  sameCategoryName,
  type Result,
  type SectionId,
  type StandardCategories,
  weightedPercent,
} from "@school-os/contract";
import { and, asc, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { type SignedIn, authed, can, isAtSchool, mustExist, sectionIdsOf } from "./access.ts";
import * as audit from "./audit.ts";
import { addDays, school, schoolNow, todayIn } from "./clock.ts";
import {
  classesFor,
  peopleById,
  present,
  sectionOf,
  sectionsWhere,
  toPerson,
  wasStudentOf,
} from "./core.ts";
import { batched, both, byId, shared } from "./db/share.ts";
import { excluded, inBatches, schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { lineItemForm, refuseStale, refuseStaleList } from "./versions.ts";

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
  commentBy: _by,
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

/** The order people put a class's categories in. */
export const categoryOrder = [asc(t.category.position), asc(t.category.id)];

/** Gives new classes a copy of the school's standard categories (issue 861), in the caller's transaction. */
export async function addStandardCategories(
  tx: SchoolDb,
  schoolId: string,
  sectionIds: SectionId[],
) {
  const [row] = await tx.select({ list: t.school.gradeCategories }).from(t.school);
  const list = mustExist(row).list;
  await inBatches(
    sectionIds.flatMap((sectionId) =>
      list.map(({ name, weight }, position) => ({
        id: `category-${randomUUID()}`,
        schoolId,
        sectionId,
        name,
        weight,
        position,
      })),
    ),
    (batch) => tx.insert(t.category).values(batch),
  );
  return list.length;
}

/** The standard list as its version; the columns are named, since jsonb keeps its own order of keys. */
const listVersion = (list: StandardCategories) =>
  JSON.stringify(list.map((c) => [c.name, c.weight]));

/** A class's late and missing rules and its categories, as the Grading rules editor saves them. */
async function rulesOf(db: SchoolDb, sectionId: SectionId): Promise<ClassRules> {
  const [categories, [row]] = await Promise.all([
    db
      .select({
        id: t.category.id,
        name: t.category.name,
        weight: t.category.weight,
        dropLowest: t.category.dropLowest,
      })
      .from(t.category)
      .where(eq(t.category.sectionId, sectionId))
      .orderBy(...categoryOrder),
    db.select().from(t.gradingRules).where(eq(t.gradingRules.sectionId, sectionId)),
  ]);
  const { latePercentPerDay, missingPercent } = row ?? noRules;
  return { latePercentPerDay, missingPercent, categories };
}

/**
 * A class's rules, locked until the transaction ends: one change at a time. The periods' dates are
 * locked first, as setup does, so a period can't open again while a change keeps its rules.
 */
export async function lockedRules(tx: SchoolDb, sectionId: SectionId) {
  await tx.select({ id: t.gradingPeriod.id }).from(t.gradingPeriod).for("share");
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`rules:${sectionId}`}))`);
  return rulesOf(tx, sectionId);
}

/**
 * Every change to a class's rules calls this first, with `lockedRules`: each closed grading period with
 * work in the class keeps the rules it had, unless it already keeps older ones (issue 897). Without work
 * it has no grade to protect, and a class set up mid-year can still bring in its earlier work.
 */
export async function keepClosedRules(
  tx: SchoolDb,
  schoolId: string,
  sectionId: SectionId,
  rules: ClassRules,
) {
  const closed = await tx
    .selectDistinct({ gradingPeriodId: t.gradingPeriod.id })
    .from(t.gradingPeriod)
    .innerJoin(t.lineItem, eq(t.lineItem.gradingPeriodId, t.gradingPeriod.id))
    .where(
      and(
        eq(t.lineItem.sectionId, sectionId),
        lt(t.gradingPeriod.endsOn, todayIn((await school(tx)).timeZone)),
      ),
    );
  if (closed.length)
    await tx
      .insert(t.closedGradingRules)
      .values(closed.map((c) => ({ ...c, schoolId, sectionId, rules })))
      .onConflictDoNothing();
}

/** After the periods' dates change: one that is open again counts by the class's current rules, for good. */
export async function dropReopenedRules(tx: SchoolDb) {
  const open = tx
    .select({ id: t.gradingPeriod.id })
    .from(t.gradingPeriod)
    .where(gte(t.gradingPeriod.endsOn, todayIn((await school(tx)).timeZone)));
  await tx.delete(t.closedGradingRules).where(inArray(t.closedGradingRules.gradingPeriodId, open));
}

/** Every category, line item and result, for an import to compare a file with (ADR 0005: through this module). */
export async function gradebookRecords(db: Pick<SchoolDb, "select">) {
  const [categories, lineItems, results] = await Promise.all([
    db
      .select()
      .from(t.category)
      .orderBy(...categoryOrder),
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

type CellId = { lineItemId: string; studentId: PersonId };
const cellOf = (c: CellId) => `${c.lineItemId}:${c.studentId}`;

/**
 * Writes to one student's result for one line item take turns until the transaction ends, so an audit
 * `before` is never stale. A missing result is added first, since only a row can be locked; the caller
 * always writes it. Row locks, because PostgreSQL has room for only some thousands of advisory ones and
 * a big import needs one per grade. Several cells at once: only under the import's own lock, so two
 * callers can't wait for each other. Returns the results that were already there, by `cellOf`.
 */
async function lockResults(tx: SchoolDb, schoolId: string, cells: CellId[]) {
  const added = new Set<string>();
  await inBatches([...new Map(cells.map((c) => [cellOf(c), c])).values()], async (batch) => {
    const rows = await tx
      .insert(t.result)
      .values(
        batch.map(({ lineItemId, studentId }) => ({
          id: `${lineItemId}-${studentId}`,
          schoolId,
          lineItemId,
          studentId,
          status: "submitted" as const,
        })),
      )
      .onConflictDoNothing()
      .returning({ lineItemId: t.result.lineItemId, studentId: t.result.studentId });
    for (const row of rows) added.add(cellOf(row));
  });
  const rows = await tx
    .select()
    .from(t.result)
    .where(
      and(
        inArray(t.result.lineItemId, [...new Set(cells.map((c) => c.lineItemId))]),
        inArray(t.result.studentId, [...new Set(cells.map((c) => c.studentId))]),
      ),
    )
    .for("update");
  return new Map(rows.filter((r) => !added.has(cellOf(r))).map((r) => [cellOf(r), r]));
}

/** Who wrote a result's comment after an edit: the editor only when the words changed. */
const commentBy = (
  before: { comment: string | null; commentBy: PersonId | null } | undefined,
  comment: string | null,
  editor: PersonId | null,
) => (comment === null ? null : comment === before?.comment ? before.commentBy : editor);

/**
 * The cells whose work was due, for that student, on or after the day they left the school: no new
 * score or mark there (issue 947). Older scores stay open to correction.
 */
async function dueAfterLeaving(db: SchoolDb, cells: CellId[]) {
  const left = new Map(
    (
      await db
        .select({ id: t.person.id, leftOn: t.person.leftOn })
        .from(t.person)
        .where(
          and(
            inArray(t.person.id, [...new Set(cells.map((c) => c.studentId))]),
            isNotNull(t.person.leftOn),
          ),
        )
    ).map((p) => [p.id, p.leftOn]),
  );
  const theirs = cells.filter((c) => left.has(c.studentId));
  if (!theirs.length) return new Set<string>();
  const ids = [...new Set(theirs.map((c) => c.lineItemId))];
  const items = await db
    .select({ id: t.lineItem.id, dueAt: t.lineItem.dueAt })
    .from(t.lineItem)
    .where(inArray(t.lineItem.id, ids));
  const own = await dueDateRows(db, ids, [...new Set(theirs.map((c) => c.studentId))]);
  const classDue = new Map(items.map((i) => [i.id, i.dueAt]));
  return new Set(
    theirs
      .filter((c) => {
        const dueAt = classDue.get(c.lineItemId);
        const leftOn = left.get(c.studentId);
        return (
          dueAt !== undefined &&
          !!leftOn &&
          dueAtFor({ id: c.lineItemId, dueAt }, c.studentId, own).slice(0, 10) >= leftOn
        );
      })
      .map(cellOf),
  );
}

export async function refuseAfterLeaving(db: SchoolDb, cell: CellId) {
  if ((await dueAfterLeaving(db, [cell])).size)
    throw new ORPCError("BAD_REQUEST", {
      message: "The student had left the school before this work was due.",
    });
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
    /** An import's score (#22): remembered with its source, so a teacher's later change keeps it. */
    importedFrom?: "csv" | "classroom" | undefined;
    /** Only the import sets it, for a closed grading period; without it a read-only grade is refused. */
    readOnly?: true;
  },
) {
  // An import skips these itself (gradeMany).
  await refuseAfterLeaving(db, w);
  const now = await schoolNow(db);
  return audit.change(db, async (tx) => {
    const prev = (await lockResults(tx, w.schoolId, [w])).get(cellOf(w));
    if (prev?.readOnly && !w.readOnly)
      throw new ORPCError("FORBIDDEN", { message: "This grade's grading period is closed." });
    const before = prev ? toResult(prev) : null;
    const change = gradeChange(before, w.edit, now);
    const values = {
      ...change,
      commentBy: commentBy(prev, change.comment, w.importedFrom ? null : w.actorId),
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
  const gone = grades.length ? await dueAfterLeaving(tx, grades) : new Set<string>();
  // A score for work due after the student left is not kept (issue 947).
  const kept = grades.filter((g) => !gone.has(cellOf(g)));
  if (kept.length === 0) return;
  const now = await schoolNow(tx);
  const rows = await lockResults(tx, w.schoolId, kept);
  type Cell = Pick<Result, "score" | "status" | "gradedAt"> & {
    comment: string | null;
    commentBy: PersonId | null;
    readOnly: boolean;
  };
  const cells = new Map<string, Cell>(
    [...rows].map(([key, r]) => [
      key,
      {
        score: r.score,
        status: r.status,
        gradedAt: r.gradedAt,
        comment: r.comment,
        commentBy: r.commentBy,
        readOnly: r.readOnly,
      },
    ]),
  );
  const entries: audit.NewAuditEntry[] = [];
  const saved = new Map<string, (typeof grades)[number] & { values: Cell }>();
  for (const g of kept) {
    const before = cells.get(cellOf(g));
    if (before?.readOnly && !g.readOnly)
      throw new ORPCError("FORBIDDEN", { message: "This grade's grading period is closed." });
    const change = gradeChange(
      before ? { ...before, comment: before.comment ?? undefined } : null,
      g.edit,
      now,
    );
    const values = {
      ...change,
      commentBy: commentBy(before, change.comment, null),
      readOnly: Boolean(before?.readOnly || g.readOnly),
    };
    cells.set(cellOf(g), values);
    saved.set(cellOf(g), { ...g, values });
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
          commentBy: excluded(r.commentBy),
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
  // The result is locked, so this status is the one the upsert replaces.
  const prev = (await lockResults(tx, input.schoolId, [input])).get(cellOf(input));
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
  const prev = (await lockResults(tx, input.schoolId, [input])).get(cellOf(input));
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
    .where(and(eq(t.category.id, input.categoryId), eq(t.category.sectionId, input.sectionId)))
    // Someone removing the category waits for this save, or this finds it gone (setGradingRules).
    .for("key share");
  if (!category)
    throw new ORPCError("BAD_REQUEST", { message: "Pick one of the class's categories." });
  const due = input.dueAt.slice(0, 10);
  const periods = await db.select().from(t.gradingPeriod).orderBy(asc(t.gradingPeriod.startsOn));
  const period = periodOn(periods, due);
  if (!period) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "No grading periods." });
  const today = todayIn((await school(db)).timeZone);
  if (period.endsOn < today) {
    // A category added after the period closed has no share of its grade, so the score would not count.
    const c = t.closedGradingRules;
    const [kept] = await db
      .select({ rules: c.rules })
      .from(c)
      .where(and(eq(c.sectionId, input.sectionId), eq(c.gradingPeriodId, period.id)));
    if (kept && !kept.rules.categories.some((k) => k.id === category.id))
      throw new ORPCError("BAD_REQUEST", {
        message: "This grading period closed before the class had this category.",
        data: { reason: "categoryNotInPeriod" },
      });
  }
  const { id, ...fields } = input;
  const values = { ...fields, gradingPeriodId: period.id };
  if (id) {
    const existing = await lineItemFor(db, id);
    if (existing.sectionId !== input.sectionId) throw new ORPCError("NOT_FOUND");
    if (version !== undefined) await refuseStale(db, t.lineItem, lineItemForm, id, input, version);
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
  const today = todayIn(timeZone);
  const period = gradingPeriodId
    ? periods.find((p) => p.id === gradingPeriodId)
    : periodOn(periods, today);
  return {
    scale: scoreScale,
    periodId: period?.id ?? "",
    closed: period !== undefined && period.endsOn < today,
    startsOn: period?.startsOn,
    // The day whose class list a gradebook shows: today, or a past period's last day (issue 947).
    listedOn: period && period.endsOn < today ? period.endsOn : today,
  };
}

/** A grading period, and whether it has ended: a closed one may keep older rules (issue 897). */
type Period = { periodId: string; closed: boolean };

const classBook = shared(
  async (db: SchoolDb, sectionIds: SectionId[], { periodId, closed }: Period, shownOn?: string) => {
    const [[categories, rules], items] = await both(
      db,
      both(
        db,
        db
          .select()
          .from(t.category)
          .where(inArray(t.category.sectionId, sectionIds))
          .orderBy(...categoryOrder),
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
    // Read last: a change that commits in between is then seen with the rules it kept.
    const c = t.closedGradingRules;
    const kept = closed
      ? await db
          .select()
          .from(c)
          .where(and(inArray(c.sectionId, sectionIds), eq(c.gradingPeriodId, periodId)))
      : [];
    return [categories, rules, items, kept] as const;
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

/** The category as a closed period names and counts it, by the rules it keeps: one added since has no weight. */
const asKept = (category: Category, kept: ClassRules): Category => ({
  ...category,
  ...(kept.categories.find((k) => k.id === category.id) ?? { weight: 0, dropLowest: 0 }),
});

/**
 * Every average and counted score starts here, so a closed period counts by the rules it keeps.
 * Categories, late and missing rules, one grading period's work (due first, as the fake school orders it) and its results.
 * For a student or parent, `shownOn` leaves out work scheduled after that day (issue 198).
 */
async function bookOf(
  db: SchoolDb,
  sectionIds: SectionId[],
  { periodId, closed }: Period,
  studentId?: PersonId,
  shownOn?: string,
) {
  const [categories, rules, items, keptRows] = await classBook(
    db,
    sectionIds,
    { periodId, closed },
    shownOn,
  );
  const kept = new Map(keptRows.map((k) => [k.sectionId, k.rules]));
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
  // A closed period adds its categories in the order it keeps, then any added since: on a rounding boundary
  // the order decides the last digit.
  const place = (c: Category) => {
    const ids = kept.get(c.sectionId)?.categories.map((k) => k.id) ?? [];
    return ids.includes(c.id) ? ids.indexOf(c.id) : ids.length;
  };
  return {
    categories: categories
      .toSorted((a, b) => place(a) - place(b))
      .map((c) => {
        const old = kept.get(c.sectionId);
        return old ? asKept(c, old) : c;
      }),
    rules: new Map<string, GradingRules>(
      [...rules, ...keptRows.map((k) => ({ ...k.rules, sectionId: k.sectionId }))].map((r) => [
        r.sectionId,
        { latePercentPerDay: r.latePercentPerDay, missingPercent: r.missingPercent },
      ]),
    ),
    kept,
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

/** The rules a closed period keeps, if they count otherwise than today's, with the names of that time. */
function keptSince(kept: ClassRules, now: ClassRules): ClassRules | null {
  const counted = (r: ClassRules) =>
    JSON.stringify([
      r.latePercentPerDay,
      r.missingPercent,
      r.categories
        .toSorted((a, b) => a.id.localeCompare(b.id))
        .map((c) => [c.id, c.weight, c.dropLowest]),
    ]);
  return counted(kept) === counted(now) ? null : kept;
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

/**
 * Every student who was ever in the class, so past students keep their results, less those who had
 * left the school by `day` (issue 947).
 */
async function studentsOf(db: SchoolDb, studentIds: PersonId[], day: string) {
  if (!studentIds.length) return [];
  const rows = await db.select().from(t.person).where(inArray(t.person.id, studentIds));
  return rows
    .filter((p) => isAtSchool(p, day))
    .map(toPerson)
    .sort(byName);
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
  const [sections, { scale, ...period }] = await Promise.all([
    sectionsWhere(db, view.sectionIds),
    scaleAndPeriod(db, input.gradingPeriodId),
  ]);
  const sectionIds = sections.map((s) => s.id);
  const [book, finals] = await Promise.all([
    bookOf(db, sectionIds, period, input.studentId, view.seesHeld ? undefined : context.today),
    finalGradesOf(db, sectionIds, period.periodId, input.studentId),
  ]);
  const teacherIds = [...new Set(sections.flatMap((s) => s.teacherIds))];
  const teachers = await peopleById(db, teacherIds);
  const nameOf = (id: PersonId) => {
    const p = teachers.get(id);
    return p ? `${p.givenName} ${p.familyName}` : "";
  };
  return (await classesFor(context, sections, input.studentId)).map((section) => {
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

  classPage: os.gradebook.classPage.handler(async ({ context, input }) => {
    const { db } = context;
    const { studentId, sectionId } = input;
    const view = await can.studentWork(context, studentId);
    // A class the student isn't in and a class that doesn't exist answer the same.
    if (!view.sectionIds.includes(sectionId)) throw new ORPCError("NOT_FOUND");
    const [section, { scale, ...period }, classesNow] = await Promise.all([
      sectionOf(db, sectionId),
      scaleAndPeriod(db),
      sectionIdsOf(db, studentId, "student", context.today),
    ]);
    const [book, finals, people] = await Promise.all([
      bookOf(db, [sectionId], period, studentId, view.seesHeld ? undefined : context.today),
      finalGradesOf(db, [sectionId], period.periodId, studentId),
      peopleById(db, [studentId, ...section.teacherIds]),
    ]);
    const { categories, rules, lineItems, results, dueDates } = forSection(book, sectionId);
    const isPosted = (r: Result) => view.seesHeld || book.posted.has(r.lineItemId);
    const shown = results.filter(isPosted);
    const final = finals(sectionId, studentId);
    const percent = final ?? weightedPercent(categories, lineItems, shown, rules, dueDates);
    const resultOfItem = new Map(results.map((r) => [r.lineItemId, r]));
    const work = lineItems.flatMap((li) => {
      const result = resultOfItem.get(li.id);
      const lineItem = { ...li, dueAt: dueAtFor(li, studentId, dueDates) };
      return result ? [{ lineItem, result }] : [];
    });
    const missingIds = work.filter((w) => w.result.status === "missing").map((w) => w.lineItem.id);
    const modes = new Map(
      missingIds.length
        ? (
            await db
              .select({ id: t.lineItem.id, submission: t.lineItem.submission })
              .from(t.lineItem)
              .where(inArray(t.lineItem.id, missingIds))
          ).map((r) => [r.id, r.submission])
        : [],
    );
    // A student who left the class can't hand work in any more.
    const inApp = classesNow.includes(sectionId) && handsInOnline(mustExist(people.get(studentId)));
    const commented = shown.filter((r) => r.comment).map((r) => r.lineItemId);
    const authors = new Map(
      commented.length
        ? (
            await db
              .select({ id: t.result.lineItemId, person: t.person })
              .from(t.result)
              .innerJoin(t.person, eq(t.person.id, t.result.commentBy))
              .where(
                and(eq(t.result.studentId, studentId), inArray(t.result.lineItemId, commented)),
              )
          ).map((r) => [r.id, `${r.person.givenName} ${r.person.familyName}`])
        : [],
    );
    const commentOf = (r: Result) =>
      isPosted(r) && r.comment ? { text: r.comment, by: authors.get(r.lineItemId) ?? null } : null;
    const who = mustExist(people.get(studentId));
    return {
      section: { id: section.id, courseName: section.courseName },
      ...(view.seesHeld && {
        student: {
          name: `${who.givenName} ${who.familyName}`,
          ...(who.leftOn && who.leftOn <= context.today && { lastDay: lastDayOf(who.leftOn) }),
        },
      }),
      teacherNames: section.teacherIds.flatMap((id) => {
        const p = people.get(id);
        return p ? [`${p.givenName} ${p.familyName}`] : [];
      }),
      percent,
      letter: letterFor(percent, scale),
      change: gradeMove(forSection(book, sectionId), shown, final, context.today),
      missing: work
        .filter((w) => w.result.status === "missing")
        .map(({ lineItem, result }) => {
          const mode = modes.get(lineItem.id);
          return {
            lineItem,
            turnIn:
              inApp && (mode === "online" || mode === "quiz" || mode === "discussion")
                ? ("online" as const)
                : ("teacher" as const),
            comment: commentOf(result),
          };
        }),
      scores: work
        .filter(
          ({ result: r }) =>
            r.status !== "missing" && isPosted(r) && (r.score !== null || r.status === "excused"),
        )
        .reverse()
        .map(({ lineItem, result }) => {
          const counted =
            result.status === "excused"
              ? null
              : (countedScore(result, lineItem, rules, dueDates) ?? result.score);
          return {
            lineItem,
            score: counted,
            beforePenalty: counted !== null && counted !== result.score ? result.score : null,
            late: result.status === "late",
            comment: commentOf(result),
          };
        }),
    };
  }),

  section: os.gradebook.section.handler(async ({ context, input }) => {
    const { db } = context;
    const section = await readableSection(context, input.sectionId);
    const period = await scaleAndPeriod(db, input.gradingPeriodId);
    const [book, students, finals] = await Promise.all([
      bookOf(db, [section.id], period),
      studentsOf(db, section.studentIds, period.listedOn),
      finalGradesOf(db, [section.id], period.periodId),
    ]);
    const kept = book.kept.get(section.id);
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
      keptRules: kept ? keptSince(kept, await rulesOf(db, section.id)) : null,
      lineItems,
      students,
      results,
      dueDates,
      averages,
      overrides,
    };
  }),

  gradingRules: os.gradebook.gradingRules.handler(async ({ context, input: { sectionId } }) => {
    const { db } = context;
    await can.gradeWork(context, sectionId);
    await sectionOf(db, sectionId);
    const [rules, work, mayChangeCategories] = await Promise.all([
      rulesOf(db, sectionId),
      db
        .select({ id: t.lineItem.categoryId, n: sql<number>`count(*)::int` })
        .from(t.lineItem)
        .where(eq(t.lineItem.sectionId, sectionId))
        .groupBy(t.lineItem.categoryId),
      can.mayChangeCategories(context, sectionId),
    ]);
    const counts = new Map(work.map((w) => [w.id, w.n]));
    return {
      ...rules,
      categories: rules.categories.map((c) => ({ ...c, work: counts.get(c.id) ?? 0 })),
      mayChangeCategories,
      version: JSON.stringify(rules),
    };
  }),

  setGradingRules: os.gradebook.setGradingRules.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const { sectionId, version, categories, ...rules } = input;
    await can.gradeWork(context, sectionId);
    await sectionOf(db, sectionId);
    const mayChangeCategories = await can.mayChangeCategories(context, sectionId);
    return audit.change(db, async (tx) => {
      const before = await lockedRules(tx, sectionId);
      // A new category is sent without an ID and its reply can be lost, so it takes the one in its place.
      const contents = (r: GradingRules, list: typeof categories) => [
        r.latePercentPerDay,
        r.missingPercent,
        list.map((c, i) => [c.id ?? before.categories[i]?.id, c.name, c.weight, c.dropLowest]),
      ];
      refuseStaleList(
        { version: JSON.stringify(before), contents: contents(before, before.categories) },
        contents(rules, categories),
        version,
      );
      // Each category sent is the class's own with its ID, else with its name, else a new one.
      const left = new Map(before.categories.map((c) => [c.id, c]));
      const known = categories.map(({ id }) => (id && left.delete(id) ? id : undefined));
      const next = categories.map((c, i) => {
        const id = known[i] ?? [...left.values()].find((k) => sameCategoryName(k.name, c.name))?.id;
        if (id) left.delete(id);
        return { ...c, id: id ?? `category-${randomUUID()}` };
      });
      const shares = (list: typeof next) =>
        list.map(({ id, name, weight }) => ({ id, name, weight }));
      if (
        !mayChangeCategories &&
        JSON.stringify(shares(next)) !== JSON.stringify(shares(before.categories))
      )
        throw new ORPCError("FORBIDDEN", {
          message: "The school keeps grade categories from teachers.",
        });
      const settings = (r: GradingRules, list: typeof next): GradingSettings => ({
        latePercentPerDay: r.latePercentPerDay,
        missingPercent: r.missingPercent,
        dropLowest: Object.fromEntries(list.map((c) => [c.id, c.dropLowest])),
        categories: shares(list),
      });
      const was = settings(before, before.categories);
      const after = settings(rules, next);
      const changed = JSON.stringify(was) !== JSON.stringify(after);
      if (changed) await keepClosedRules(tx, schoolId, sectionId, before);
      const removed = [...left.keys()];
      if (removed.length) {
        // Waits for work being saved in them (saveLineItemIn), and makes new work wait for this.
        await tx.select().from(t.category).where(inArray(t.category.id, removed)).for("update");
        const used = await tx
          .selectDistinct({ id: t.lineItem.categoryId })
          .from(t.lineItem)
          .where(inArray(t.lineItem.categoryId, removed));
        if (used.length)
          throw new ORPCError("BAD_REQUEST", {
            message: "Move a category's assignments to another one before you remove it.",
            data: { reason: "categoryInUse", ids: used.map((u) => u.id) },
          });
        await tx.delete(t.category).where(inArray(t.category.id, removed));
      }
      const k = t.category;
      await tx
        .insert(k)
        .values(next.map((c, position) => ({ ...c, position, schoolId, sectionId })))
        .onConflictDoUpdate({
          target: k.id,
          set: {
            name: excluded(k.name),
            weight: excluded(k.weight),
            dropLowest: excluded(k.dropLowest),
            position: excluded(k.position),
          },
        });
      await tx
        .insert(t.gradingRules)
        .values({ schoolId, sectionId, ...rules })
        .onConflictDoUpdate({ target: t.gradingRules.sectionId, set: rules });
      return {
        result: undefined,
        audit: !changed
          ? null
          : {
              schoolId,
              actorId: context.viewer.id,
              action: "gradingRules.changed",
              subjectId: sectionId,
              before: was,
              after,
            },
      };
    });
  }),

  standardCategories: os.gradebook.standardCategories.handler(async ({ context }) => {
    can.changeSchoolSettings(context.viewer);
    const { gradeCategories, teachersChangeCategories } = await school(context.db);
    return {
      categories: gradeCategories,
      teachersMayChange: teachersChangeCategories,
      version: listVersion(gradeCategories),
    };
  }),

  setStandardCategories: os.gradebook.setStandardCategories.handler(async ({ context, input }) => {
    can.changeSchoolSettings(context.viewer);
    return context.db.transaction(async (tx) => {
      const [row] = await tx.select().from(t.school).for("no key update");
      const stored = listVersion(mustExist(row).gradeCategories);
      const sent = listVersion(input.categories);
      refuseStaleList({ version: stored, contents: stored }, sent, input.version);
      await tx.update(t.school).set({ gradeCategories: input.categories });
      return { version: sent };
    });
  }),

  setTeachersChangeCategories: os.gradebook.setTeachersChangeCategories.handler(
    async ({ context, input }) => {
      can.changeSchoolSettings(context.viewer);
      await context.db.update(t.school).set({ teachersChangeCategories: input.on });
    },
  ),

  setFinalGrade: os.gradebook.setFinalGrade.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const { sectionId, studentId, percent } = input;
    await can.gradeWork(context, sectionId, studentId);
    if (!(await wasStudentOf(db, sectionId, studentId))) throw new ORPCError("NOT_FOUND");
    const { periodId, startsOn } = await scaleAndPeriod(db, input.gradingPeriodId);
    if (!periodId || !startsOn) throw new ORPCError("NOT_FOUND");
    // A period that began after they left has no grade to give (issue 947).
    const [student] = await db.select().from(t.person).where(eq(t.person.id, studentId));
    if (student?.leftOn && startsOn >= student.leftOn)
      throw new ORPCError("BAD_REQUEST", { message: "The student had left the school by then." });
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
    const period = await scaleAndPeriod(db);
    const [book, finals] = await Promise.all([
      bookOf(db, sectionIds, period, input.studentId, view.seesHeld ? undefined : context.today),
      finalGradesOf(db, sectionIds, period.periodId, input.studentId),
    ]);
    return sectionIds.map((sectionId) => {
      const sectionBook = forSection(book, sectionId);
      const own = sectionBook.results.filter((r) => view.seesHeld || book.posted.has(r.lineItemId));
      const final = finals(sectionId, input.studentId);
      return {
        sectionId,
        points: gradeTrend(sectionBook, own, final, context.today),
        change: gradeMove(sectionBook, own, final, context.today),
      };
    });
  }),

  glance: os.gradebook.glance.handler(async ({ context, input }) => {
    const { db } = context;
    const section = await readableSection(context, input.sectionId);
    const { scale, ...period } = await scaleAndPeriod(db);
    const [book, finals] = await Promise.all([
      bookOf(db, [section.id], period),
      finalGradesOf(db, [section.id], period.periodId),
    ]);
    const students = await studentsOf(db, section.studentIds, period.listedOn);
    const glance = classGlance(forSection(book, section.id), students, scale, (id) =>
      finals(section.id, id),
    );
    return { section, ...glance };
  }),
};
