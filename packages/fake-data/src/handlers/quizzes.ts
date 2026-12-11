import { ORPCError } from "@orpc/server";
import {
  handsInOnline,
  hasRole,
  inQuizOrder,
  layoutFor,
  markQuiz,
  type PersonId,
  type Quiz,
  type QuizAnswer,
  type QuizLayout,
  type QuizLogEntry,
  type QuizLogEvent,
  QUIZ_LOG_LIMIT,
  overTime,
  quizFor,
  type QuizQuestion,
  quizPoints,
  quizStats,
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
    resultOf,
    dueDates,
    closedPeriodGuard,
  } = h;
  // Quizzes by assignment, and each student's attempts with their marks (issue 194).
  // db.quizzes is the one store, so students' own due dates see accommodations (ownDueDates).
  const quizzes = {
    get: (id: string) => db.quizzes.find((q) => q.assignmentId === id),
    set: (id: string, quiz: Quiz) => {
      db.quizzes = [...db.quizzes.filter((q) => q.assignmentId !== id), quiz];
    },
  };
  const quizAttempts = new Map<
    string,
    {
      answers: QuizAnswer[];
      score: number | null;
      right: (boolean | null)[];
      points: (number | null)[];
      startedAt: string;
      submittedAt: string;
      late: boolean;
      log: QuizLogEntry[];
      logDropped: number;
      /** The questions it was taken with, so the teacher marks essays against them. */
      questions: QuizQuestion[];
    }[]
  >();
  const attemptsOf = (assignmentId: string, studentId: string) =>
    quizAttempts.get(`${assignmentId}:${studentId}`) ?? [];
  // The score the quiz last put on each result (issue 307). A different score there was typed
  // by the teacher in the gradebook, and the quiz leaves it alone.
  const quizScores = new Map<string, number>();
  const typedScore = (lineItemId: string, studentId: PersonId) => {
    const score = resultOf(lineItemId, studentId)?.score ?? null;
    return score !== null && score !== quizScores.get(`${lineItemId}:${studentId}`) ? score : null;
  };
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
      /** The leave-tab log so far (issue 308), and every entry id seen, so a resent one counts once. */
      log: QuizLogEntry[];
      logDropped: number;
      logIds: Set<string>;
    }
  >();
  const addLog = (
    open: { log: QuizLogEntry[]; logDropped: number; logIds: Set<string> },
    events: readonly QuizLogEvent[],
  ) => {
    for (const { id, kind, at } of events) {
      if (open.logIds.has(id)) continue;
      open.logIds.add(id);
      if (open.log.length < QUIZ_LOG_LIMIT) open.log.push({ kind, at });
      else open.logDropped += 1;
    }
  };
  const openView = (open: {
    quiz: Quiz;
    layout: QuizLayout;
    timeLimit: number | null;
    startedAt: string;
    startedMs: number;
  }) => ({
    startedAt: open.startedAt,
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
  /**
   * Puts the best marked attempt on the result. An excused student stays excused, and a score
   * the teacher typed stays (issue 307): only the hand-in time moves.
   */
  const scoreResult = (lineItem: ReturnType<typeof lineItemFor>, studentId: PersonId) => {
    const result = resultFor(lineItem.id, studentId);
    if (result.status === "excused") return;
    const attempts = attemptsOf(lineItem.id, studentId);
    const last = attempts.at(-1);
    const scores = attempts.flatMap((a) => (a.score === null ? [] : [a.score]));
    if (!last) return;
    result.submittedAt = last.submittedAt;
    if (typedScore(lineItem.id, studentId) !== null) return;
    // Until the teacher marks an essay, a first attempt stays handed in, not graded.
    if (scores.length === 0) {
      result.status = "submitted";
      return;
    }
    result.score = Math.max(...scores);
    quizScores.set(`${lineItem.id}:${studentId}`, result.score);
    const dueAt = dueAtFor(lineItem, studentId, dueDates());
    result.status = last.late || last.submittedAt > dueAt ? "late" : "graded";
    result.gradedAt = stamp();
  };
  /** An attempt without its stored questions, scores hidden unless `shown`. */
  const attemptView = (
    a: ReturnType<typeof attemptsOf>[number],
    shown: boolean,
    staff: boolean,
  ) => ({
    questionIds: a.questions.map((q) => q.id),
    answers: a.answers,
    score: shown ? a.score : null,
    right: shown ? a.right : null,
    points: shown ? a.points : null,
    startedAt: a.startedAt,
    submittedAt: a.submittedAt,
    late: a.late,
    log: staff ? a.log : null,
    logDropped: staff ? a.logDropped : 0,
  });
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
      const pointsPossible = quizPoints(input.questions);
      closedPeriodGuard(lineItem, { gradingPeriodId: lineItem.gradingPeriodId, pointsPossible });
      const quiz = { ...input, assignmentId: lineItem.id };
      quizzes.set(lineItem.id, quiz);
      lineItem.pointsPossible = pointsPossible;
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
        attempts: attemptsOf(lineItem.id, studentId).map((a) => attemptView(a, shown, staff)),
        typedScore: staff ? typedScore(lineItem.id, studentId) : null,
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
        log: [],
        logDropped: 0,
        logIds: new Set<string>(),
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
      addLog(open, input.log);
      const submittedAt = stamp();
      const attempt = {
        answers,
        ...markQuiz(open.quiz.questions, answers),
        startedAt: open.startedAt,
        submittedAt,
        late: overTime(open.timeLimit, (Date.now() - open.startedMs) / 1000),
        log: open.log,
        logDropped: open.logDropped + input.logDropped,
        questions: open.quiz.questions,
      };
      openAttempts.delete(key);
      quizAttempts.set(key, [...attemptsOf(lineItem.id, viewing.id), attempt]);
      scoreResult(lineItem, viewing.id);
      return attemptView(attempt, assignmentOf(lineItem).posted, false);
    }),
    log: os.quizzes.log.handler(({ context, input }) => {
      const lineItem = quizWork(input.assignmentId);
      const viewing = taker(context, lineItem.sectionId);
      // Only the signed-in student's own started attempt takes entries; a handed-in one is closed.
      const open = openAttempts.get(`${lineItem.id}:${viewing.id}`);
      if (!open) throw new ORPCError("BAD_REQUEST", { message: "Start the quiz first." });
      addLog(open, input.events);
      return { ok: true };
    }),
    mark: os.quizzes.mark.handler(({ context, input }) => {
      const lineItem = quizWork(input.assignmentId);
      sectionFor(context, lineItem.sectionId, "grade");
      const attempt = attemptsOf(lineItem.id, input.studentId)[input.attempt];
      if (!attempt) throw new ORPCError("NOT_FOUND");
      // Against the questions the attempt was taken with, by ID, whatever the quiz says now.
      const essays = new Map(
        attempt.questions.flatMap((q, i) => {
          const p = attempt.points[i];
          return p === null || p === undefined ? [] : [[q.id, p] as const];
        }),
      );
      for (const { questionId, points } of input.points) {
        const q = attempt.questions.find((x) => x.id === questionId);
        if (q?.kind !== "essay" || points > q.points)
          throw new ORPCError("BAD_REQUEST", {
            message: "Give points to essays only, up to each one's points.",
          });
        essays.set(questionId, points);
      }
      Object.assign(attempt, markQuiz(attempt.questions, attempt.answers, essays));
      scoreResult(lineItem, input.studentId);
      return attemptView(attempt, true, true);
    }),
    stats: os.quizzes.stats.handler(({ context, input }) => {
      const lineItem = quizWork(input.assignmentId);
      const section = sectionFor(context, lineItem.sectionId);
      const latest = onRegister(section).flatMap((s) =>
        attemptsOf(lineItem.id, s)
          .slice(-1)
          .map((a) => ({ ...a, questionIds: a.questions.map((q) => q.id) })),
      );
      return quizStats(quizzes.get(lineItem.id)?.questions ?? [], latest);
    }),
  };
}
