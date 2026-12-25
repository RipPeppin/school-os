import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api } from "../procedure.ts";
import { IsoDate } from "../record.ts";
import { Person } from "../schemas.ts";

/**
 * Results for fewer answers than this are hidden, so nobody can be picked out (issue 484). A school
 * may raise it (SurveyRules.minGroup), never lower it.
 */
export const SURVEY_MIN_GROUP = 5;

/**
 * A survey, who was asked and its answers are deleted this many years after its last day
 * (docs/privacy.md, Retention). Staff download the counts as CSV before then.
 */
export const SURVEY_KEPT_YEARS = 2;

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
 * skipped. Only a named survey stores who wrote it, beside the answers (docs/privacy.md, Surveys).
 */
export const SurveyAnswer = z.union([
  z.number().int().min(0),
  z.string().trim().max(5000),
  z.null(),
]);
export type SurveyAnswer = z.infer<typeof SurveyAnswer>;

/** The school's rules for every survey it sends (issue 516). Principal only to change. */
export const SurveyRules = z.object({
  /** The youngest grade whose students may be asked; null means any grade. Families and staff aren't limited. */
  youngestGrade: z.number().int().min(0).max(12).nullable(),
  /** Results for fewer answers than this stay hidden. Each survey keeps the size it was sent with. */
  minGroup: z.number().int().min(SURVEY_MIN_GROUP).max(100),
  /** May students be asked in a named survey (issue 594)? No unless set; rules saved before it lack it. */
  namedStudents: z.boolean().default(false),
});
export type SurveyRules = z.infer<typeof SurveyRules>;

export const Survey = z.object({
  id: z.string(),
  title: z.string(),
  audience: SurveyAudience,
  questions: z.array(SurveyQuestion),
  /** Results show who gave each answer. Set when sent and never changed (issue 594). */
  named: z.boolean(),
  /** The last day to answer, in the school's time zone. */
  closesOn: IsoDate,
  /** Past its last day, or closed early. Results show only then, so a new answer can't be told apart. */
  closed: z.boolean(),
});
export type Survey = z.infer<typeof Survey>;

/** A survey as the staff who run surveys see it: how many were asked and answered, never who. */
export const RunSurvey = Survey.extend({
  invited: z.number(),
  answered: z.number(),
  /** Results for fewer answers than this stay hidden: the school's size when it was sent. */
  minGroup: z.number(),
});
export type RunSurvey = z.infer<typeof RunSurvey>;

export const QuestionResult = z.discriminatedUnion("kind", [
  /** How many picked each point or option, in order. */
  z.object({ kind: z.literal("counts"), answered: z.number(), counts: z.array(z.number()) }),
  /** The written answers, sorted, so their order says nothing about who sent them. */
  z.object({ kind: z.literal("texts"), answered: z.number(), texts: z.array(z.string()) }),
  /** Fewer than the survey's minimum answered this question; in a named survey, nobody did. */
  z.object({ kind: z.literal("hidden") }),
]);
export type QuestionResult = z.infer<typeof QuestionResult>;

/** One person's answers to a named survey, one per question. */
export const NamedAnswers = z.object({
  person: Person.pick({ id: true, givenName: true, familyName: true, arabicName: true }),
  answers: z.array(SurveyAnswer),
});
export type NamedAnswers = z.infer<typeof NamedAnswers>;

export const SurveyResults = z.discriminatedUnion("kind", [
  /** Still open: results wait until it closes. */
  z.object({ kind: z.literal("open") }),
  z.object({ kind: z.literal("tooFew"), invited: z.number(), answered: z.number() }),
  z.object({
    kind: z.literal("shown"),
    invited: z.number(),
    answered: z.number(),
    questions: z.array(QuestionResult),
    /** Who answered what in a named survey; always empty for an anonymous one. */
    people: z.array(NamedAnswers),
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
        "Open surveys the viewer was asked and hasn't answered; for staff who run surveys, every survey with its counts and the school's survey rules",
    })
    .output(
      z.object({
        toAnswer: z.array(Survey),
        run: z.array(RunSurvey),
        rules: SurveyRules.optional(),
      }),
    ),
  setRules: api
    .route({
      method: "PUT",
      path: "/surveys/rules",
      summary:
        "Set the youngest grade students may be asked in, the smallest group results show for, and whether students may be asked by name. Principal only",
    })
    .errors({ FORBIDDEN: {} })
    .input(SurveyRules)
    .output(SurveyRules),
  create: api
    .route({
      method: "POST",
      path: "/surveys",
      summary:
        "Send a new survey, anonymous unless named is set, to its audience by inbox, email and push. Run surveys only",
    })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      z.object({
        title: z.string().trim().min(1).max(120),
        audience: SurveyAudience,
        named: z.boolean().default(false),
        questions: z.array(SurveyQuestion).min(1).max(50),
        closesOn: z.iso.date(),
      }),
    )
    .output(z.object({ id: z.string(), invited: z.number() })),
  answer: api
    .route({
      method: "POST",
      path: "/surveys/{id}/answer",
      summary:
        "Answer an open survey once. Only a named survey keeps who sent the answers, and it refuses them unless named says the person was told",
    })
    .errors({ NOT_FOUND: {}, CONFLICT: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      ById.extend({
        answers: z.array(SurveyAnswer).max(50),
        /** The page told the person their name shows. A page from before named surveys leaves it out. */
        named: z.boolean().default(false),
      }),
    )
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
        "Counts per question once a survey has closed. An anonymous survey hides any group smaller than its minimum; a named one also lists each person's answers. Run surveys only",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(ById)
    .output(SurveyResults),
};
