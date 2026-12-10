import { ORPCError } from "@orpc/server";
import {
  forStudent,
  handsInOnline,
  hasRole,
  markQuiz,
  type QuizAnswer,
  quizPoints,
  dueAtFor,
} from "@school-os/contract";
import { type Helpers } from "./helpers.ts";

export function quizzesHandlers(h: Helpers) {
  const {
    db,
    os,
    viewer,
    stamp,
    studentWork,
    onRegister,
    sectionFor,
    assignmentOf,
    lineItemFor,
    resultFor,
  } = h;
  // Quizzes by assignment, and each student's attempts with their marks (issue 194).
  const quizzes = new Map(db.quizzes.map((q) => [q.assignmentId, q]));
  const quizAttempts = new Map<
    string,
    { answers: QuizAnswer[]; score: number; right: boolean[]; submittedAt: string }[]
  >();
  const attemptsOf = (assignmentId: string, studentId: string) =>
    quizAttempts.get(`${assignmentId}:${studentId}`) ?? [];
  /** A quiz assignment, or NOT_FOUND for any other work. */
  const quizWork = (assignmentId: string) => {
    const lineItem = lineItemFor(assignmentId);
    if (assignmentOf(lineItem).submission !== "quiz") throw new ORPCError("NOT_FOUND");
    return lineItem;
  };
  return {
    get: os.quizzes.get.handler(({ context, input }) => {
      const lineItem = quizWork(input.assignmentId);
      sectionFor(context, lineItem.sectionId);
      return quizzes.get(lineItem.id) ?? null;
    }),
    save: os.quizzes.save.handler(({ context, input }) => {
      const lineItem = quizWork(input.assignmentId);
      sectionFor(context, lineItem.sectionId, "grade");
      const quiz = { ...input, assignmentId: lineItem.id };
      quizzes.set(lineItem.id, quiz);
      lineItem.pointsPossible = quizPoints(input.questions);
      return quiz;
    }),
    take: os.quizzes.take.handler(({ context, input }) => {
      const viewing = viewer(context);
      const lineItem = quizWork(input.assignmentId);
      const section = db.sections.find((s) => s.id === lineItem.sectionId)!;
      const studentId = input.studentId ?? viewing.id;
      const view = studentWork(context, studentId);
      if (!view.sections.includes(section)) throw new ORPCError("FORBIDDEN");
      const quiz = quizzes.get(lineItem.id);
      const shown = view.seesHeld || assignmentOf(lineItem).posted;
      return {
        questions: quiz ? forStudent(quiz.questions) : [],
        attemptsAllowed: quiz?.attempts ?? 0,
        attempts: attemptsOf(lineItem.id, studentId).map((a) =>
          shown ? a : { ...a, score: null, right: null },
        ),
      };
    }),
    submit: os.quizzes.submit.handler(({ context, input }) => {
      const viewing = viewer(context);
      const lineItem = quizWork(input.assignmentId);
      const section = db.sections.find((s) => s.id === lineItem.sectionId)!;
      if (
        !hasRole(viewing, "student") ||
        !handsInOnline(viewing) ||
        !onRegister(section).includes(viewing.id)
      )
        throw new ORPCError("FORBIDDEN");
      const quiz = quizzes.get(lineItem.id);
      if (!quiz) throw new ORPCError("NOT_FOUND");
      const key = `${lineItem.id}:${viewing.id}`;
      const done = attemptsOf(lineItem.id, viewing.id);
      if (done.length >= quiz.attempts)
        throw new ORPCError("BAD_REQUEST", { message: "No attempts left." });
      if (
        input.answers.length !== quiz.questions.length ||
        input.answers.some((a, i) => a.kind !== quiz.questions[i]?.kind)
      )
        throw new ORPCError("BAD_REQUEST", { message: "Answer each question once, in order." });
      const submittedAt = stamp();
      const attempt = {
        answers: input.answers,
        ...markQuiz(quiz.questions, input.answers),
        submittedAt,
      };
      quizAttempts.set(key, [...done, attempt]);
      // The best attempt counts. An excused student stays excused.
      const result = resultFor(lineItem.id, viewing.id);
      if (result.status !== "excused") {
        result.score = Math.max(attempt.score, result.score ?? 0);
        result.status =
          submittedAt > dueAtFor(lineItem, viewing.id, db.dueDates) ? "late" : "graded";
        result.submittedAt = submittedAt;
        result.gradedAt = submittedAt;
      }
      return assignmentOf(lineItem).posted ? attempt : { ...attempt, score: null, right: null };
    }),
  };
}
