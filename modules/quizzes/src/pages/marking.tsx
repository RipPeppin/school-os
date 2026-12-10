import { PersonId, type QuizAttempt, type QuizQuestion } from "@school-os/contract";
import { useId, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";

import { useMarkQuiz, useQuiz, useQuizAttempts } from "../hooks.ts";

/**
 * Essay answers in the grading view (issue 199): the teacher gives each one points, and the
 * attempt's score counts once every essay has them. `onScore` gets the best attempt's new score.
 */
export function QuizMarking({
  assignmentId,
  studentId,
  onScore,
}: {
  assignmentId: string;
  studentId: string;
  onScore: (score: number) => void;
}) {
  const { t } = useTranslation();
  const quiz = useQuiz(assignmentId);
  const taken = useQuizAttempts(assignmentId, studentId);
  if (quiz.isError || taken.isError) return <ErrorText>{t("quizzes.loadFailed")}</ErrorText>;
  // shortcut: marks against the quiz's current questions; an edit after the attempt can shift
  // them, and the server then refuses the marks. Send the attempt's own questions if that bites.
  const essays = (quiz.data?.questions ?? []).flatMap((q, i) =>
    q.kind === "essay" ? [{ q, i }] : [],
  );
  const attempts = taken.data?.attempts ?? [];
  if (essays.length === 0 || attempts.length === 0) return null;
  const best = (n: number, score: number | null) =>
    Math.max(...attempts.map((a, k) => (k === n ? score : a.score) ?? 0));

  return (
    <section className="flex flex-col gap-3" aria-label={t("quizzes.markEssays")}>
      <h4 className="font-medium">{t("quizzes.markEssays")}</h4>
      {attempts.map((a, n) => (
        <AttemptEssays
          key={a.submittedAt}
          assignmentId={assignmentId}
          studentId={studentId}
          attempt={a}
          n={n}
          numbered={attempts.length > 1}
          essays={essays}
          onMarked={(score) => score !== null && onScore(best(n, score))}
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
  onMarked,
}: {
  assignmentId: string;
  studentId: string;
  attempt: QuizAttempt;
  n: number;
  numbered: boolean;
  essays: { q: QuizQuestion; i: number }[];
  onMarked: (score: number | null) => void;
}) {
  const { t } = useTranslation();
  const mark = useMarkQuiz();
  const id = useId();
  const [points, setPoints] = useState(() =>
    essays.map(({ i }) => String(attempt.points?.[i] ?? "")),
  );
  const parsed = essays.flatMap(({ q, i }, k) => {
    const value = Number(points[k]);
    return points[k]?.trim() !== "" && value >= 0 && value <= q.points
      ? [{ question: i, points: value }]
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

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3 text-sm">
      {numbered && <p className="font-medium">{t("quizzes.attemptN", { n: n + 1 })}</p>}
      {essays.map(({ q, i }, k) => {
        const answer = attempt.answers[i];
        const text = answer?.kind === "essay" ? answer.text.trim() : "";
        return (
          <div key={i} className="flex flex-col gap-2">
            <p className="text-muted-foreground" dir="auto">
              {q.prompt}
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
                  max={q.points}
                  step="any"
                  className="w-24 tabular-nums"
                  value={points[k] ?? ""}
                  onKeyDown={onEnter}
                  onChange={(e) =>
                    setPoints((ps) => ps.map((p, j) => (j === k ? e.target.value : p)))
                  }
                />
                <span className="text-muted-foreground">
                  {t("work.outOf", { points: q.points })}
                </span>
              </div>
            </Field>
          </div>
        );
      })}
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
            ? t("quizzes.marksFailed")
            : mark.isSuccess &&
              (mark.data.score === null
                ? t("quizzes.marksSavedWaiting")
                : t("quizzes.marksSaved", { score: mark.data.score }))}
        </span>
      </div>
    </div>
  );
}
