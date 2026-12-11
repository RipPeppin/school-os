import { dueAtFor } from "./assignments.ts";
import type { Category, DueDate, LineItem, Result } from "./modules/gradebook.ts";
import type { GradingRules, School } from "./schemas.ts";

// The school's grading rules, shared by the server and the fake school so both grade alike (issue 129).

/** The grading period a day falls in; between periods the last one that started, else the first. */
export function periodOn(periods: School["gradingPeriods"], day: string) {
  return (
    periods.find((p) => p.startsOn <= day && day <= p.endsOn) ??
    periods.findLast((p) => p.startsOn <= day) ??
    periods[0]
  );
}

/**
 * Would this change to a line item break a closed grading period? A closed period's grades are
 * read-only, so its points possible, which scale them, are too (issue 22). Its line items stay in it,
 * so a due date moved to an open period can't unlock the points.
 */
export function lockedByClosedPeriod(
  periods: readonly { id: string; endsOn: string }[],
  today: string,
  was: Pick<LineItem, "gradingPeriodId" | "pointsPossible">,
  next: Pick<LineItem, "gradingPeriodId" | "pointsPossible">,
) {
  const closed = (id: string) => periods.some((p) => p.id === id && p.endsOn < today);
  return (
    (closed(was.gradingPeriodId) && next.gradingPeriodId !== was.gradingPeriodId) ||
    (next.pointsPossible !== was.pointsPossible &&
      (closed(was.gradingPeriodId) || closed(next.gradingPeriodId)))
  );
}

/** Does this result count toward the grade? Missing work counts as zero; excused and ungraded work don't count. */
export function counts(result: Result) {
  return result.status === "missing" || (result.score !== null && result.status !== "excused");
}

/** No late penalty, and missing work counts as zero. */
export const noRules: GradingRules = { latePercentPerDay: 0, missingPercent: 0 };

const DAY_MS = 86_400_000;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Whole days (a part day counts as one) between the due time and when the student handed it in. */
export function daysLate(result: Result, dueAt: string) {
  if (!result.submittedAt || result.submittedAt <= dueAt) return 0;
  // Both are school wall times without a zone. Read as UTC so a daylight-saving change in the
  // machine's own zone (a browser's, for the fake school) doesn't add or take away an hour.
  const wall = (at: string) => Date.parse(`${at.slice(0, 10)}T${at.slice(11, 19) || "00:00:00"}Z`);
  return Math.ceil((wall(result.submittedAt) - wall(dueAt)) / DAY_MS);
}

/**
 * The score a result counts as under the class's rules (issue 204), or null when it doesn't count.
 * A teacher's score wins; missing work without one gets the missing score; late work loses the late
 * percent of the points possible for each day late from the student's own due date (`ownDueDates`),
 * never below zero.
 */
export function countedScore(
  result: Result,
  item: LineItem,
  rules: GradingRules,
  dueDates: readonly DueDate[],
) {
  if (!counts(result)) return null;
  if (result.score === null) return round2((item.pointsPossible * rules.missingPercent) / 100);
  const late = daysLate(result, dueAtFor(item, result.studentId, dueDates));
  const penalty = (item.pointsPossible * rules.latePercentPerDay * late) / 100;
  return Math.max(0, round2(result.score - penalty));
}

/**
 * Weighted percent for one student in one section. Each category drops its lowest scores (by percent,
 * always keeping one), then categories with nothing graded yet drop out and the other weights scale
 * up. Null when nothing counts yet.
 */
export function weightedPercent(
  categories: Category[],
  lineItems: LineItem[],
  results: Result[],
  rules: GradingRules,
  dueDates: readonly DueDate[],
): number | null {
  const itemById = new Map(lineItems.map((item) => [item.id, item]));
  let weighted = 0;
  let weightUsed = 0;
  for (const category of categories) {
    const scores: { earned: number; possible: number }[] = [];
    for (const result of results) {
      const item = itemById.get(result.lineItemId);
      if (!item || item.categoryId !== category.id) continue;
      const earned = countedScore(result, item, rules, dueDates);
      if (earned !== null) scores.push({ earned, possible: item.pointsPossible });
    }
    if (scores.length === 0) continue;
    scores.sort((a, b) => a.earned / a.possible - b.earned / b.possible);
    const kept = scores.slice(Math.min(category.dropLowest, scores.length - 1));
    const earned = kept.reduce((n, s) => n + s.earned, 0);
    const possible = kept.reduce((n, s) => n + s.possible, 0);
    weighted += (earned / possible) * category.weight;
    weightUsed += category.weight;
  }
  return weightUsed === 0 ? null : Math.round((weighted / weightUsed) * 1000) / 10;
}

export function letterFor(percent: number | null, scale: School["scoreScale"]) {
  if (percent === null) return null;
  return scale.find((step) => percent >= step.min)?.label ?? scale.at(-1)?.label ?? null;
}

/** One class's grading inputs: what weightedPercent needs besides a student's results. */
interface SectionBook {
  categories: Category[];
  lineItems: LineItem[];
  rules: GradingRules;
  dueDates: readonly DueDate[];
}

/** A student's three most recently graded results with their line items, newest first. */
export function recentGrades(results: Result[], lineItems: LineItem[]) {
  return results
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
}

/**
 * A student's average in one class on each day it changed, from the results they may see. A teacher's
 * final grade is the whole line instead, ending `today`, so the line never jumps to it (issue 203).
 */
export function gradeTrend(
  book: SectionBook,
  own: Result[],
  final: number | undefined,
  today: string,
): { date: string; percent: number }[] {
  const { categories, lineItems, rules, dueDates } = book;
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
  if (final === undefined) return points;
  const days = [...new Set([...points.map((p) => p.date), today])].sort();
  return days.map((date) => ({ date, percent: final }));
}

/** The class glance flags a student below this average, or with this much missing work. */
const STRUGGLING = { belowPercent: 75, missingAtLeast: 2 };

/**
 * A class at a glance: the grade spread, who is falling behind, the three hardest pieces of work and
 * the work most often missing. `finalOf` gives a teacher's final grade, which replaces the calculated
 * one (issue 309).
 */
export function classGlance<S extends { id: string }>(
  book: SectionBook & { results: Result[] },
  students: S[],
  scale: School["scoreScale"],
  finalOf: (studentId: string) => number | undefined,
) {
  const { categories, lineItems, results, rules, dueDates } = book;
  const perStudent = students.map((student) => {
    const own = results.filter((r) => r.studentId === student.id);
    return {
      student,
      percent: finalOf(student.id) ?? weightedPercent(categories, lineItems, own, rules, dueDates),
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
    .flatMap((lineItem) => {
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
      missing: results.filter((r) => r.lineItemId === lineItem.id && r.status === "missing").length,
    }))
    .filter((x) => x.missing > 0)
    .sort((a, b) => b.missing - a.missing);
  return { distribution, struggling, hardest, missingByItem };
}
