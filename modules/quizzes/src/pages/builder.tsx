import { Link } from "@tanstack/react-router";
import { quizPoints, type QuizQuestion, type Quiz, type SectionId } from "@school-os/contract";
import { ArrowLeftIcon } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { ErrorText } from "@school-os/ui/components/error-text";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { toast } from "@school-os/ui/components/toast";

import { QuestionList } from "../components/question-list.tsx";
import { useQuiz, useSaveQuiz } from "../hooks.ts";
import { Accommodations, fromDraft, toDraft } from "./accommodations.tsx";
import { QuizStatistics } from "./statistics.tsx";

/** The teacher writes a quiz's questions (issue 194). */
export function QuizBuilderPage({
  sectionId,
  assignmentId,
}: {
  sectionId: SectionId;
  assignmentId: string;
}) {
  const { t } = useTranslation();
  const quiz = useQuiz(assignmentId);
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link
        to="/classes/$sectionId/assignments/$assignmentId"
        params={{ sectionId, assignmentId }}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
      >
        <ArrowLeftIcon className="size-4 rtl:rotate-180" aria-hidden />
        {t("quizzes.back")}
      </Link>
      {quiz.isError ? (
        <ErrorText>{t("quizzes.loadFailed")}</ErrorText>
      ) : quiz.isPending ? (
        <ListSkeleton rows={4} />
      ) : (
        <>
          <Builder sectionId={sectionId} assignmentId={assignmentId} quiz={quiz.data} />
          {quiz.data && <QuizStatistics assignmentId={assignmentId} quiz={quiz.data} />}
        </>
      )}
    </div>
  );
}

function Builder({
  sectionId,
  assignmentId,
  quiz,
}: {
  sectionId: SectionId;
  assignmentId: string;
  quiz: Quiz | null;
}) {
  const { t } = useTranslation();
  const save = useSaveQuiz();
  const ids = useId();
  // Null while a question is unfinished; a new quiz starts with one empty question.
  const [questions, setQuestions] = useState<(QuizQuestion | null)[]>(
    () => quiz?.questions ?? [null],
  );
  const [attempts, setAttempts] = useState(String(quiz?.attempts ?? 1));
  const [timeLimit, setTimeLimit] = useState(quiz?.timeLimit ? String(quiz.timeLimit) : "");
  const [shuffle, setShuffle] = useState(quiz?.shuffle ?? false);
  const [oneAtATime, setOneAtATime] = useState(quiz?.oneAtATime ?? false);
  const [accessCode, setAccessCode] = useState(quiz?.accessCode ?? "");
  const [accommodations, setAccommodations] = useState(() =>
    (quiz?.accommodations ?? []).map(toDraft),
  );
  const [tried, setTried] = useState(false);
  const attemptCount = Number(attempts);
  const attemptsOk = Number.isInteger(attemptCount) && attemptCount >= 1 && attemptCount <= 10;
  const minutes = timeLimit.trim() === "" ? null : Number(timeLimit);
  const timeLimitOk =
    minutes === null || (Number.isInteger(minutes) && minutes >= 1 && minutes <= 600);
  const ready = questions.filter((q): q is QuizQuestion => q !== null);
  const adjusted = accommodations.map(fromDraft);
  const readyAccommodations = adjusted.filter((a) => a !== null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (
      ready.length !== questions.length ||
      readyAccommodations.length !== adjusted.length ||
      !attemptsOk ||
      !timeLimitOk ||
      questions.length === 0
    )
      return;
    save.mutate(
      {
        assignmentId,
        questions: ready,
        attempts: attemptCount,
        timeLimit: minutes,
        shuffle,
        oneAtATime,
        accessCode: accessCode.trim() || null,
        accommodations: readyAccommodations,
      },
      { onSuccess: () => toast.add({ title: t("quizzes.saved"), type: "success" }) },
    );
  };

  return (
    <PageSection
      title={t("quizzes.builderTitle")}
      description={t("quizzes.total", { count: quizPoints(ready) })}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <QuestionList initial={quiz?.questions ?? []} tried={tried} onChange={setQuestions} />
        <Field data-invalid={tried && !attemptsOk} className="max-w-48">
          <FieldLabel htmlFor={`${ids}-attempts`}>{t("quizzes.attempts")}</FieldLabel>
          <Input
            id={`${ids}-attempts`}
            type="number"
            inputMode="numeric"
            min={1}
            max={10}
            value={attempts}
            aria-invalid={tried && !attemptsOk}
            aria-describedby={tried && !attemptsOk ? `${ids}-attempts-error` : undefined}
            onChange={(e) => setAttempts(e.target.value)}
          />
          {tried && !attemptsOk && (
            <FieldError id={`${ids}-attempts-error`}>{t("quizzes.attemptsBad")}</FieldError>
          )}
        </Field>
        <FieldGroup>
          <Field data-invalid={tried && !timeLimitOk} className="max-w-60">
            <FieldLabel htmlFor={`${ids}-time-limit`}>{t("quizzes.timeLimit")}</FieldLabel>
            <Input
              id={`${ids}-time-limit`}
              type="number"
              inputMode="numeric"
              min={1}
              max={600}
              value={timeLimit}
              aria-invalid={tried && !timeLimitOk}
              aria-describedby={
                tried && !timeLimitOk
                  ? `${ids}-time-limit-help ${ids}-time-limit-error`
                  : `${ids}-time-limit-help`
              }
              onChange={(e) => setTimeLimit(e.target.value)}
            />
            <FieldDescription id={`${ids}-time-limit-help`}>
              {t("quizzes.timeLimitHelp")}
            </FieldDescription>
            {tried && !timeLimitOk && (
              <FieldError id={`${ids}-time-limit-error`}>{t("quizzes.timeLimitBad")}</FieldError>
            )}
          </Field>
          <Field className="max-w-60">
            <FieldLabel htmlFor={`${ids}-access-code`}>{t("quizzes.accessCode")}</FieldLabel>
            <Input
              id={`${ids}-access-code`}
              autoComplete="off"
              maxLength={50}
              value={accessCode}
              aria-describedby={`${ids}-access-code-help`}
              onChange={(e) => setAccessCode(e.target.value)}
            />
            <FieldDescription id={`${ids}-access-code-help`}>
              {t("quizzes.accessCodeHelp")}
            </FieldDescription>
          </Field>
          <Field orientation="horizontal">
            <Checkbox id={`${ids}-shuffle`} checked={shuffle} onCheckedChange={setShuffle} />
            <FieldLabel htmlFor={`${ids}-shuffle`} className="font-normal">
              {t("quizzes.shuffle")}
            </FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <Checkbox
              id={`${ids}-one-at-a-time`}
              checked={oneAtATime}
              onCheckedChange={setOneAtATime}
            />
            <FieldLabel htmlFor={`${ids}-one-at-a-time`} className="font-normal">
              {t("quizzes.oneAtATime")}
            </FieldLabel>
          </Field>
          <p className="text-sm text-muted-foreground">{t("quizzes.watchNoteTeacher")}</p>
        </FieldGroup>
        <Accommodations
          sectionId={sectionId}
          drafts={accommodations}
          onChange={setAccommodations}
          tried={tried}
        />
        <p className="text-sm text-muted-foreground">{t("quizzes.pointsNote")}</p>
        {save.isError && <ErrorText>{t("quizzes.saveFailed")}</ErrorText>}
        <Button type="submit" className="self-start" disabled={save.isPending}>
          {t("quizzes.save")}
        </Button>
      </form>
    </PageSection>
  );
}
