import { ORPCError } from "@orpc/server";
import {
  handsInOnline,
  hasRole,
  inQuizOrder,
  layoutFor,
  markQuiz,
  type Quiz,
  type QuizAnswer,
  type QuizLayout,
  type QuizLogEntry,
  quizFor,
  quizPoints,
  dueAtFor,
  shownQuestions,
} from "@school-os/contract";
import { type FakeContext, type Helpers } from "./helpers.ts";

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
    {
      answers: QuizAnswer[];
      score: number;
      right: boolean[];
      startedAt: string;
      submittedAt: string;
      log: QuizLogEntry[];
    }[]
  >();
  const attemptsOf = (assignmentId: string, studentId: string) =>
    quizAttempts.get(`${assignmentId}:${studentId}`) ?? [];
  // Started attempts (issue 99). Each keeps the questions it started with, so a teacher's edit
  // mid-attempt can't break the student's shuffled order.
  const openAttempts = new Map<
    string,
    {
      quiz: Quiz;
      layout: QuizLayout;
      timeLimit: number | null;
      startedAt: string;
      startedMs: number;
    }
  >();
  const openView = (open: {
    quiz: Quiz;
    layout: QuizLayout;
    timeLimit: number | null;
    startedMs: number;
  }) => ({
    questions: shownQuestions(open.quiz.questions, open.layout),
    secondsLeft:
      open.timeLimit === null
        ? null
        : Math.max(0, Math.round(open.timeLimit * 60 - (Date.now() - open.startedMs) / 1000)),
  });
  /** The signed-in student, when they can take quizzes in this class. */
  const taker = (context: FakeContext, sectionId: string) => {
    const viewing = viewer(context);
    const section = db.sections.find((s) => s.id === sectionId)!;
    if (
      !hasRole(viewing, "student") ||
      !handsInOnline(viewing) ||
      !onRegister(section).includes(viewing.id)
    )
      throw new ORPCError("FORBIDDEN");
    return viewing;
  };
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
      const section = sectionFor(context, lineItem.sectionId, "grade");
      const register = onRegister(section);
      if (input.accommodations.some((a) => !register.includes(a.studentId)))
        throw new ORPCError("BAD_REQUEST", {
          message: "Accommodations are only for students in this class.",
        });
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
      // seesHeld is the class's staff: only they see when a student left the tab.
      const staff = view.seesHeld;
      const open = viewing.id === studentId && openAttempts.get(`${lineItem.id}:${studentId}`);
      // Only this student's own accommodations reach them, never the class's list (issue 201).
      const own = quiz ? quizFor(quiz, studentId) : { attempts: 0, timeLimit: null, dueAt: null };
      return {
        questionCount: quiz?.questions.length ?? 0,
        attemptsAllowed: own.attempts,
        timeLimit: own.timeLimit,
        dueAt: own.dueAt,
        oneAtATime: quiz?.oneAtATime ?? false,
        needsCode: Boolean(quiz?.accessCode),
        attempts: attemptsOf(lineItem.id, studentId).map((a) => ({
          ...a,
          ...(!shown && { score: null, right: null }),
          log: staff ? a.log : null,
        })),
        open: open ? openView(open) : null,
      };
    }),
    start: os.quizzes.start.handler(({ context, input }) => {
      const lineItem = quizWork(input.assignmentId);
      const viewing = taker(context, lineItem.sectionId);
      const quiz = quizzes.get(lineItem.id);
      if (!quiz) throw new ORPCError("NOT_FOUND");
      const key = `${lineItem.id}:${viewing.id}`;
      const already = openAttempts.get(key);
      if (already) return openView(already);
      const own = quizFor(quiz, viewing.id);
      if (attemptsOf(lineItem.id, viewing.id).length >= own.attempts)
        throw new ORPCError("BAD_REQUEST", { message: "No attempts left." });
      const code = (c: string | null | undefined) => c?.trim().toLocaleLowerCase();
      if (quiz.accessCode !== null && code(input.accessCode) !== code(quiz.accessCode))
        throw new ORPCError("BAD_REQUEST", { message: "Wrong access code." });
      const open = {
        quiz,
        layout: layoutFor(quiz.questions, quiz.shuffle),
        timeLimit: own.timeLimit,
        startedAt: stamp(),
        startedMs: Date.now(),
      };
      openAttempts.set(key, open);
      return openView(open);
    }),
    submit: os.quizzes.submit.handler(({ context, input }) => {
      const lineItem = quizWork(input.assignmentId);
      const viewing = taker(context, lineItem.sectionId);
      const quiz = quizzes.get(lineItem.id);
      if (!quiz) throw new ORPCError("NOT_FOUND");
      const key = `${lineItem.id}:${viewing.id}`;
      const open = openAttempts.get(key);
      if (!open) throw new ORPCError("BAD_REQUEST", { message: "Start the quiz first." });
      const answers = inQuizOrder(open.quiz.questions, open.layout, input.answers);
      if (!answers)
        throw new ORPCError("BAD_REQUEST", { message: "Answer each question once, in order." });
      // shortcut: a hand-in after the time limit still counts; the teacher sees the start and
      // hand-in times. The page hands in when time runs out, so only a tampered page goes over.
      const submittedAt = stamp();
      const attempt = {
        answers,
        ...markQuiz(open.quiz.questions, answers),
        startedAt: open.startedAt,
        submittedAt,
        log: input.log,
      };
      openAttempts.delete(key);
      quizAttempts.set(key, [...attemptsOf(lineItem.id, viewing.id), attempt]);
      // The best attempt counts. An excused student stays excused.
      const result = resultFor(lineItem.id, viewing.id);
      if (result.status !== "excused") {
        result.score = Math.max(attempt.score, result.score ?? 0);
        const dueAt =
          quizFor(quiz, viewing.id).dueAt ?? dueAtFor(lineItem, viewing.id, db.dueDates);
        result.status = submittedAt > dueAt ? "late" : "graded";
        result.submittedAt = submittedAt;
        result.gradedAt = submittedAt;
      }
      const own = { ...attempt, log: null };
      return assignmentOf(lineItem).posted ? own : { ...own, score: null, right: null };
    }),
  };
}
