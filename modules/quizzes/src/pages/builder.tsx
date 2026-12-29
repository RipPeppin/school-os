import { Link } from "@tanstack/react-router";
import {
  errorKind,
  QuizDraft,
  quizPoints,
  unavailableQuizAccommodations,
  type QuizQuestion,
  type Quiz,
  type SectionId,
} from "@school-os/contract";
import { ArrowLeftIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { Card, CardContent } from "@school-os/ui/components/card";
import { ClosedNote } from "@school-os/ui/components/closed-note";
import { ErrorText } from "@school-os/ui/components/error-text";
import { FieldError, FieldGroup } from "@school-os/ui/components/field";
import { Form, typedNumber, useSchoolForm } from "@school-os/ui/components/form";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { Reopenable, SaveProblem, useVersionedSave } from "@school-os/ui/components/save-problem";
import { toast } from "@school-os/ui/components/toast";

import { QuestionList } from "../components/question-list.tsx";
import { useLoadQuiz, useQuiz, useSaveQuiz, useWorkEditing } from "../hooks.ts";
import {
  Accommodations,
  type AccommodationDraft,
  fromDraft,
  ReadOnlyAccommodations,
  toDraft,
} from "./accommodations.tsx";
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
  const { canEdit, closed } = useWorkEditing(sectionId, assignmentId);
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
      <ClosedNote closed={closed} />
      {quiz.data === undefined ? (
        quiz.isError ? (
          <ErrorText>{t("quizzes.loadFailed")}</ErrorText>
        ) : (
          <ListSkeleton rows={4} />
        )
      ) : (
        <>
          {canEdit ? (
            <Reopenable current={{ quiz: quiz.data }}>
              {(opened, reopen) => (
                <Builder
                  sectionId={sectionId}
                  assignmentId={assignmentId}
                  inUse={!!quiz.data}
                  quiz={opened.quiz}
                  reopen={reopen}
                />
              )}
            </Reopenable>
          ) : (
            <ReadOnlyQuiz sectionId={sectionId} quiz={quiz.data} />
          )}
          {quiz.data && <QuizStatistics assignmentId={assignmentId} quiz={quiz.data} />}
        </>
      )}
    </div>
  );
}

function ReadOnlyQuiz({ sectionId, quiz }: { sectionId: SectionId; quiz: Quiz | null }) {
  const { t } = useTranslation();
  if (!quiz)
    return (
      <PageSection title={t("quizzes.builderTitle")}>
        <p className="text-sm text-muted-foreground">{t("quizzes.noQuestions")}</p>
      </PageSection>
    );
  return (
    <PageSection
      title={t("quizzes.builderTitle")}
      description={t("quizzes.total", { count: quizPoints(quiz.questions) })}
    >
      <ol className="flex flex-col gap-4">
        {quiz.questions.map((question, index) => (
          <li key={question.id}>
            <Card>
              <CardContent>
                <h3 className="font-medium">
                  {t("quizzes.question", { n: index + 1 })} · {t(`quizzes.kind.${question.kind}`)} ·{" "}
                  {t("quizzes.pointsShort", { count: question.points })}
                </h3>
                <p dir="auto" className="mt-2 whitespace-pre-wrap">
                  {question.prompt}
                </p>
                <ReadOnlyAnswer question={question} />
              </CardContent>
            </Card>
          </li>
        ))}
      </ol>
      <ul className="flex flex-col gap-1">
        <li>
          {t("quizzes.attempts")}: {quiz.attempts}
        </li>
        {quiz.timeLimit !== null && (
          <li>
            {t("quizzes.timeLimit")}: {quiz.timeLimit}
          </li>
        )}
        {quiz.accessCode && (
          <li>
            {t("quizzes.accessCode")}: <bdi>{quiz.accessCode}</bdi>
          </li>
        )}
        {quiz.shuffle && <li>{t("quizzes.shuffle")}</li>}
        {quiz.oneAtATime && <li>{t("quizzes.oneAtATime")}</li>}
      </ul>
      {quiz.accommodations.length > 0 && (
        <ReadOnlyAccommodations sectionId={sectionId} accommodations={quiz.accommodations} />
      )}
    </PageSection>
  );
}

function ReadOnlyAnswer({ question }: { question: QuizQuestion }) {
  const { t } = useTranslation();
  switch (question.kind) {
    case "choice":
      return (
        <ul className="mt-3 flex flex-col gap-1">
          {question.options.map((option, index) => (
            <li key={`${option}-${index}`} dir="auto">
              {option}{" "}
              {question.correct.includes(index) && (
                <span className="text-sm text-muted-foreground">
                  ({t("quizzes.practiceRight")})
                </span>
              )}
            </li>
          ))}
        </ul>
      );
    case "trueFalse":
      return (
        <p className="mt-2">
          {t("quizzes.rightAnswer")}: {t(question.correct ? "quizzes.true" : "quizzes.false")}
        </p>
      );
    case "short":
      return (
        <p className="mt-2 whitespace-pre-wrap">
          {t("quizzes.accepted")}: {question.accepted.join(", ")}
        </p>
      );
    case "number":
      return (
        <p className="mt-2">
          {t("quizzes.rightAnswer")}: {question.answer} · {t("quizzes.tolerance")}:{" "}
          {question.tolerance}
        </p>
      );
    case "matching":
      return (
        <ul className="mt-3 flex flex-col gap-1">
          {question.pairs.map((pair, index) => (
            <li key={`${pair.left}-${index}`} dir="auto">
              {pair.left} = {pair.right}
            </li>
          ))}
        </ul>
      );
    case "blank":
      return (
        <ol className="mt-3 flex flex-col gap-1">
          {question.blanks.map((answers, index) => (
            <li key={index}>
              {t("quizzes.blankN", { n: index + 1 })}: {answers.join(", ")}
            </li>
          ))}
        </ol>
      );
    case "essay":
      return null;
  }
  return null;
}

