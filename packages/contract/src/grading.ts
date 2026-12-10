// Grading rules shared by the server and the fake school, so both compute the same grade (issue 129).
import type { Category, LineItem, Result, School } from "./schemas.ts";

/** The work of the grading period `today` falls in; all work when today is outside every period. */
export function currentPeriodItems<T extends Pick<LineItem, "gradingPeriodId">>(
  lineItems: T[],
  periods: School["gradingPeriods"],
  today: string,
) {
  const period = periods.find((p) => p.startsOn <= today && today <= p.endsOn);
  return period ? lineItems.filter((li) => li.gradingPeriodId === period.id) : lineItems;
}

/** Does this result count toward the grade? Missing work counts as zero; excused and ungraded work don't count. */
export function counts(result: Result) {
  return result.status === "missing" || (result.score !== null && result.status !== "excused");
}

/**
 * Weighted percent for one student in one section. Categories with nothing graded
 * yet drop out and the other weights scale up. Null when nothing counts yet.
 */
export function weightedPercent(
  categories: Category[],
  lineItems: LineItem[],
  results: Result[],
): number | null {
  const itemById = new Map(lineItems.map((item) => [item.id, item]));
  let weighted = 0;
  let weightUsed = 0;
  for (const category of categories) {
    let earned = 0;
    let possible = 0;
    for (const result of results) {
      const item = itemById.get(result.lineItemId);
      if (!item || item.categoryId !== category.id || !counts(result)) continue;
      earned += result.score ?? 0;
      possible += item.pointsPossible;
    }
    if (possible === 0) continue;
    weighted += (earned / possible) * category.weight;
    weightUsed += category.weight;
  }
  return weightUsed === 0 ? null : Math.round((weighted / weightUsed) * 1000) / 10;
}

export function letterFor(percent: number | null, scale: School["scoreScale"]) {
  if (percent === null) return null;
  return scale.find((step) => percent >= step.min)?.label ?? scale.at(-1)?.label ?? null;
}
