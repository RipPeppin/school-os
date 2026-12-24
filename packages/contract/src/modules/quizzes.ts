import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api, id } from "../procedure.ts";
import {
  OpenQuizAttempt,
  Quiz,
  QuizAnswer,
  QuizAttempt,
  QuizDraft,
  QuizLogEvent,
  QUIZ_LOG_LIMIT,
  QuizStats,
} from "../quizzes.ts";
import { PersonId } from "../schemas.ts";
import { Result } from "./gradebook.ts";

export const quizzesProcedures = {
  get: api
    .route({
      method: "GET",
      path: "/assignments/{assignmentId}/quiz",
      summary:
        "A quiz's questions with their answers and students' accommodations, for the class's staff. Null before it has any",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ assignmentId: id }))
    .output(Quiz.nullable()),
  save: api
    .route({
      method: "PUT",
      path: "/assignments/{assignmentId}/quiz",
      summary:
        "Set a quiz's questions. The assignment's points become the questions' total. With `version`, a save over newer changes is refused (recordChanged)",
    })
    .errors({ FORBIDDEN: apiErrors.FORBIDDEN, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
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
        /** The questions stay hidden until an attempt starts, so an access code protects them. */
        questionCount: z.number().int(),
        /** Attempts, time limit and due date include this student's own accommodations. */
        attemptsAllowed: z.number().int(),
        timeLimit: z.number().int().nullable(),
        /** This student's own later due date; null when the assignment's applies. */
        dueAt: z.string().nullable(),
        oneAtATime: z.boolean(),
        needsCode: z.boolean(),
        attempts: z.array(QuizAttempt),
        /**
         * A score the class's staff typed in the gradebook over the quiz's own. Marking essays and
         * new attempts leave it in place. Null when the quiz sets the score, and for anyone else.
         */
        typedScore: z.number().nullable(),
        /** The signed-in student's started attempt; null for anyone else. */
        open: OpenQuizAttempt.nullable(),
      }),
    ),
  start: api
    .route({
      method: "POST",
      path: "/assignments/{assignmentId}/quiz/start",
      summary:
        "Start an attempt, or carry on the one already started. Needs the access code when the quiz has one",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(z.object({ assignmentId: id, accessCode: z.string().max(50).optional() }))
    .output(OpenQuizAttempt),
  submit: api
    .route({
      method: "POST",
      path: "/assignments/{assignmentId}/quiz/attempts",
      summary:
        "Hand in the started attempt, answers in the order it showed them. It is marked at once; the best attempt is the score",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      z.object({
        assignmentId: id,
        answers: z.array(QuizAnswer).max(100),
        /** Entries the `log` call has not stored yet; one already stored is kept once. */
        log: z.array(QuizLogEvent).max(QUIZ_LOG_LIMIT).default([]),
        /** Entries the page left out of `log` (see `capLog`). */
        logDropped: z.number().int().min(0).default(0),
      }),
    )
    .output(QuizAttempt),
  log: api
    .route({
      method: "POST",
      path: "/assignments/{assignmentId}/quiz/log",
      summary:
        "Add when the signed-in student left the tab or full screen to their started attempt, so a reload can't lose it. An entry sent again is kept once",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      z.object({
        assignmentId: id,
        events: z.array(QuizLogEvent).min(1).max(QUIZ_LOG_LIMIT),
      }),
    )
    .output(z.object({ ok: z.boolean() })),
  mark: api
    .route({
      method: "POST",
      path: "/assignments/{assignmentId}/quiz/marks",
      summary:
        "Give points to a student's essay answers in one attempt, for the class's staff. The attempt's score counts once every essay has points",
    })
    .errors({ FORBIDDEN: apiErrors.FORBIDDEN, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      z.object({
        assignmentId: id,
        studentId: PersonId,
        /** The attempt's place in the student's list, from 0. */
        attempt: z.number().int().min(0).max(9),
        /** By question ID (the attempt's `questionIds`), so an edited quiz can't shift them. */
        points: z
          .array(
            z.object({
              questionId: z.string().min(1).max(64),
              points: z.number().min(0).max(1000),
            }),
          )
          .min(1)
          .max(100),
      }),
    )
    /** `result` is the student's result with it; null when marking left it alone (a typed score, excused, part of the points in a closed quarter). */
    .output(QuizAttempt.extend({ result: Result.nullable() })),
  stats: api
    .route({
      method: "GET",
      path: "/assignments/{assignmentId}/quiz/stats",
      summary:
        "Per question, how many students got it right and the wrong answer given most, from each student's latest attempt. For the class's staff",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ assignmentId: id }))
    .output(QuizStats),
};
