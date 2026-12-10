// The gradebook on PostgreSQL (issue 129): weighted categories, the school's score scale, grading
// periods, missing/late/excused flags and held vs posted work. The grading rules are the contract's
// (grading.ts), shared with the fake school; the access rules are access.ts's (docs/privacy.md).
import { implement, ORPCError } from "@orpc/server";
import {
  contract,
  hasRole,
  type LineItem,
  LineItem as LineItemSchema,
  letterFor,
  periodOn,
  type PersonId,
  type Result,
  type SectionId,
  weightedPercent,
} from "@school-os/contract";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import {
  type Context,
  can,
  isStudentOf,
  present,
  schoolNow,
  schoolToday,
  sectionOf,
  viewer,
} from "./access.ts";
import * as audit from "./audit.ts";
import { sectionsWhere, toPerson } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = implement(contract).$context<Context>();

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

export const toResult = ({ comment, ...r }: typeof t.result.$inferSelect): Result => ({
  ...r,
  ...(comment !== null && { comment }),
});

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
 * Writes one gradebook result and, when the score changes, an audit entry in the same transaction
 * (ADR 0007), so every grade edit is traceable. Used by the gradebook grid and the grading queue.
 */
export async function writeResult(
  db: SchoolDb,
  w: {
    schoolId: string;
    actorId: PersonId;
    lineItemId: string;
    studentId: PersonId;
    before: Result | null;
    values: Pick<Result, "score" | "status" | "gradedAt"> & { comment: string | null };
  },
) {
  return db.transaction(async (tx) => {
    const [r] = await tx
      .insert(t.result)
      .values({
        id: `${w.lineItemId}-${w.studentId}`,
        schoolId: w.schoolId,
        lineItemId: w.lineItemId,
        studentId: w.studentId,
        submittedAt: null,
        ...w.values,
      })
      .onConflictDoUpdate({ target: [t.result.lineItemId, t.result.studentId], set: w.values })
      .returning();
    const before = w.before?.score ?? null;
    if (before !== w.values.score)
      await audit.record(tx, {
        schoolId: w.schoolId,
        actorId: w.actorId,
        action: "grade.changed",
        subjectId: w.studentId,
        assignmentId: w.lineItemId,
        before,
        after: w.values.score,
      });
    if (!r) throw new ORPCError("INTERNAL_SERVER_ERROR");
    return toResult(r);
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
  },
  /** Set only when the line item is new. */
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

const isStaff = (p: Parameters<typeof hasRole>[0]) => hasRole(p, "teacher") || hasRole(p, "admin");

async function scaleAndPeriod(db: SchoolDb, gradingPeriodId?: string) {
  const [[school], periods, today] = await Promise.all([
    db.select({ scoreScale: t.school.scoreScale }).from(t.school),
    db.select().from(t.gradingPeriod).orderBy(asc(t.gradingPeriod.startsOn)),
    schoolToday(db),
  ]);
  return {
    scale: school?.scoreScale ?? [],
    periodId: gradingPeriodId ?? periodOn(periods, today)?.id ?? "",
  };
}

/** Categories, one grading period's work (due first, as the fake school orders it) and its results. */
async function bookOf(
  db: SchoolDb,
  sectionIds: SectionId[],
  periodId: string,
  studentId?: PersonId,
) {
  const [categories, items] = await Promise.all([
    db.select().from(t.category).where(inArray(t.category.sectionId, sectionIds)),
    db
      .select()
      .from(t.lineItem)
      .where(
        and(inArray(t.lineItem.sectionId, sectionIds), eq(t.lineItem.gradingPeriodId, periodId)),
      ),
  ]);
  items.sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.id.localeCompare(b.id));
  const results = items.length
    ? await db
        .select()
        .from(t.result)
        .where(
          and(
            inArray(
              t.result.lineItemId,
              items.map((i) => i.id),
            ),
            studentId ? eq(t.result.studentId, studentId) : undefined,
          ),
        )
    : [];
  const order = new Map(items.map((li, i) => [li.id, i]));
  results.sort(
    (a, b) =>
      (order.get(a.lineItemId) ?? 0) - (order.get(b.lineItemId) ?? 0) ||
      a.studentId.localeCompare(b.studentId),
  );
  const posted = new Set(items.filter((i) => i.posted).map((i) => i.id));
  return {
    categories,
    lineItems: items.map((row) => toLineItem(row)),
    results: results.map(toResult),
    posted,
  };
}

type Book = Awaited<ReturnType<typeof bookOf>>;
const forSection = (book: Book, sectionId: string) => {
  const lineItems = book.lineItems.filter((li) => li.sectionId === sectionId);
  const ids = new Set(lineItems.map((li) => li.id));
  return {
    categories: book.categories.filter((c) => c.sectionId === sectionId),
    lineItems,
    results: book.results.filter((r) => ids.has(r.lineItemId)),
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

async function readableSection(context: Context, sectionId: SectionId) {
  const viewing = await viewer(context);
  const section = await sectionOf(context.db, sectionId);
  await can.readWork(context.db, viewing, sectionId);
  return section;
}

export const gradebook = {
  studentGrades: os.gradebook.studentGrades.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    await can.seeStudentWork(db, viewing, input.studentId);
    const sections = await sectionsWhere(
      db,
      (
        await db
          .select({ id: t.sectionMember.sectionId })
          .from(t.sectionMember)
          .where(
            and(eq(t.sectionMember.personId, input.studentId), eq(t.sectionMember.kind, "student")),
          )
      ).map((r) => r.id),
    );
    if (!sections.length) return [];
    const { scale, periodId } = await scaleAndPeriod(db, input.gradingPeriodId);
    const book = await bookOf(
      db,
      sections.map((s) => s.id),
      periodId,
      input.studentId,
    );
    const teacherIds = [...new Set(sections.flatMap((s) => s.teacherIds))];
    const teachers = teacherIds.length
      ? await db.select().from(t.person).where(inArray(t.person.id, teacherIds))
      : [];
    const nameOf = new Map(teachers.map((p) => [p.id, `${p.givenName} ${p.familyName}`]));
    return sections.map((section) => {
      const { categories, lineItems, results } = forSection(book, section.id);
      // Students and parents see held work only once the teacher posts it; missing work still shows.
      const shown = isStaff(viewing)
        ? results
        : results.filter((r) => book.posted.has(r.lineItemId));
      const percent = weightedPercent(categories, lineItems, shown);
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
        recent,
      };
    });
  }),

  section: os.gradebook.section.handler(async ({ context, input }) => {
    const { db } = context;
    const section = await readableSection(context, input.sectionId);
    const { periodId } = await scaleAndPeriod(db, input.gradingPeriodId);
    const { categories, lineItems, results } = await bookOf(db, [section.id], periodId);
    const students = await studentsOf(db, section.studentIds);
    const averages = Object.fromEntries(
      students.map((s) => [
        s.id,
        weightedPercent(
          categories,
          lineItems,
          results.filter((r) => r.studentId === s.id),
        ),
      ]),
    );
    return { section, categories, lineItems, students, results, averages };
  }),

  setResult: os.gradebook.setResult.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const viewing = await viewer(context);
    const item = await lineItemFor(db, input.lineItemId);
    await can.gradeWork(db, viewing, item.sectionId, input.studentId);
    if (!(await isStudentOf(db, item.sectionId, input.studentId))) throw new ORPCError("NOT_FOUND");
    const before = await resultOf(db, item.id, input.studentId);
    const status =
      input.status ?? (input.score === null ? (before?.status ?? "notSubmitted") : "graded");
    const gradedAt = input.score === null ? (before?.gradedAt ?? null) : await schoolNow(db);
    return writeResult(db, {
      schoolId,
      actorId: viewing.id,
      lineItemId: item.id,
      studentId: input.studentId,
      before,
      values: { score: input.score, status, gradedAt, comment: before?.comment ?? null },
    });
  }),

  trend: os.gradebook.trend.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    await can.seeStudentWork(db, viewing, input.studentId);
    const sectionIds = (
      await db
        .select({ id: t.sectionMember.sectionId })
        .from(t.sectionMember)
        .where(
          and(eq(t.sectionMember.personId, input.studentId), eq(t.sectionMember.kind, "student")),
        )
    ).map((r) => r.id);
    if (!sectionIds.length) return [];
    const { periodId } = await scaleAndPeriod(db);
    const book = await bookOf(db, sectionIds, periodId, input.studentId);
    return sectionIds.map((sectionId) => {
      const { categories, lineItems, results } = forSection(book, sectionId);
      const own = results.filter((r) => isStaff(viewing) || book.posted.has(r.lineItemId));
      // Missing work counts from its due date; graded work from when it was graded.
      const dateOf = (r: Result) =>
        r.status === "missing"
          ? lineItems.find((li) => li.id === r.lineItemId)?.dueAt.slice(0, 10)
          : r.gradedAt?.slice(0, 10);
      const dates = [...new Set(own.map(dateOf).filter((d): d is string => Boolean(d)))].sort();
      const points = dates.flatMap((date) => {
        const p = weightedPercent(
          categories,
          lineItems,
          own.filter((r) => (dateOf(r) ?? "9999") <= date),
        );
        return p === null ? [] : [{ date, percent: p }];
      });
      return { sectionId, points };
    });
  }),

  glance: os.gradebook.glance.handler(async ({ context, input }) => {
    const { db } = context;
    const section = await readableSection(context, input.sectionId);
    const { scale, periodId } = await scaleAndPeriod(db);
    const { categories, lineItems, results } = await bookOf(db, [section.id], periodId);
    const perStudent = (await studentsOf(db, section.studentIds)).map((student) => {
      const own = results.filter((r) => r.studentId === student.id);
      return {
        student,
        percent: weightedPercent(categories, lineItems, own),
        missing: own.filter((r) => r.status === "missing").length,
      };
    });
    const distribution = scale.map(({ label }) => ({
      letter: label,
      count: perStudent.filter((s) => letterFor(s.percent, scale) === label).length,
    }));
    const struggling = perStudent
      .filter((s) => (s.percent !== null && s.percent < 75) || s.missing >= 2)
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
