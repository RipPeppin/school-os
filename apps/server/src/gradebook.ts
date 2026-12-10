// The gradebook (issue 129): weighted grades this grading period, served from Postgres with the
// same rules as packages/fake-data. The student and their guardians never see a held score.
import { implement, ORPCError } from "@orpc/server";
import {
  contract,
  currentPeriodItems,
  heldResult,
  LineItem,
  letterFor,
  Person,
  type Result,
  weightedPercent,
} from "@school-os/contract";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import {
  type Context,
  can,
  childrenOf,
  isStudentOf,
  present,
  schoolNow,
  schoolToday,
  sectionOf,
  viewer,
} from "./access.ts";
import * as audit from "./audit.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = implement(contract).$context<Context>();

// The gradebook owns line_item, result and category (ADR 0005). Other modules (assignments) read and
// write them only through the functions below.
export const toResult = ({ comment, ...r }: typeof t.result.$inferSelect): Result => ({
  ...r,
  ...(comment !== null && { comment }),
});

export async function lineItemFor(db: SchoolDb, id: string) {
  const [row] = await db.select().from(t.lineItem).where(eq(t.lineItem.id, id));
  if (!row) throw new ORPCError("NOT_FOUND");
  return row;
}

export async function resultOf(db: SchoolDb, lineItemId: string, studentId: string) {
  const [row] = await db
    .select()
    .from(t.result)
    .where(and(eq(t.result.lineItemId, lineItemId), eq(t.result.studentId, studentId)));
  return row ? toResult(row) : null;
}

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

/** A student handed work in: graded or excused work keeps its status. Runs in the caller's transaction. */
export async function recordHandIn(
  tx: Pick<SchoolDb, "insert">,
  input: {
    schoolId: string;
    lineItemId: string;
    studentId: string;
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
  return toResult(r!);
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
    return row!;
  }
  const [row] = await db
    .insert(t.lineItem)
    .values({
      ...values,
      ...created,
      id: `assignment-${crypto.randomUUID()}`,
      schoolId,
    })
    .returning();
  return row!;
}

/** Post or hold a line item's scores. */
export async function setLineItemPosted(db: SchoolDb, id: string, posted: boolean) {
  const [row] = await db
    .update(t.lineItem)
    .set({ posted })
    .where(eq(t.lineItem.id, id))
    .returning();
  return row!;
}

/** Categories, this period's work (soonest due first) and results of one class. */
async function bookOf(db: SchoolDb, sectionId: string) {
  const [categories, items, periods, today] = await Promise.all([
    db.select().from(t.category).where(eq(t.category.sectionId, sectionId)),
    db.select().from(t.lineItem).where(eq(t.lineItem.sectionId, sectionId)),
    db.select().from(t.gradingPeriod),
    schoolToday(db),
  ]);
  const rows = currentPeriodItems(items, periods, today).sort((a, b) =>
    a.dueAt.localeCompare(b.dueAt),
  );
  const posted = new Map(rows.map((li) => [li.id, li.posted]));
  const lineItems = rows.map(({ attachments: _a, submission: _s, posted: _p, ...li }) =>
    LineItem.parse(present(li)),
  );
  const results =
    rows.length === 0
      ? []
      : (
          await db
            .select()
            .from(t.result)
            .where(
              inArray(
                t.result.lineItemId,
                rows.map((r) => r.id),
              ),
            )
        ).map(toResult);
  return { categories, lineItems, results, posted };
}

async function scoreScale(db: SchoolDb) {
  const [school] = await db.select({ scale: t.school.scoreScale }).from(t.school);
  return school!.scale;
}

async function people(db: SchoolDb, ids: string[]) {
  const rows = ids.length ? await db.select().from(t.person).where(inArray(t.person.id, ids)) : [];
  const byId = new Map(rows.map((p) => [p.id, Person.parse(present(p))]));
  return ids.map((id) => byId.get(id)!);
}

