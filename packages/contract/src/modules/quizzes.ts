import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api, id } from "../procedure.ts";
import { Quiz, QuizAnswer, QuizAttempt, QuizDraft, QuizQuestionForStudent } from "../quizzes.ts";
import { PersonId } from "../schemas.ts";

export const quizzesProcedures = {
  get: api
    .route({
      method: "GET",
      path: "/assignments/{assignmentId}/quiz",
      summary:
        "A quiz's questions with their answers, for the class's staff. Null before it has any",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ assignmentId: id }))
    .output(Quiz.nullable()),
  save: api
    .route({
      method: "PUT",
      path: "/assignments/{assignmentId}/quiz",
      summary: "Set a quiz's questions. The assignment's points become the questions' total",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(QuizDraft)
    .output(Quiz),
  take: api
    .route({
      method: "GET",
      path: "/assignments/{assignmentId}/quiz/attempts",
      summary:
        "A quiz as a student sees it, without answers, and their attempts (the signed-in student by default, or a parent's child)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ assignmentId: id, studentId: PersonId.optional() }))
    .output(
      z.object({
        questions: z.array(QuizQuestionForStudent),
        attemptsAllowed: z.number().int(),
        attempts: z.array(QuizAttempt),
      }),
    ),
  submit: api
    .route({
      method: "POST",
      path: "/assignments/{assignmentId}/quiz/attempts",
      summary: "Hand in one attempt. It is marked at once; the best attempt is the score",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(z.object({ assignmentId: id, answers: z.array(QuizAnswer).max(100) }))
    .output(QuizAttempt),
};
