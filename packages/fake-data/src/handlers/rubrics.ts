import { ORPCError } from "@orpc/server";
import { hasRole, picksFit, type RubricPicks, rubricPoints } from "@school-os/contract";
import { type Helpers } from "./helpers.ts";

export function rubricsHandlers(h: Helpers) {
  const {
    db,
    os,
    viewer,
    studentWork,
    sectionFor,
    assertNotOwnChild,
    assignmentOf,
    lineItemFor,
    closedPeriodGuard,
    wasStudentOf,
  } = h;
  // Rubrics by assignment, and each student's picked levels (issue 195).
  const rubrics = new Map(db.rubrics.map((r) => [r.assignmentId, r]));
  const rubricPicks = new Map<string, RubricPicks>();
  return {
    get: os.rubrics.get.handler(({ context, input }) => {
      const viewing = viewer(context);
      const lineItem = lineItemFor(input.assignmentId);
      const rubric = rubrics.get(lineItem.id) ?? null;
      if (!input.studentId && !hasRole(viewing, "student")) {
        sectionFor(context, lineItem.sectionId);
        return { rubric, picks: null };
      }
      const studentId = input.studentId ?? viewing.id;
      const view = studentWork(context, studentId);
      if (!view.sections.some((s) => s.id === lineItem.sectionId)) throw new ORPCError("FORBIDDEN");
      const shown = view.seesHeld || assignmentOf(lineItem).posted;
      const picks = rubricPicks.get(`${lineItem.id}:${studentId}`) ?? null;
      return { rubric, picks: shown ? picks : null };
    }),
    save: os.rubrics.save.handler(({ context, input }) => {
      const lineItem = lineItemFor(input.assignmentId);
      sectionFor(context, lineItem.sectionId, "grade");
      if (assignmentOf(lineItem).submission === "quiz")
        throw new ORPCError("BAD_REQUEST", { message: "A quiz is marked by its questions." });
      if (!input.criteria.length) {
        rubrics.delete(lineItem.id);
        return null;
      }
      const total = rubricPoints(input.criteria);
      if (!(total > 0))
        throw new ORPCError("BAD_REQUEST", { message: "Give at least one level some points." });
      closedPeriodGuard(lineItem, {
        gradingPeriodId: lineItem.gradingPeriodId,
        pointsPossible: total,
      });
      const rubric = { assignmentId: lineItem.id, criteria: input.criteria };
      rubrics.set(lineItem.id, rubric);
      lineItem.pointsPossible = total;
      // Picks made against the old criteria may no longer fit.
      for (const [key, picks] of rubricPicks)
        if (key.startsWith(`${lineItem.id}:`) && !picksFit(rubric.criteria, picks))
          rubricPicks.delete(key);
      return rubric;
    }),
    assess: os.rubrics.assess.handler(({ context, input }) => {
      const lineItem = lineItemFor(input.assignmentId);
      const section = sectionFor(context, lineItem.sectionId, "grade");
      if (!wasStudentOf(section, input.studentId)) throw new ORPCError("NOT_FOUND");
      assertNotOwnChild(context, input.studentId);
      const rubric = rubrics.get(lineItem.id);
      if (!rubric) throw new ORPCError("NOT_FOUND");
      if (!picksFit(rubric.criteria, input.picks))
        throw new ORPCError("BAD_REQUEST", { message: "Pick at most one level per criterion." });
      rubricPicks.set(`${lineItem.id}:${input.studentId}`, input.picks);
      return input.picks;
    }),
  };
}