/** What is typed, as `QuizDraft` takes it. */
const draftOf = (assignmentId: string, typed: Typed) => ({
  ...typed,
  assignmentId,
  attempts: typedNumber(typed.attempts),
  timeLimit: typedNumber(typed.timeLimit) ?? null,
  accessCode: typed.accessCode.trim() || null,
  // Null while a number is out of range, which the schema refuses.
  accommodations: typed.accommodations.map(fromDraft),
});

type Typed = {
  /** Null while a question is unfinished. */
  questions: (QuizQuestion | null)[];
  attempts: string;
  timeLimit: string;
  shuffle: boolean;
  oneAtATime: boolean;
  accessCode: string;
  accommodations: AccommodationDraft[];
};

function Builder({
  sectionId,
  assignmentId,
  quiz,
  inUse,
  reopen,
}: {
  sectionId: SectionId;
  assignmentId: string;
  quiz: Quiz | null;
  /** There is a quiz now, which the one opened may not say. */
  inUse: boolean;
  reopen: (theirs: { quiz: Quiz | null }) => void;
}) {
  const { t } = useTranslation();
  const save = useSaveQuiz();
  const loadQuiz = useLoadQuiz(assignmentId);
  const starting: Typed = {
    // A new quiz starts with one empty question.
    questions: quiz?.questions ?? [null],
    attempts: String(quiz?.attempts ?? 1),
    timeLimit: quiz?.timeLimit ? String(quiz.timeLimit) : "",
    shuffle: quiz?.shuffle ?? false,
    oneAtATime: quiz?.oneAtATime ?? false,
    accessCode: quiz?.accessCode ?? "",
    accommodations: (quiz?.accommodations ?? []).map(toDraft),
  };
  const form = useSchoolForm({
    values: starting,
    schema: QuizDraft,
    toInput: (typed) => draftOf(assignmentId, typed),
    onSubmit: (draft, version: string | undefined) =>
      save.mutateAsync(
        { ...draft, version },
        {
          onSuccess: (saved) => {
            versioned.saved(saved.version);
            toast.add({ title: t("quizzes.saved"), type: "success" });
          },
        },
      ),
  });
  const versioned = useVersionedSave({
    opened: quiz ? quiz.version : "",
    error: save.error,
    saving: save.isPending,
    load: async () => ({ quiz: await loadQuiz() }),
    reopen,
    send: form.submit,
  });
  const { questions, accommodations } = form.values;
  const failure = errorKind(save.error);
  // The question list and accommodations say what is wrong themselves; this is for the rest.
  const listProblem = (error: string | undefined, unfinished: boolean) =>
    error && !unfinished && <FieldError>{error}</FieldError>;

  return (
    <PageSection
      title={t("quizzes.builderTitle")}
      description={t("quizzes.total", { count: quizPoints(questions.filter((q) => q !== null)) })}
    >
      <Form of={form} onSubmit={versioned.save} className="flex flex-col gap-4">
        {/* Still while the other version loads: what is typed now would be lost. */}
        <div inert={versioned.loading} className="flex flex-col gap-4">
          <form.Control name="questions">
            {({ error, tried }) => (
              <>
                <QuestionList
                  initial={quiz?.questions ?? []}
                  tried={tried}
                  onChange={(next) => form.set("questions", next)}
                />
                {listProblem(error, questions.includes(null))}
              </>
            )}
          </form.Control>
          <form.Number name="attempts" label={t("quizzes.attempts")} className="max-w-48" />
          <FieldGroup>
            <form.Number
              name="timeLimit"
              label={t("quizzes.timeLimit")}
              help={t("quizzes.timeLimitHelp")}
              className="max-w-60"
            />
            <form.Text
              name="accessCode"
              label={t("quizzes.accessCode")}
              help={t("quizzes.accessCodeHelp")}
              inputProps={{ autoComplete: "off" }}
              className="max-w-60"
            />
            <form.Checkbox name="shuffle" label={t("quizzes.shuffle")} />
            <form.Checkbox name="oneAtATime" label={t("quizzes.oneAtATime")} />
            <p className="text-sm text-muted-foreground">{t("quizzes.watchNoteTeacher")}</p>
          </FieldGroup>
          <form.Control name="accommodations">
            {({ error, tried }) => (
              <>
                <Accommodations
                  sectionId={sectionId}
                  drafts={accommodations}
                  onChange={(next) => form.set("accommodations", next)}
                  tried={tried}
                  unavailable={unavailableQuizAccommodations(save.error)}
                />
                {listProblem(
                  error,
                  accommodations.some((a) => fromDraft(a) === null),
                )}
              </>
            )}
          </form.Control>
          <p className="text-sm text-muted-foreground">{t("quizzes.pointsNote")}</p>
        </div>
        <SaveProblem
          of={versioned}
          refused={
            failure === "periodClosed" || failure === "quizAccommodationUnavailable"
              ? t(`errors.${failure}`)
              : t("quizzes.saveFailed")
          }
          note={inUse && t("quizzes.mineNote")}
        />
        <Button type="submit" className="self-start" disabled={save.isPending || versioned.blocked}>
          {t("quizzes.save")}
        </Button>
      </Form>
    </PageSection>
  );
}
