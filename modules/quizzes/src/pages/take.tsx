import type { QuizAnswer, QuizAttempt, QuizQuestionForStudent } from "@school-os/contract";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { Card, CardContent } from "@school-os/ui/components/card";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { shortDate } from "@school-os/ui/lib/format";

import { useQuizAttempts, useSubmitQuiz } from "../hooks.ts";

const empty = (q: QuizQuestionForStudent): QuizAnswer =>
  q.kind === "choice"
    ? { kind: "choice", picked: [] }
    : q.kind === "trueFalse"
      ? { kind: "trueFalse", value: null }
      : q.kind === "short"
        ? { kind: "short", text: "" }
        : { kind: "number", value: null };

const answered = (a: QuizAnswer) =>
  a.kind === "choice"
    ? a.picked.length > 0
    : a.kind === "short"
      ? a.text.trim() !== ""
      : a.value !== null;

/**
 * A quiz on the student's work page: their attempts, and the quiz itself while attempts remain.
 * A parent (`own` false) sees the attempts only.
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
  const [taking, setTaking] = useState(false);
  if (query.isError) return <ErrorText>{t("quizzes.loadFailed")}</ErrorText>;
  if (!query.data) return <ListSkeleton rows={3} />;
  const { questions, attempts, attemptsAllowed } = query.data;
  if (questions.length === 0) return <p>{t("quizzes.notReady")}</p>;
  const left = attemptsAllowed - attempts.length;

  return (
    <div className="flex flex-col gap-4">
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
        (taking ? (
          <TakeQuiz
            assignmentId={assignmentId}
            questions={questions}
            onDone={() => setTaking(false)}
          />
        ) : left > 0 ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm text-muted-foreground">
              {t("quizzes.about", { count: questions.length, left })}
            </p>
            <Button onClick={() => setTaking(true)}>
              {attempts.length === 0 ? t("quizzes.start") : t("quizzes.again")}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("quizzes.noneLeft")}</p>
        ))}
      {!own && attempts.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("quizzes.notTaken")}</p>
      )}
    </div>
  );
}

function AttemptLine({ attempt, n }: { attempt: QuizAttempt; n: number }) {
  const { t } = useTranslation();
  const when = shortDate(attempt.submittedAt);
  if (attempt.score === null || attempt.right === null)
    return <>{t("quizzes.attemptHeld", { n, when })}</>;
  return (
    <>
      {t("quizzes.attemptScore", {
        n,
        when,
        right: attempt.right.filter(Boolean).length,
        count: attempt.right.length,
        score: attempt.score,
      })}
    </>
  );
}

function TakeQuiz({
  assignmentId,
  questions,
  onDone,
}: {
  assignmentId: string;
  questions: QuizQuestionForStudent[];
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const submit = useSubmitQuiz();
  const [answers, setAnswers] = useState<QuizAnswer[]>(() => questions.map(empty));
  const blank = answers.filter((a) => !answered(a)).length;
  const set = (i: number, a: QuizAnswer) => setAnswers((as) => as.map((x, j) => (j === i ? a : x)));

  const send = (e: FormEvent) => {
    e.preventDefault();
    submit.mutate({ assignmentId, answers }, { onSuccess: onDone });
  };

  return (
    <form onSubmit={send} className="flex flex-col gap-4">
      <ol className="flex flex-col gap-4">
        {questions.map((q, i) => (
          <li key={i}>
            <Question question={q} n={i + 1} answer={answers[i]} onChange={(a) => set(i, a)} />
          </li>
        ))}
      </ol>
      {blank > 0 && (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {t("quizzes.blank", { count: blank })}
        </p>
      )}
      {submit.isError && <ErrorText>{t("quizzes.sendFailed")}</ErrorText>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={submit.isPending}>
          {t("quizzes.handIn")}
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          {t("quizzes.cancel")}
        </Button>
        <span className="text-sm text-muted-foreground">{t("quizzes.final")}</span>
      </div>
    </form>
  );
}

function Question({
  question: q,
  n,
  answer,
  onChange,
}: {
  question: QuizQuestionForStudent;
  n: number;
  answer: QuizAnswer | undefined;
  onChange: (a: QuizAnswer) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const legend = (
    <legend className="mb-2 flex w-full gap-2 font-medium">
      <span className="flex-1" dir="auto">
        {t("quizzes.questionShort", { n })} {q.prompt}
      </span>
      <span className="shrink-0 text-sm font-normal text-muted-foreground">
        {t("quizzes.pointsShort", { count: q.points })}
      </span>
    </legend>
  );

  return (
    <Card>
      <CardContent>
        <fieldset>
          {legend}
          {q.kind === "choice" && answer?.kind === "choice" && (
            <div className="flex flex-col gap-2">
              {q.multiple && (
                <p className="text-sm text-muted-foreground">{t("quizzes.pickAll")}</p>
              )}
              {q.options.map((option, i) =>
                q.multiple ? (
                  <label key={i} className="flex items-center gap-2">
                    <Checkbox
                      aria-labelledby={`${id}-${i}`}
                      checked={answer.picked.includes(i)}
                      onCheckedChange={(on) =>
                        onChange({
                          kind: "choice",
                          picked: on ? [...answer.picked, i] : answer.picked.filter((p) => p !== i),
                        })
                      }
                    />
                    <span id={`${id}-${i}`} dir="auto">
                      {option}
                    </span>
                  </label>
                ) : (
                  <label key={i} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name={id}
                      className="size-4 accent-primary"
                      checked={answer.picked[0] === i}
                      onChange={() => onChange({ kind: "choice", picked: [i] })}
                    />
                    <span dir="auto">{option}</span>
                  </label>
                ),
              )}
            </div>
          )}
          {q.kind === "trueFalse" && answer?.kind === "trueFalse" && (
            <div className="flex gap-6">
              {[true, false].map((value) => (
                <label key={String(value)} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={id}
                    className="size-4 accent-primary"
                    checked={answer.value === value}
                    onChange={() => onChange({ kind: "trueFalse", value })}
                  />
                  {value ? t("quizzes.true") : t("quizzes.false")}
                </label>
              ))}
            </div>
          )}
          {q.kind === "short" && answer?.kind === "short" && (
            <Input
              dir="auto"
              aria-label={t("quizzes.yourAnswer")}
              maxLength={500}
              value={answer.text}
              onChange={(e) => onChange({ kind: "short", text: e.target.value })}
            />
          )}
          {q.kind === "number" && answer?.kind === "number" && (
            <Input
              type="number"
              inputMode="decimal"
              className="max-w-40"
              aria-label={t("quizzes.yourAnswer")}
              onChange={(e) =>
                onChange({
                  kind: "number",
                  value: e.target.value === "" ? null : e.target.valueAsNumber,
                })
              }
            />
          )}
        </fieldset>
      </CardContent>
    </Card>
  );
}
