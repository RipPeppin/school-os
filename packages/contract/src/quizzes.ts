// Quizzes (issue 194): a quiz is an assignment handed in as "quiz". The questions live here; the
// score lands on the assignment's result, so posting, the gradebook and the to-do list work unchanged.
import * as z from "zod";

const prompt = z.string().trim().min(1).max(2000);
const points = z.number().positive().max(1000);

export const QuizQuestion = z.discriminatedUnion("kind", [
  /** One right option shows as radio buttons; several as checkboxes, all needed for the points. */
  z.object({
    kind: z.literal("choice"),
    prompt,
    points,
    options: z.array(z.string().trim().min(1).max(500)).min(2).max(10),
    correct: z.array(z.number().int().min(0)).min(1),
  }),
  z.object({ kind: z.literal("trueFalse"), prompt, points, correct: z.boolean() }),
  /** Right when it matches an accepted answer, ignoring case and extra spaces. */
  z.object({
    kind: z.literal("short"),
    prompt,
    points,
    accepted: z.array(z.string().trim().min(1).max(200)).min(1).max(10),
  }),
  /** Right within `tolerance` either side of `answer`. */
  z.object({
    kind: z.literal("number"),
    prompt,
    points,
    answer: z.number(),
    tolerance: z.number().min(0),
  }),
]);

/** A question as students see it: no right answers. */
export const QuizQuestionForStudent = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("choice"),
    prompt: z.string(),
    points: z.number(),
    options: z.array(z.string()),
    multiple: z.boolean(),
  }),
  z.object({ kind: z.literal("trueFalse"), prompt: z.string(), points: z.number() }),
  z.object({ kind: z.literal("short"), prompt: z.string(), points: z.number() }),
  z.object({ kind: z.literal("number"), prompt: z.string(), points: z.number() }),
]);

/** One answer per question, in question order. Unanswered: an empty pick, null or "". */
export const QuizAnswer = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("choice"), picked: z.array(z.number().int().min(0)).max(10) }),
  z.object({ kind: z.literal("trueFalse"), value: z.boolean().nullable() }),
  z.object({ kind: z.literal("short"), text: z.string().max(500) }),
  z.object({ kind: z.literal("number"), value: z.number().nullable() }),
]);

export const QuizDraft = z
  .object({
    assignmentId: z.string().min(1),
    questions: z.array(QuizQuestion).min(1).max(100),
    /** How many times a student may take it. The best score counts. */
    attempts: z.number().int().min(1).max(10),
  })
  .refine(
    (q) =>
      q.questions.every((x) => x.kind !== "choice" || x.correct.every((i) => i < x.options.length)),
    { message: "A right answer must be one of the options." },
  );

export const Quiz = z.object({
  assignmentId: z.string(),
  questions: z.array(QuizQuestion),
  attempts: z.number().int(),
});

export const QuizAttempt = z.object({
  answers: z.array(QuizAnswer),
  /** Null while the teacher holds the assignment's grades. */
  score: z.number().nullable(),
  /** Which answers were right; null while held. */
  right: z.array(z.boolean()).nullable(),
  submittedAt: z.string(),
});

const normal = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase();

/** Marks one answer. A missing or mismatched answer is wrong. */
export function isRight(question: QuizQuestion, answer: QuizAnswer | undefined): boolean {
  if (!answer || answer.kind !== question.kind) return false;
  if (question.kind === "choice" && answer.kind === "choice") {
    const picked = new Set(answer.picked);
    return picked.size === question.correct.length && question.correct.every((i) => picked.has(i));
  }
  if (question.kind === "trueFalse" && answer.kind === "trueFalse")
    return answer.value === question.correct;
  if (question.kind === "short" && answer.kind === "short")
    return question.accepted.some((a) => normal(a) === normal(answer.text));
  if (question.kind === "number" && answer.kind === "number")
    return answer.value !== null && Math.abs(answer.value - question.answer) <= question.tolerance;
  return false;
}

/** The score for a set of answers, and which were right. */
export function markQuiz(questions: QuizQuestion[], answers: QuizAnswer[]) {
  const right = questions.map((q, i) => isRight(q, answers[i]));
  const score = questions.reduce((sum, q, i) => sum + (right[i] ? q.points : 0), 0);
  return { score, right };
}

/** The questions without their answers. */
export const forStudent = (questions: QuizQuestion[]): QuizQuestionForStudent[] =>
  questions.map((q) =>
    q.kind === "choice"
      ? {
          kind: "choice",
          prompt: q.prompt,
          points: q.points,
          options: q.options,
          multiple: q.correct.length > 1,
        }
      : { kind: q.kind, prompt: q.prompt, points: q.points },
  );

export const quizPoints = (questions: QuizQuestion[]) =>
  questions.reduce((sum, q) => sum + q.points, 0);

export type QuizQuestion = z.infer<typeof QuizQuestion>;
export type QuizQuestionForStudent = z.infer<typeof QuizQuestionForStudent>;
export type QuizAnswer = z.infer<typeof QuizAnswer>;
export type QuizDraft = z.infer<typeof QuizDraft>;
export type Quiz = z.infer<typeof Quiz>;
export type QuizAttempt = z.infer<typeof QuizAttempt>;
