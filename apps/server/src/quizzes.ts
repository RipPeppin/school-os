// Quizzes (issue 194): the builder, attempts, essay marking, accommodations and statistics.
// Who may do what is access.ts's. Started
// attempts are rows, so a restart or a second server keeps them. The assignment, its points and
// scores belong to the gradebook: they change through gradebook.ts, in the attempt's transaction.
import { ORPCError } from "@orpc/server";
import {
  countedAttempt,
  dueAtFor,
  inQuizOrder,
  isScheduled,
  layoutFor,
  markQuiz,
  overTime,
  ownDueDates,
  type PersonId,
  type Quiz,
  QUIZ_LOG_LIMIT,
  type QuizLogEvent,
  quizFor,
  quizPoints,
  quizStats,
  shownQuestions,
} from "@school-os/contract";
import { and, asc, eq, getTableColumns, inArray, isNull, sql } from "drizzle-orm";
import { authed, can } from "./access.ts";
import { dueDatesOf } from "./assignments.ts";
import * as audit from "./audit.ts";
import { now, schoolNow } from "./clock.ts";
import { studentsOn } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import {
  type Grader,
  graderOf,
  lineItemFor,
  lockWork,
  lockWorkToChange,
  guardClosed,
  savesGrading,
  recordQuizScore,
  refuseAfterLeaving,
  resultOf,
  setLineItemPoints,
} from "./gradebook.ts";
import { contentsVersion, NONE, refuseStaleList } from "./versions.ts";

const os = authed;
type LineItemRow = typeof t.lineItem.$inferSelect;
type AttemptRow = typeof t.quizAttempt.$inferSelect;
type HandedIn = AttemptRow & { submittedAt: string };
const handedIn = <A extends AttemptRow>(a: A): a is A & HandedIn => a.submittedAt !== null;

/** A quiz assignment, or NOT_FOUND for any other work. */
async function quizWork(db: SchoolDb, id: string) {
  const row = await lineItemFor(db, id);
  if (row.submission !== "quiz") throw new ORPCError("NOT_FOUND");
  return row;
}

async function quizOf(db: SchoolDb, lineItemId: string): Promise<Quiz | null> {
  const [row] = await db.select().from(t.quiz).where(eq(t.quiz.lineItemId, lineItemId));
  if (!row) return null;
  const { lineItemId: assignmentId, schoolId: _s, ...quiz } = row;
  return { assignmentId, ...quiz };
}

/** What the builder saves, as stored, is its version (issue 983). Attempts aren't part of it. */
const versionOfQuiz = ({ assignmentId: _id, ...saved }: Quiz) => contentsVersion(saved);

/**
 * One student's attempts at a quiz in their order, the started one last. Each carries the work's
 * posted flag from the same statement: read apart, a teacher who holds the work and changes a score
 * in between would have the new score shown as posted.
 */
const attemptsOf = (db: SchoolDb, lineItemId: string, studentId: PersonId) =>
  db
    .select({ ...getTableColumns(t.quizAttempt), posted: t.lineItem.posted })
    .from(t.quizAttempt)
    .innerJoin(t.lineItem, eq(t.lineItem.id, t.quizAttempt.lineItemId))
    .where(and(eq(t.quizAttempt.lineItemId, lineItemId), eq(t.quizAttempt.studentId, studentId)))
    .orderBy(asc(t.quizAttempt.place));

