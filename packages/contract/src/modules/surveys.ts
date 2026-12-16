import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api } from "../procedure.ts";
import { IsoDate } from "../record.ts";

/**
 * Results for fewer answers than this are hidden, so nobody can be picked out (issue 484).
 * shortcut: one size for every school; make it a school setting when a school asks.
 */
export const SURVEY_MIN_GROUP = 5;

/** The agree scale's points, from "Strongly disagree" (0) to "Strongly agree" (4). */
export const AGREE_POINTS = 5;

const text = z.string().trim().min(1).max(500);

/** One question. Answers are stored by the question's place in the survey, which never changes once sent. */
export const SurveyQuestion = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("agree"), text }),
  z.object({
    kind: z.literal("choice"),
    text,
    options: z.array(z.string().trim().min(1).max(200)).min(2).max(10),
  }),
  z.object({ kind: z.literal("short"), text }),
  z.object({ kind: z.literal("long"), text }),
]);
export type SurveyQuestion = z.infer<typeof SurveyQuestion>;

const Grades = z.array(z.number().int().min(0).max(12)).max(13);

/** Who is asked. An empty grade list means every grade. Families are each student's guardians who get notices. */
export const SurveyAudience = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("staff") }),
  z.object({ kind: z.literal("families"), grades: Grades }),
  z.object({ kind: z.literal("students"), grades: Grades }),
]);
export type SurveyAudience = z.infer<typeof SurveyAudience>;

/**
 * One answer per question, in order: the point or option picked, the text written, or null when
 * skipped. Never who wrote it: answers are stored without the person (docs/privacy.md, Surveys).
 */
export const SurveyAnswer = z.union([
  z.number().int().min(0),
  z.string().trim().max(5000),
  z.null(),
]);
export type SurveyAnswer = z.infer<typeof SurveyAnswer>;

export const Survey = z.object({
  id: z.string(),
  title: z.string(),
  audience: SurveyAudience,
  questions: z.array(SurveyQuestion),
  /** The last day to answer, in the school's time zone. */
  closesOn: IsoDate,
  /** Past its last day, or closed early. Results show only then, so a new answer can't be told apart. */
  closed: z.boolean(),
});
export type Survey = z.infer<typeof Survey>;

/** A survey as the staff who run surveys see it: how many were asked and answered, never who. */
export const RunSurvey = Survey.extend({ invited: z.number(), answered: z.number() });
export type RunSurvey = z.infer<typeof RunSurvey>;

export const QuestionResult = z.discriminatedUnion("kind", [
  /** How many picked each point or option, in order. */
  z.object({ kind: z.literal("counts"), answered: z.number(), counts: z.array(z.number()) }),
  /** The written answers, sorted, so their order says nothing about who sent them. */
  z.object({ kind: z.literal("texts"), answered: z.number(), texts: z.array(z.string()) }),
  /** Fewer than SURVEY_MIN_GROUP answered this question. */
  z.object({ kind: z.literal("hidden") }),
]);
export type QuestionResult = z.infer<typeof QuestionResult>;

export const SurveyResults = z.discriminatedUnion("kind", [
  /** Still open: results wait until it closes. */
  z.object({ kind: z.literal("open") }),
  z.object({ kind: z.literal("tooFew"), invited: z.number(), answered: z.number() }),
  z.object({
    kind: z.literal("shown"),
    invited: z.number(),
    answered: z.number(),
    questions: z.array(QuestionResult),
  }),
]);
export type SurveyResults = z.infer<typeof SurveyResults>;

const ById = z.object({ id: z.string() });

export const surveysProcedures = {
  list: api
    .route({
      method: "GET",
      path: "/surveys",
      summary:
        "Open surveys the viewer was asked and hasn't answered; for staff who run surveys, every survey with its counts",
    })
    .output(z.object({ toAnswer: z.array(Survey), run: z.array(RunSurvey) })),
  create: api
    .route({
      method: "POST",
      path: "/surveys",
      summary:
        "Send a new anonymous survey to its audience by inbox, email and push. Run surveys only",
    })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      z.object({
        title: z.string().trim().min(1).max(120),
        audience: SurveyAudience,
        questions: z.array(SurveyQuestion).min(1).max(50),
        closesOn: z.iso.date(),
      }),
    )
    .output(z.object({ id: z.string(), invited: z.number() })),
  answer: api
    .route({
      method: "POST",
      path: "/surveys/{id}/answer",
      summary: "Answer an open survey once. The answers are kept without who sent them",
    })
    .errors({ NOT_FOUND: {}, CONFLICT: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(ById.extend({ answers: z.array(SurveyAnswer).max(50) }))
    .output(z.object({ ok: z.boolean() })),
  close: api
    .route({
      method: "POST",
      path: "/surveys/{id}/close",
      summary: "Close a survey before its last day. Run surveys only",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(ById)
    .output(z.object({ ok: z.boolean() })),
  results: api
    .route({
      method: "GET",
      path: "/surveys/{id}/results",
      summary:
        "Counts per question once a survey has closed, hiding any group smaller than SURVEY_MIN_GROUP. Run surveys only",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(ById)
    .output(SurveyResults),
};
