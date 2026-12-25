import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api, id, postRead } from "../procedure.ts";
import { QuizAnswer } from "../quizzes.ts";
import { RichText, SectionId } from "../schemas.ts";
import { ShownUnit, Unit, UnitDraft } from "../units.ts";

export const unitsProcedures = {
  list: api
    .route({
      method: "GET",
      path: "/sections/{sectionId}/units",
      summary:
        "A class's units in order. Its staff see hidden units too; its students and their parents see the rest",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ sectionId: SectionId }))
    .output(z.array(ShownUnit)),
  save: api
    .route({
      method: "POST",
      path: "/sections/{sectionId}/units",
      summary: "Create or edit a unit in a class the teacher teaches. A new unit goes last",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(UnitDraft)
    .output(Unit),
  move: api
    .route({
      method: "POST",
      path: "/units/{id}/move",
      summary: "Move a unit up or down one place",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ id, direction: z.enum(["up", "down"]) }))
    .output(z.object({ ok: z.boolean() })),
  delete: api
    .route({ method: "DELETE", path: "/units/{id}", summary: "Delete a unit" })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ id }))
    .output(z.object({ ok: z.boolean() })),
  practice: postRead
    .route({
      method: "POST",
      path: "/units/{id}/practice",
      summary:
        "Mark answers to a practice quiz in a unit, in the order it shows them. Nothing is stored: it never counts",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      z.object({
        id,
        /** The practice quiz's own ID. */
        item: z.string().min(1).max(64),
        /** The IDs of the questions answered, in the order shown; refused if the quiz changed since. */
        questionIds: z.array(z.string().max(64)).max(50),
        answers: z.array(QuizAnswer).max(50),
      }),
    )
    .output(
      z.object({
        /** By question, in the order shown. */
        right: z.array(z.boolean()),
        score: z.number(),
        total: z.number(),
      }),
    ),
  syllabus: api
    .route({
      method: "GET",
      path: "/sections/{sectionId}/syllabus",
      summary:
        "A class's syllabus, for its staff, students and their parents. No body until written",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ sectionId: SectionId }))
    .output(z.object({ body: RichText.nullable() })),
  saveSyllabus: api
    .route({
      method: "PUT",
      path: "/sections/{sectionId}/syllabus",
      summary: "Write the syllabus of a class the teacher teaches",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ sectionId: SectionId, body: RichText }))
    .output(z.object({ ok: z.boolean() })),
};