/** One student's starts, hand-ins, log entries and marks on a quiz take turns until the transaction ends. */
const lockTaker = (tx: SchoolDb, lineItemId: string, studentId: PersonId) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`quiz:${lineItemId}:${studentId}`}))`);

/** The signed-in student's started attempt, in the caller's transaction after lockTaker. */
async function openAttempt(tx: SchoolDb, lineItemId: string, studentId: PersonId) {
  const [open] = await tx
    .select()
    .from(t.quizAttempt)
    .where(
      and(
        eq(t.quizAttempt.lineItemId, lineItemId),
        eq(t.quizAttempt.studentId, studentId),
        isNull(t.quizAttempt.submittedAt),
      ),
    );
  if (!open) throw new ORPCError("BAD_REQUEST", { message: "Start the quiz first." });
  return open;
}

const secondsSince = (a: AttemptRow) => (now().getTime() - a.started.getTime()) / 1000;

const openView = (a: AttemptRow) => ({
  startedAt: a.startedAt,
  questions: shownQuestions(a.questions, a.layout),
  secondsLeft:
    a.timeLimit === null ? null : Math.max(0, Math.round(a.timeLimit * 60 - secondsSince(a))),
});

/** An attempt without its stored questions, scores hidden unless `shown`, the log for staff only. */
const attemptView = (a: HandedIn, shown: boolean, staff: boolean) => ({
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

/** Adds leave-tab entries (issue 308): an entry ID seen before counts once, past the limit only as a number. */
function addLog(a: AttemptRow, events: readonly QuizLogEvent[]) {
  const ids = new Set(a.logIds);
  const log = [...a.log];
  let logDropped = a.logDropped;
  for (const { id, kind, at } of events) {
    if (ids.has(id)) continue;
    ids.add(id);
    if (log.length < QUIZ_LOG_LIMIT) log.push({ kind, at });
    else logDropped += 1;
  }
  return { log, logDropped, logIds: [...ids] };
}

async function placedScore(db: SchoolDb, lineItemId: string, studentId: PersonId) {
  const [row] = await db
    .select({ score: t.quizScore.score })
    .from(t.quizScore)
    .where(and(eq(t.quizScore.lineItemId, lineItemId), eq(t.quizScore.studentId, studentId)));
  return row?.score ?? null;
}

/** A score the class's staff typed in the gradebook over the quiz's own (issue 307), else null. */
async function typedScore(db: SchoolDb, lineItemId: string, studentId: PersonId) {
  const score = (await resultOf(db, lineItemId, studentId))?.score ?? null;
  return score !== null && score !== (await placedScore(db, lineItemId, studentId)) ? score : null;
}

/**
 * Puts the best marked attempt on the student's result through the gradebook, late after the time
 * limit or their own due date (an accommodation's first). The time is that attempt's too: a worse one
 * later doesn't make it late. Runs in the caller's transaction, after lockTaker. `grader` marked it, or
 * is null when the student handed it in; `complete` is whether that gave the attempt its score.
 */
async function scoreResult(
  tx: SchoolDb,
  found: LineItemRow,
  studentId: PersonId,
  grader: Grader | null,
  complete = false,
) {
  const row = await lockWork(tx, found.id, grader);
  const attempts = (await attemptsOf(tx, row.id, studentId)).filter(handedIn);
  const counts = countedAttempt(attempts);
  if (!counts) return null;
  const quiz = await quizOf(tx, row.id);
  const own = ownDueDates(await dueDatesOf(tx, row.id, studentId), quiz ? [quiz] : []);
  const placed = await placedScore(tx, row.id, studentId);
  const done = await recordQuizScore(tx, {
    schoolId: row.schoolId,
    lineItemId: row.id,
    studentId,
    submittedAt: counts.submittedAt,
    score: counts.score,
    late: counts.late || counts.submittedAt > dueAtFor(row, studentId, own),
    placed,
    gradingPeriodId: row.gradingPeriodId,
    grader,
    complete,
  });
  if (done && done.placed !== null && done.placed !== placed)
    await tx
      .insert(t.quizScore)
      .values({ lineItemId: row.id, studentId, schoolId: row.schoolId, score: done.placed })
      .onConflictDoUpdate({
        target: [t.quizScore.lineItemId, t.quizScore.studentId],
        set: { score: done.placed },
      });
  return done;
}

export const quizzes = {
  get: os.quizzes.get.handler(async ({ context, input }) => {
    const row = await quizWork(context.db, input.assignmentId);
    await can.readWork(context, row.sectionId);
    const quiz = await quizOf(context.db, row.id);
    // Only for those who may save over it.
    if (!quiz || !(await savesGrading(context, row))) return quiz;
    return { ...quiz, version: versionOfQuiz(quiz) };
  }),

  save: os.quizzes.save.handler(async ({ context, input }) => {
    const { db, schoolId, today } = context;
    const found = await quizWork(db, input.assignmentId);
    await can.gradeWork(context, found.sectionId);
    const { assignmentId: _a, version, ...fields } = input;
    const grader = graderOf(context);
    return db.transaction(async (tx) => {
      // Saves of one quiz take turns.
      const row = await lockWorkToChange(tx, found.id);
      // Before the comparison: who may not change a closed quarter is told that, and no version.
      await guardClosed(tx, grader, row.sectionId, row.gradingPeriodId);
      const mine = contentsVersion(fields);
      const stored = await quizOf(tx, row.id);
      if (version !== undefined) {
        const held = stored ? versionOfQuiz(stored) : NONE;
        refuseStaleList({ version: held, contents: held }, mine, version);
      }
      if (fields.accommodations.length) {
        // Those with an accommodation already keep it after leaving the class or school (issue 947).
        const eligible = new Set([
          ...(await studentsOn(tx, row.sectionId, today)).map((p) => p.id),
          ...(stored?.accommodations.map((a) => a.studentId) ?? []),
        ]);
        const ids = fields.accommodations
          .map((accommodation) => accommodation.studentId)
          .filter((id) => !eligible.has(id));
        if (ids.length)
          throw new ORPCError("BAD_REQUEST", {
            message: "Some quiz accommodations can no longer be saved.",
            data: { reason: "quizAccommodationUnavailable", ids },
          });
      }
      await setLineItemPoints(tx, grader, row, quizPoints(input.questions));
      await tx
        .insert(t.quiz)
        .values({ lineItemId: row.id, schoolId, ...fields })
        .onConflictDoUpdate({ target: t.quiz.lineItemId, set: fields });
      return { assignmentId: row.id, ...fields, version: mine };
    });
  }),

  take: os.quizzes.take.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    const row = await quizWork(db, input.assignmentId);
    const studentId = input.studentId ?? viewer.id;
    const view = await can.studentWork(context, studentId);
    if (!view.sectionIds.includes(row.sectionId)) throw new ORPCError("FORBIDDEN");
    // Work scheduled for a later day stays hidden from students and parents (issue 198).
    if (!view.seesHeld && isScheduled(row, context.today)) throw new ORPCError("NOT_FOUND");
    const quiz = await quizOf(db, row.id);
    // seesHeld is the class's staff: only they see when a student left the tab.
    const staff = view.seesHeld;
    const attempts = await attemptsOf(db, row.id, studentId);
    const open = viewer.id === studentId ? attempts.find((a) => !handedIn(a)) : undefined;
    // Only this student's own accommodations reach them, never the class's list (issue 201).
    const own = quiz ? quizFor(quiz, studentId) : { attempts: 0, timeLimit: null, dueAt: null };
    return {
      questionCount: quiz?.questions.length ?? 0,
      attemptsAllowed: own.attempts,
      timeLimit: own.timeLimit,
      dueAt: own.dueAt,
      oneAtATime: quiz?.oneAtATime ?? false,
      needsCode: Boolean(quiz?.accessCode),
      attempts: attempts
        .filter(handedIn)
        .map((a) => attemptView(a, view.seesHeld || a.posted, staff)),
      typedScore: staff ? await typedScore(db, row.id, studentId) : null,
      open: open ? openView(open) : null,
    };
  }),

  start: os.quizzes.start.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    const row = await quizWork(db, input.assignmentId);
    await can.handIn(context, row.sectionId);
    if (isScheduled(row, context.today)) throw new ORPCError("NOT_FOUND");
    return db.transaction(async (tx) => {
      const quiz = await quizOf(tx, row.id);
      if (!quiz) throw new ORPCError("NOT_FOUND");
      // Two starts at once wait here, so the second carries on the first's attempt.
      await lockTaker(tx, row.id, viewer.id);
      const attempts = await attemptsOf(tx, row.id, viewer.id);
      const already = attempts.find((a) => !handedIn(a));
      if (already) return openView(already);
      const own = quizFor(quiz, viewer.id);
      if (attempts.length >= own.attempts)
        throw new ORPCError("BAD_REQUEST", { message: "No attempts left." });
      const code = (c: string | null | undefined) => c?.trim().toLocaleLowerCase();
      if (quiz.accessCode !== null && code(input.accessCode) !== code(quiz.accessCode))
        throw new ORPCError("BAD_REQUEST", { message: "Wrong access code." });
      const [open] = await tx
        .insert(t.quizAttempt)
        .values({
          id: `quiz-attempt-${crypto.randomUUID()}`,
          schoolId: row.schoolId,
          lineItemId: row.id,
          studentId: viewer.id,
          place: attempts.length,
          questions: quiz.questions,
          layout: layoutFor(quiz.questions, quiz.shuffle),
          timeLimit: own.timeLimit,
          startedAt: await schoolNow(tx),
          started: now(),
          submittedAt: null,
          answers: [],
          score: null,
          right: [],
          points: [],
          late: false,
          log: [],
          logDropped: 0,
          logIds: [],
        })
        .returning();
      if (!open) throw new ORPCError("INTERNAL_SERVER_ERROR");
      return openView(open);
    });
  }),

  submit: os.quizzes.submit.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    const row = await quizWork(db, input.assignmentId);
    await can.handIn(context, row.sectionId);
    return db.transaction(async (tx) => {
      await lockTaker(tx, row.id, viewer.id);
      const open = await openAttempt(tx, row.id, viewer.id);
      const answers = inQuizOrder(open.questions, open.layout, input.answers);
      if (!answers)
        throw new ORPCError("BAD_REQUEST", { message: "Answer each question once, in order." });
      const log = addLog(open, input.log);
      const [done] = await tx
        .update(t.quizAttempt)
        .set({
          answers,
          ...markQuiz(open.questions, answers),
          submittedAt: await schoolNow(tx),
          // Kept and marked late, never refused (issue 282).
          late: overTime(open.timeLimit, secondsSince(open)),
          ...log,
          logDropped: log.logDropped + input.logDropped,
        })
        .where(eq(t.quizAttempt.id, open.id))
        .returning();
      if (!done || !handedIn(done)) throw new ORPCError("INTERNAL_SERVER_ERROR");
      await scoreResult(tx, row, viewer.id, null);
      // Read after the score: a hold saved since the request began hides it.
      const { posted } = await lineItemFor(tx, row.id);
      return attemptView(done, posted, false);
    });
  }),

  log: os.quizzes.log.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    const row = await quizWork(db, input.assignmentId);
    await can.handIn(context, row.sectionId);
    // Only the signed-in student's own started attempt takes entries; a handed-in one is closed.
    await db.transaction(async (tx) => {
      await lockTaker(tx, row.id, viewer.id);
      const open = await openAttempt(tx, row.id, viewer.id);
      await tx
        .update(t.quizAttempt)
        .set(addLog(open, input.events))
        .where(eq(t.quizAttempt.id, open.id));
    });
    return { ok: true };
  }),

  mark: os.quizzes.mark.handler(async ({ context, input }) => {
    const { db, schoolId, viewer } = context;
    const row = await quizWork(db, input.assignmentId);
    await can.gradeWork(context, row.sectionId, input.studentId);
    await refuseAfterLeaving(db, { lineItemId: row.id, studentId: input.studentId });
    const grader = graderOf(context);
    return audit.change(db, async (tx) => {
      await lockTaker(tx, row.id, input.studentId);
      const attempt = (await attemptsOf(tx, row.id, input.studentId))
        .filter(handedIn)
        .find((a) => a.place === input.attempt);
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
      const [done] = await tx
        .update(t.quizAttempt)
        .set(markQuiz(attempt.questions, attempt.answers, essays))
        .where(eq(t.quizAttempt.id, attempt.id))
        .returning();
      if (!done || !handedIn(done)) throw new ORPCError("INTERNAL_SERVER_ERROR");
      const scored = await scoreResult(tx, row, input.studentId, grader, done.score !== null);
      // The score a mark puts in the gradebook is a teacher's grade change (ADR 0007).
      const before = scored?.before ?? null;
      const after = scored?.after;
      const statusChanged = after !== undefined && (before?.status ?? null) !== after.status;
      const [wasIn, isIn] = [before?.submittedAt ?? null, after?.submittedAt ?? null];
      const timeChanged = isIn !== null && wasIn !== isIn;
      return {
        result: { ...attemptView(done, true, true), result: after ?? null },
        audit:
          after !== undefined &&
          (statusChanged || timeChanged || (before?.score ?? null) !== after.score)
            ? {
                schoolId,
                actorId: viewer.id,
                action: "grade.changed" as const,
                subjectId: input.studentId,
                assignmentId: row.id,
                before: before?.score ?? null,
                after: after.score,
                ...(statusChanged && {
                  status: { before: before?.status ?? null, after: after.status },
                }),
                ...(timeChanged && { submittedAt: { before: wasIn, after: isIn } }),
              }
            : null,
      };
    });
  }),

  stats: os.quizzes.stats.handler(async ({ context, input }) => {
    const { db, today } = context;
    const row = await quizWork(db, input.assignmentId);
    await can.readWork(context, row.sectionId);
    const students = (await studentsOn(db, row.sectionId, today)).map((p) => p.id);
    const attempts = students.length
      ? await db
          .select()
          .from(t.quizAttempt)
          .where(
            and(eq(t.quizAttempt.lineItemId, row.id), inArray(t.quizAttempt.studentId, students)),
          )
          .orderBy(asc(t.quizAttempt.place))
      : [];
    // Each student's latest handed-in attempt.
    const latest = new Map(attempts.filter(handedIn).map((a) => [a.studentId, a]));
    return quizStats(
      (await quizOf(db, row.id))?.questions ?? [],
      [...latest.values()].map((a) => ({ ...a, questionIds: a.questions.map((q) => q.id) })),
    );
  }),
};
