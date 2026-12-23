import {
  countedAttempt,
  errorKind,
  PersonId,
  type QuizAttempt,
  type QuizQuestion,
  type Result,
} from "@school-os/contract";
import { useId, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { shortDate } from "@school-os/ui/lib/format";
import { statusIcon } from "@school-os/ui/lib/icons";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";

import { useMarkQuiz, useQuiz, useQuizAttempts } from "../hooks.ts";

/**
 * Whether the student took the quiz, and when. The attempts know: a score can be typed or cleared without one.
 * It calls the best attempt the score only when it is: not before one is marked, nor over a typed score, a
 * missing or excused mark, or a score a closed quarter kept.
 */
export function QuizTaken({
  assignmentId,
  studentId,
  result,
}: {
  assignmentId: string;
  studentId: string;
  result: Result | null;
}) {
  const { t } = useTranslation();
  const attempts = useQuizAttempts(assignmentId, studentId).data?.attempts;
  // `QuizMarking` says when they don't load.
  if (!attempts) return null;
  const last = attempts.at(-1);
  if (!last) return t("work.quizNotTaken");
  const best = countedAttempt(attempts)?.score ?? null;
  const isScore =
    best !== null &&
    result?.status !== "missing" &&
    result?.status !== "excused" &&
    result?.score === best;
  return t(isScore ? "work.quizTaken" : "work.quizTakenOnly", {
    date: shortDate(last.submittedAt),
  });
}

/**
 * Essay answers in the grading view (issue 199): the teacher gives each one points, and the
 * attempt's score counts once every essay has them. `onScore` gets the best attempt's new score,
 * unless the teacher typed their own score in the gradebook, which marking leaves alone (issue 307).
 */
export function QuizMarking({
  assignmentId,
  studentId,
  readOnly,
  closed,
  onScore,
}: {
  assignmentId: string;
  studentId: string;
  /** For staff who see the work but don't grade it. */
  readOnly: boolean;
  /** Its grading period, once closed, and the score in the grade: a quiz handed in after that isn't in it (issue 893). */
  closed: { period: string; endsOn: string; score: number | null } | undefined;
  onScore: (score: number) => void;
}) {
  const { t } = useTranslation();
  const quiz = useQuiz(assignmentId);
  const taken = useQuizAttempts(assignmentId, studentId);
  if (quiz.isError || taken.isError) return <ErrorText>{t("quizzes.loadFailed")}</ErrorText>;
  const questions = quiz.data?.questions ?? [];
  const attempts = taken.data?.attempts ?? [];
  const typed = taken.data?.typedScore ?? null;
  // Each attempt's essays by question ID, so an edit to the quiz since can't shift them.
  const essaysOf = (a: QuizAttempt) =>
    a.questionIds.flatMap((questionId, i) =>
      a.answers[i]?.kind === "essay"
        ? [{ questionId, i, q: questions.find((q) => q.id === questionId) }]
        : [],
    );
  const counts = countedAttempt(attempts);
  const late = closed &&
    typed === null &&
    counts &&
    counts.score !== null &&
    counts.submittedAt.slice(0, 10) > closed.endsOn &&
    counts.score !== closed.score && (
      <p className="text-sm">
        {t("quizzes.scoredAfterClose", { score: counts.score, period: closed.period })}
      </p>
    );
  if (attempts.every((a) => essaysOf(a).length === 0)) return late || null;
  const best = (n: number, score: number | null) =>
    Math.max(...attempts.map((a, k) => (k === n ? score : a.score) ?? 0));

  return (
    <section className="flex flex-col gap-3" aria-label={t("quizzes.markEssays")}>
      <h4 className="font-medium">{t("quizzes.markEssays")}</h4>
      {late}
      {typed !== null && (
        <p className="text-sm text-muted-foreground">
          {t("quizzes.typedScoreKept", { score: typed })}
        </p>
      )}
      {attempts.map((a, n) => (
        <AttemptEssays
          key={a.submittedAt}
          assignmentId={assignmentId}
          studentId={studentId}
          attempt={a}
          n={n}
          numbered={attempts.length > 1}
          essays={essaysOf(a)}
          readOnly={readOnly}
          // Asks again first: the teacher may have typed a score since this page loaded.
          onMarked={(score) => {
            if (score === null) return;
            void taken.refetch().then((fresh) => {
              if (fresh.data?.typedScore === null) onScore(best(n, score));
            });
          }}
        />
      ))}
    </section>
  );
}

function AttemptEssays({
  assignmentId,
  studentId,
  attempt,
  n,
  numbered,
  essays,
  readOnly,
  onMarked,
}: {
  assignmentId: string;
  studentId: string;
  attempt: QuizAttempt;
  n: number;
  numbered: boolean;
  /** `q` is the question as the quiz has it now; undefined once the teacher deleted it. */
  essays: { questionId: string; i: number; q: QuizQuestion | undefined }[];
  readOnly: boolean;
  onMarked: (score: number | null) => void;
}) {
  const { t } = useTranslation();
  const mark = useMarkQuiz();
  const id = useId();
  const [points, setPoints] = useState(() =>
    essays.map(({ i }) => String(attempt.points?.[i] ?? "")),
  );
  // The server checks each essay's own points; a deleted question has no maximum to show here.
  const parsed = essays.flatMap(({ questionId, q }, k) => {
    const value = Number(points[k]);
    return points[k]?.trim() !== "" && value >= 0 && value <= (q?.points ?? Infinity)
      ? [{ questionId, points: value }]
      : [];
  });

  const save = () => {
    if (parsed.length === 0) return;
    mark.mutate(
      { assignmentId, studentId: PersonId.parse(studentId), attempt: n, points: parsed },
      { onSuccess: (marked) => onMarked(marked.score) },
    );
  };
  // Enter saves these marks rather than the grade form around them.
  const onEnter = (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    save();
  };
  if (essays.length === 0) return null;

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3 text-sm">
      {numbered && <p className="font-medium">{t("quizzes.attemptN", { n: n + 1 })}</p>}
      {essays.map(({ questionId, i, q }, k) => {
        const answer = attempt.answers[i];
        const text = answer?.kind === "essay" ? answer.text.trim() : "";
        return (
          <div key={questionId} className="flex flex-col gap-2">
            <p className="text-muted-foreground" dir="auto">
              {q?.prompt ?? t("quizzes.removedQuestion")}
            </p>
            <p className="whitespace-pre-wrap" dir="auto">
              {text || t("quizzes.noAnswer")}
            </p>
            <Field className="max-w-48">
              <FieldLabel htmlFor={`${id}-${i}`}>{t("quizzes.points")}</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id={`${id}-${i}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={q?.points}
                  step="any"
                  className="w-24 tabular-nums"
                  disabled={readOnly}
                  value={points[k] ?? ""}
                  onKeyDown={onEnter}
                  onChange={(e) =>
                    setPoints((ps) => ps.map((p, j) => (j === k ? e.target.value : p)))
                  }
                />
                {q && (
                  <span className="text-muted-foreground">
                    {t("work.outOf", { points: q.points })}
                  </span>
                )}
              </div>
            </Field>
          </div>
        );
      })}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={mark.isPending || parsed.length === 0}
            onClick={save}
          >
            {t("quizzes.saveMarks")}
          </Button>
          <span aria-live="polite">
            {mark.isError
              ? t(
                  errorKind(mark.error) === "periodClosed"
                    ? "errors.periodClosed"
                    : "quizzes.marksFailed",
                )
              : mark.isSuccess && (
                  <>
                    <statusIcon.done
                      className="me-1 inline size-4 text-muted-foreground"
                      aria-hidden
                    />
                    {mark.data.score === null
                      ? t("quizzes.marksSavedWaiting")
                      : t("quizzes.marksSaved", { score: mark.data.score })}
                  </>
                )}
          </span>
        </div>
      )}
    </div>
  );
}
