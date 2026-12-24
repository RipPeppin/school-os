// Rubrics (issue 195): criteria with point levels on an assignment. While grading, a teacher picks
// one level per criterion; the picked points fill the score, which the teacher can still change.
import * as z from "zod";

const title = z.string().trim().min(1).max(200);

export const RubricCriterion = z.object({
  title,
  /** Best first, as teachers usually write them. */
  levels: z
    .array(z.object({ title, points: z.number().min(0).max(1000) }))
    .min(1)
    .max(6),
});
export type RubricCriterion = z.infer<typeof RubricCriterion>;

export const Rubric = z.object({
  assignmentId: z.string(),
  criteria: z.array(RubricCriterion).min(1).max(20),
  /** Only for those who may save over it. */
  version: z.string().optional(),
});
export type Rubric = z.infer<typeof Rubric>;

/** No criteria removes the rubric. */
export const RubricDraft = z.object({
  assignmentId: z.string(),
  criteria: z.array(RubricCriterion).max(20),
  /** The version the builder opened with; `""` when there was no rubric yet. */
  version: z.string().optional(),
});
export type RubricDraft = z.infer<typeof RubricDraft>;

/** The picked level of each criterion, in order; null where none is picked yet. */
export const RubricPicks = z.array(z.number().int().min(0).nullable()).max(20);
export type RubricPicks = z.infer<typeof RubricPicks>;

/** The most a rubric gives: the best level of each criterion. */
export const rubricPoints = (criteria: readonly RubricCriterion[]) =>
  criteria.reduce((sum, c) => sum + Math.max(...c.levels.map((l) => l.points)), 0);

/** The points of the picked levels. */
export const pickedPoints = (criteria: readonly RubricCriterion[], picks: RubricPicks) =>
  criteria.reduce((sum, c, i) => {
    const pick = picks[i];
    return sum + (pick == null ? 0 : (c.levels[pick]?.points ?? 0));
  }, 0);

/** Picks that fit the rubric: one per criterion, each naming a level it has. */
export const picksFit = (criteria: readonly RubricCriterion[], picks: RubricPicks) =>
  picks.length === criteria.length &&
  picks.every((p, i) => p == null || p < (criteria[i]?.levels.length ?? 0));
