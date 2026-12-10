// The gradebook (issue 129): weighted grades this grading period, served from Postgres with the
// same rules as packages/fake-data. The student and their guardians never see a held score.
import { implement } from "@orpc/server";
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
import { asc, eq, inArray } from "drizzle-orm";
import { type Context, can, childrenOf, schoolToday, viewer } from "./access.ts";
import { present, saveResult, sectionOf, toResult } from "./assignments.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = implement(contract).$context<Context>();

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
