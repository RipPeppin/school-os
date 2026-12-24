// Rubrics (issue 195). Who may read
// and change them is access.ts's. A rubric's total becomes its assignment's points through the gradebook.
// Picks only fill the grading form: the score the teacher then saves is audited as grade.changed.
import { ORPCError } from "@orpc/server";
import { isScheduled, picksFit, rubricPoints } from "@school-os/contract";
import { and, eq, inArray } from "drizzle-orm";
import { authed, can, ownStudentId } from "./access.ts";
import { wasStudentOf } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import {
  graderOf,
  guardClosed,
  lineItemFor,
  lockWork,
  lockWorkToChange,
  refuseAfterLeaving,
  savesGrading,
  setLineItemPoints,
} from "./gradebook.ts";
import { contentsVersion, NONE, refuseStaleList } from "./versions.ts";

const os = authed;

async function rubricOf(db: SchoolDb, lineItemId: string) {
  const [row] = await db.select().from(t.rubric).where(eq(t.rubric.lineItemId, lineItemId));
  return row ? { assignmentId: row.lineItemId, criteria: row.criteria } : null;
}

/** The criteria are the rubric's version (issue 983). No rubric, or no criteria to save: `NONE`. */
const versionOfRubric = (criteria: readonly unknown[] | undefined) =>
  criteria?.length ? contentsVersion(criteria) : NONE;

export const rubrics = {
  get: os.rubrics.get.handler(async ({ context, input }) => {
    const { db } = context;
    const row = await lineItemFor(db, input.assignmentId);
    const studentId = input.studentId ?? ownStudentId(context.viewer);
    if (!studentId) {
      await can.readWork(context, row.sectionId);
      const rubric = await rubricOf(db, row.id);
      // Only for those who may save over it.
      if (!rubric || !(await savesGrading(context, row))) return { rubric, picks: null };
      return { rubric: { ...rubric, version: versionOfRubric(rubric.criteria) }, picks: null };
    }
    const view = await can.studentWork(context, studentId);
    if (!view.sectionIds.includes(row.sectionId)) throw new ORPCError("FORBIDDEN");
    // Work scheduled for a later day stays hidden from students and parents (issue 198).
    if (!view.seesHeld && isScheduled(row, context.today)) throw new ORPCError("NOT_FOUND");
    const rubric = await rubricOf(db, row.id);
    // The posted flag comes from the same statement as the picks: read apart, a teacher who holds the
    // work and changes them in between would have the new picks shown as posted.
    const [picked] = await db
      .select({ picks: t.rubricPicks.picks, posted: t.lineItem.posted })
      .from(t.rubricPicks)
      .innerJoin(t.lineItem, eq(t.lineItem.id, t.rubricPicks.lineItemId))
      .where(and(eq(t.rubricPicks.lineItemId, row.id), eq(t.rubricPicks.studentId, studentId)));
    // Picked levels are held from the student and parents until the grades are posted.
    if (!picked || (!view.seesHeld && !picked.posted)) return { rubric, picks: null };
    return { rubric, picks: picked.picks };
  }),

  save: os.rubrics.save.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const { criteria, version } = input;
    const found = await lineItemFor(db, input.assignmentId);
    await can.gradeWork(context, found.sectionId);
    if (found.submission === "quiz")
      throw new ORPCError("BAD_REQUEST", { message: "A quiz is marked by its questions." });
    const total = rubricPoints(criteria);
    if (criteria.length > 0 && !(total > 0))
      throw new ORPCError("BAD_REQUEST", { message: "Give at least one level some points." });
    const grader = graderOf(context);
    return db.transaction(async (tx) => {
      // Saves of one assignment's rubric take turns; assessments wait for the rubric row.
      const row = await lockWorkToChange(tx, found.id);
      // Before the comparison: who may not change a closed quarter is told that, and no version.
      await guardClosed(tx, grader, row.sectionId, row.gradingPeriodId);
      const mine = versionOfRubric(criteria);
      if (version !== undefined) {
        const now = versionOfRubric((await rubricOf(tx, row.id))?.criteria);
        refuseStaleList({ version: now, contents: now }, mine, version);
      }
      if (criteria.length === 0) {
        // Its picks go with it.
        await tx.delete(t.rubric).where(eq(t.rubric.lineItemId, row.id));
        return null;
      }
      await setLineItemPoints(tx, grader, row, total);
      await tx
        .insert(t.rubric)
        .values({ lineItemId: row.id, schoolId, criteria })
        .onConflictDoUpdate({ target: t.rubric.lineItemId, set: { criteria } });
      // Picks made against the old criteria may no longer fit.
      const picked = await tx
        .select()
        .from(t.rubricPicks)
        .where(eq(t.rubricPicks.lineItemId, row.id));
      const misfits = picked.filter((p) => !picksFit(criteria, p.picks)).map((p) => p.studentId);
      if (misfits.length > 0)
        await tx
          .delete(t.rubricPicks)
          .where(
            and(eq(t.rubricPicks.lineItemId, row.id), inArray(t.rubricPicks.studentId, misfits)),
          );
      return { assignmentId: row.id, criteria, version: mine };
    });
  }),

  assess: os.rubrics.assess.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const { studentId, picks } = input;
    const row = await lineItemFor(db, input.assignmentId);
    await can.gradeWork(context, row.sectionId, studentId);
    if (!(await wasStudentOf(db, row.sectionId, studentId))) throw new ORPCError("NOT_FOUND");
    await refuseAfterLeaving(db, { lineItemId: row.id, studentId });
    const grader = graderOf(context);
    return db.transaction(async (tx) => {
      // The score is saved apart, but families see the picks with it.
      await lockWork(tx, row.id, grader);
      // Shared: assessments don't wait for each other, but a rubric change waits for them.
      const [rubric] = await tx
        .select()
        .from(t.rubric)
        .where(eq(t.rubric.lineItemId, row.id))
        .for("share");
      if (!rubric) throw new ORPCError("NOT_FOUND");
      if (!picksFit(rubric.criteria, picks))
        throw new ORPCError("BAD_REQUEST", { message: "Pick at most one level per criterion." });
      await tx
        .insert(t.rubricPicks)
        .values({ lineItemId: row.id, studentId, schoolId, picks })
        .onConflictDoUpdate({
          target: [t.rubricPicks.lineItemId, t.rubricPicks.studentId],
          set: { picks },
        });
      return picks;
    });
  }),
};
