import { type QuizAnswer, type QuizQuestionForStudent } from "@school-os/contract";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { shortDate, time } from "@school-os/ui/lib/format";

import { emptyAnswer } from "../answers.ts";
import { AttemptLine } from "../components/attempt-line.tsx";
import { Question } from "../components/question.tsx";
import { TakeQuiz } from "../components/take-quiz.tsx";
import { useQuizAttempts, useStartQuiz } from "../hooks.ts";

/**
 * A quiz on the student's work page: their attempts, and the quiz itself while attempts remain.
 * A parent (`own` false) sees the attempts only; the class's staff also see each attempt's log.
 */
export function QuizWork({
  assignmentId,
  studentId,
  own,
}: {
  assignmentId: string;
  studentId: string | undefined;
  own: boolean;
}) {
  const { t } = useTranslation();
  const query = useQuizAttempts(assignmentId, studentId);
  if (!query.data)
    return query.isError ? (
      <ErrorText>{t("quizzes.loadFailed")}</ErrorText>
    ) : (
      <ListSkeleton rows={3} />
    );
  const {
    questionCount,
    attempts,
    attemptsAllowed,
    timeLimit,
    dueAt,
    oneAtATime,
    needsCode,
    open,
  } = query.data;
  if (questionCount === 0) return <p>{t("quizzes.notReady")}</p>;
  const left = attemptsAllowed - attempts.length;

  return (
    <div className="flex flex-col gap-4">
      {dueAt && (
        <p className="text-sm">
          {t(own ? "quizzes.dueOwn" : "quizzes.dueStudent", {
            when: `${shortDate(dueAt)} ${time(dueAt)}`,
          })}
        </p>
      )}
      {attempts.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm">
          {attempts.map((a, i) => (
            <li key={a.submittedAt}>
              <AttemptLine attempt={a} n={i + 1} />
            </li>
          ))}
        </ul>
      )}
      {own &&
        (open ? (
          <TakeQuiz
            assignmentId={assignmentId}
            questions={open.questions}
            secondsLeft={open.secondsLeft}
            startedAt={open.startedAt}
            oneAtATime={oneAtATime}
          />
        ) : left > 0 ? (
          <StartQuiz
            assignmentId={assignmentId}
            about={t("quizzes.about", { count: questionCount, left })}
            timeLimit={timeLimit}
            needsCode={needsCode}
            again={attempts.length > 0}
          />
        ) : (
          <p className="text-sm text-muted-foreground">{t("quizzes.noneLeft")}</p>
        ))}
      {!own && attempts.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("quizzes.notTaken")}</p>
      )}
    </div>
  );
}

function StartQuiz({
  assignmentId,
  about,
  timeLimit,
  needsCode,
  again,
}: {
  assignmentId: string;
  about: string;
  timeLimit: number | null;
  needsCode: boolean;
  again: boolean;
}) {
  const { t } = useTranslation();
  const start = useStartQuiz();
  const [code, setCode] = useState("");
  const codeId = useId();
  const wrongCode =
    needsCode && !!start.error && "code" in start.error && start.error.code === "BAD_REQUEST";

  const send = (e: FormEvent) => {
    e.preventDefault();
    // Full screen needs the click itself, so ask before the request. It may be refused.
    if (document.fullscreenEnabled && !document.fullscreenElement)
      document.documentElement.requestFullscreen().catch(() => {});
    start.mutate({ assignmentId, ...(needsCode && { accessCode: code }) });
  };

  return (
    <form onSubmit={send} className="flex flex-col items-start gap-2">
      <p className="text-sm text-muted-foreground">{about}</p>
      {timeLimit !== null && (
        <p className="text-sm text-muted-foreground">
          {t("quizzes.timeNote", { minutes: timeLimit })}
        </p>
      )}
      <p className="text-sm text-muted-foreground">{t("quizzes.watchNote")}</p>
      {needsCode && (
        <Field data-invalid={wrongCode} className="max-w-60">
          <FieldLabel htmlFor={codeId}>{t("quizzes.accessCode")}</FieldLabel>
          <Input
            id={codeId}
            required
            autoComplete="off"
            maxLength={50}
            value={code}
            aria-invalid={wrongCode}
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
      )}
      {start.isError && (
        <ErrorText>{wrongCode ? t("quizzes.codeWrong") : t("quizzes.startFailed")}</ErrorText>
      )}
      <Button type="submit" disabled={start.isPending}>
        {again ? t("quizzes.again") : t("quizzes.start")}
      </Button>
    </form>
  );
}

/** What marking a practice quiz gives back, by question in the order shown. */
export type PracticeResult = { right: boolean[]; score: number; total: number };

/**
 * A practice quiz (issue 207): the student answers and checks as often as they like. It is marked
 * at once and stored nowhere, so it never reaches the gradebook, the to-do list or report cards.
 */
export function PracticeQuiz({
  questions,
  check,
}: {
  questions: QuizQuestionForStudent[];
  check: (answers: QuizAnswer[]) => Promise<PracticeResult>;
}) {
  const { t } = useTranslation();
  const [answers, setAnswers] = useState<QuizAnswer[]>(() => questions.map(emptyAnswer));
  const [result, setResult] = useState<PracticeResult | null>(null);
  const [state, setState] = useState<"idle" | "checking" | "failed">("idle");
  // A changed answer makes the last result stale, so it goes.
  const set = (i: number, a: QuizAnswer) => {
    setAnswers((as) => as.map((x, j) => (j === i ? a : x)));
    setResult(null);
  };
  const send = (e: FormEvent) => {
    e.preventDefault();
    setState("checking");
    check(answers).then(
      (r) => {
        setResult(r);
        setState("idle");
      },
      () => setState("failed"),
    );
  };
  return (
    <form onSubmit={send} className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t("quizzes.practiceNote")}</p>
      <ol className="flex flex-col gap-4">
        {questions.map((q, i) => (
          <li key={q.id} className="flex flex-col gap-1">
            <Question question={q} n={i + 1} answer={answers[i]} onChange={(a) => set(i, a)} />
            {result && (
              <Badge variant={result.right[i] ? "done" : "destructive"} className="self-start">
                {result.right[i] ? t("quizzes.practiceRight") : t("quizzes.practiceWrong")}
              </Badge>
            )}
          </li>
        ))}
      </ol>
      <p aria-live="polite" className="font-medium empty:hidden">
        {result && t("quizzes.practiceScore", { score: result.score, total: result.total })}
      </p>
      {state === "failed" && <ErrorText>{t("quizzes.practiceFailed")}</ErrorText>}
      <Button type="submit" className="self-start" disabled={state === "checking"}>
        {t("quizzes.practiceCheck")}
      </Button>
    </form>
  );
}