/** Sections the student is in, in the order the fake school lists them. */
async function sectionsOfStudent(db: SchoolDb, studentId: string) {
  const rows = await db
    .select({ id: t.sectionMember.sectionId })
    .from(t.sectionMember)
    .innerJoin(t.section, eq(t.section.id, t.sectionMember.sectionId))
    .where(eq(t.sectionMember.personId, studentId))
    .orderBy(asc(t.section.id));
  return Promise.all(rows.map((r) => sectionOf(db, r.id)));
}

/** The student and their guardians see held work without score or comment. */
async function asFamilySees(
  db: SchoolDb,
  viewerId: string,
  studentId: string,
  results: Result[],
  posted: Map<string, boolean>,
) {
  const family =
    viewerId === studentId || (await childrenOf(db, viewerId)).some((c) => c.id === studentId);
  return family ? results.map((r) => (posted.get(r.lineItemId) ? r : heldResult(r))) : results;
}

async function readableSection(context: Context, sectionId: string) {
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
    const scale = await scoreScale(db);
    return Promise.all(
      (await sectionsOfStudent(db, input.studentId)).map(async (section) => {
        const book = await bookOf(db, section.id);
        const results = await asFamilySees(
          db,
          viewing.id,
          input.studentId,
          book.results.filter((r) => r.studentId === input.studentId),
          book.posted,
        );
        const percent = weightedPercent(book.categories, book.lineItems, results);
        const teachers = await people(db, section.teacherIds);
        return {
          section,
          teacherNames: teachers.map((p) => `${p.givenName} ${p.familyName}`),
          percent,
          letter: letterFor(percent, scale),
          missingCount: results.filter((r) => r.status === "missing").length,
          recent: results
            .filter((r) => r.gradedAt)
            .sort((a, b) => b.gradedAt!.localeCompare(a.gradedAt!))
            .slice(0, 3)
            .map((result) => ({
              result,
              lineItem: book.lineItems.find((li) => li.id === result.lineItemId)!,
            })),
        };
      }),
    );
  }),

  section: os.gradebook.section.handler(async ({ context, input }) => {
    const section = await readableSection(context, input.sectionId);
    const { categories, lineItems, results } = await bookOf(context.db, section.id);
    const students = (await people(context.db, section.studentIds)).sort((a, b) =>
      a.familyName.localeCompare(b.familyName),
    );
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

  setResult: os.gradebook.setResult.handler(({ context, input }) => saveResult(context, input)),

  trend: os.gradebook.trend.handler(async ({ context, input }) => {
    const { db } = context;
    const viewing = await viewer(context);
    await can.seeStudentWork(db, viewing, input.studentId);
    return Promise.all(
      (await sectionsOfStudent(db, input.studentId)).map(async (section) => {
        const { categories, lineItems, results, posted } = await bookOf(db, section.id);
        const own = await asFamilySees(
          db,
          viewing.id,
          input.studentId,
          results.filter((r) => r.studentId === input.studentId),
          posted,
        );
        // Missing work counts from its due date; graded work from when it was graded.
        const dateOf = (r: Result) =>
          r.status === "missing"
            ? lineItems.find((li) => li.id === r.lineItemId)!.dueAt.slice(0, 10)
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
        return { sectionId: section.id, points };
      }),
    );
  }),

  glance: os.gradebook.glance.handler(async ({ context, input }) => {
    const { db } = context;
    const section = await readableSection(context, input.sectionId);
    const [{ categories, lineItems, results }, scale, students] = await Promise.all([
      bookOf(db, section.id),
      scoreScale(db),
      people(db, section.studentIds),
    ]);
    const perStudent = students.map((student) => {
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
      .flatMap((lineItem) => {
        const scored = results.filter((r) => r.lineItemId === lineItem.id && r.score !== null);
        if (scored.length === 0) return [];
        const total = scored.reduce((n, r) => n + r.score!, 0);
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
