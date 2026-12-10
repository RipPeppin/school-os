import { Link } from "@tanstack/react-router";
import { QuizQuestion, quizPoints, type Quiz, type SectionId } from "@school-os/contract";
import { ArrowDownIcon, ArrowLeftIcon, ArrowUpIcon, PlusIcon, XIcon } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { Card, CardContent } from "@school-os/ui/components/card";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldError, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";

import { useQuiz, useSaveQuiz } from "../hooks.ts";

const KINDS = ["choice", "trueFalse", "short", "number"] as const;
type Kind = (typeof KINDS)[number];

/** One question in the form: every kind's fields as typed text, so switching kind keeps them. */
type Draft = {
  key: string;
  kind: Kind;
  prompt: string;
  points: string;
  options: { text: string; right: boolean }[];
  trueIsRight: boolean;
  accepted: string;
  answer: string;
  tolerance: string;
};

const blank = (): Draft => ({
  key: crypto.randomUUID(),
  kind: "choice",
  prompt: "",
  points: "1",
  options: [
    { text: "", right: true },
    { text: "", right: false },
  ],
  trueIsRight: true,
  accepted: "",
  answer: "",
  tolerance: "0",
});

function fromQuestion(q: QuizQuestion): Draft {
  const d = { ...blank(), kind: q.kind, prompt: q.prompt, points: String(q.points) };
  if (q.kind === "choice")
    return { ...d, options: q.options.map((text, i) => ({ text, right: q.correct.includes(i) })) };
  if (q.kind === "trueFalse") return { ...d, trueIsRight: q.correct };
  if (q.kind === "short") return { ...d, accepted: q.accepted.join("\n") };
  return { ...d, answer: String(q.answer), tolerance: String(q.tolerance) };
}

/** The question the draft describes, or null while it isn't finished. */
function toQuestion(d: Draft): QuizQuestion | null {
  const base = { prompt: d.prompt, points: Number(d.points) };
  const num = (s: string) => (s.trim() === "" ? Number.NaN : Number(s));
  const parsed = QuizQuestion.safeParse(
    d.kind === "choice"
      ? {
          ...base,
          kind: "choice",
          options: d.options.map((o) => o.text),
          correct: d.options.flatMap((o, i) => (o.right ? [i] : [])),
        }
      : d.kind === "trueFalse"
        ? { ...base, kind: "trueFalse", correct: d.trueIsRight }
        : d.kind === "short"
          ? { ...base, kind: "short", accepted: d.accepted.split("\n").filter((a) => a.trim()) }
          : { ...base, kind: "number", answer: num(d.answer), tolerance: num(d.tolerance) },
  );
  return parsed.success ? parsed.data : null;
}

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
        <Builder assignmentId={assignmentId} quiz={quiz.data} />
      )}
    </div>
  );
}

function Builder({ assignmentId, quiz }: { assignmentId: string; quiz: Quiz | null }) {
  const { t } = useTranslation();
  const save = useSaveQuiz();
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    quiz ? quiz.questions.map(fromQuestion) : [blank()],
  );
  const [attempts, setAttempts] = useState(String(quiz?.attempts ?? 1));
  const [tried, setTried] = useState(false);
  const questions = drafts.map(toQuestion);
  const attemptCount = Number(attempts);
  const attemptsOk = Number.isInteger(attemptCount) && attemptCount >= 1 && attemptCount <= 10;
  const ready = questions.filter((q): q is QuizQuestion => q !== null);

  const update = (key: string, change: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...change } : d)));
  const shift = (index: number, by: -1 | 1) =>
    setDrafts((ds) => {
      const next = [...ds];
      const [moved] = next.splice(index, 1);
      if (moved) next.splice(index + by, 0, moved);
      return next;
    });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (ready.length !== drafts.length || !attemptsOk || drafts.length === 0) return;
    save.mutate(
      { assignmentId, questions: ready, attempts: attemptCount },
      { onSuccess: () => toast.add({ title: t("quizzes.saved"), type: "success" }) },
    );
  };

  return (
    <PageSection
      title={t("quizzes.builderTitle")}
      description={t("quizzes.total", { count: quizPoints(ready) })}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <ol className="flex flex-col gap-4">
          {drafts.map((d, i) => (
            <li key={d.key}>
              <QuestionEditor
                draft={d}
                number={i + 1}
                invalid={tried && questions[i] === null}
                onChange={(change) => update(d.key, change)}
                controls={
                  <div className="flex items-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("quizzes.up", { n: i + 1 })}
                      disabled={i === 0}
                      onClick={() => shift(i, -1)}
                    >
                      <ArrowUpIcon aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("quizzes.down", { n: i + 1 })}
                      disabled={i === drafts.length - 1}
                      onClick={() => shift(i, 1)}
                    >
                      <ArrowDownIcon aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("quizzes.remove", { n: i + 1 })}
                      disabled={drafts.length === 1}
                      onClick={() => setDrafts((ds) => ds.filter((x) => x.key !== d.key))}
                    >
                      <XIcon aria-hidden />
                    </Button>
                  </div>
                }
              />
            </li>
          ))}
        </ol>
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => setDrafts((ds) => [...ds, blank()])}
        >
          <PlusIcon aria-hidden />
          {t("quizzes.addQuestion")}
        </Button>
        <Field data-invalid={tried && !attemptsOk} className="max-w-48">
          <FieldLabel htmlFor="quiz-attempts">{t("quizzes.attempts")}</FieldLabel>
          <Input
            id="quiz-attempts"
            type="number"
            inputMode="numeric"
            min={1}
            max={10}
            value={attempts}
            aria-invalid={tried && !attemptsOk}
            onChange={(e) => setAttempts(e.target.value)}
          />
          {tried && !attemptsOk && <FieldError>{t("quizzes.attemptsBad")}</FieldError>}
        </Field>
        <p className="text-sm text-muted-foreground">{t("quizzes.pointsNote")}</p>
        {save.isError && <ErrorText>{t("quizzes.saveFailed")}</ErrorText>}
        <Button type="submit" className="self-start" disabled={save.isPending}>
          {t("quizzes.save")}
        </Button>
      </form>
    </PageSection>
  );
}

function QuestionEditor({
  draft,
  number,
  invalid,
  onChange,
  controls,
}: {
  draft: Draft;
  number: number;
  invalid: boolean;
  onChange: (change: Partial<Draft>) => void;
  controls: ReactNode;
}) {
  const { t } = useTranslation();
  const id = useId();
  const kindLabel = (k: Kind) => t(`quizzes.kind.${k}`);
  const setOption = (i: number, change: Partial<Draft["options"][number]>) =>
    onChange({ options: draft.options.map((o, j) => (j === i ? { ...o, ...change } : o)) });

  return (
    <Card>
      <CardContent>
        <FieldGroup>
          <div className="flex items-center gap-2">
            <h3 className="flex-1 font-heading font-semibold">
              {t("quizzes.question", { n: number })}
            </h3>
            {controls}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_8rem]">
            <Field>
              <FieldLabel htmlFor={`${id}-kind`}>{t("quizzes.kindLabel")}</FieldLabel>
              <Select
                items={KINDS.map((k) => ({ value: k, label: kindLabel(k) }))}
                value={draft.kind}
                onValueChange={(v) => {
                  const kind = KINDS.find((k) => k === v);
                  if (kind) onChange({ kind });
                }}
              >
                <SelectTrigger id={`${id}-kind`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {kindLabel(k)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-points`}>{t("quizzes.points")}</FieldLabel>
              <Input
                id={`${id}-points`}
                type="number"
                inputMode="decimal"
                min={0}
                value={draft.points}
                onChange={(e) => onChange({ points: e.target.value })}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={`${id}-prompt`}>{t("quizzes.prompt")}</FieldLabel>
            <Textarea
              id={`${id}-prompt`}
              dir="auto"
              rows={2}
              value={draft.prompt}
              onChange={(e) => onChange({ prompt: e.target.value })}
            />
          </Field>

          {draft.kind === "choice" && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t("quizzes.options")}</legend>
              {draft.options.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Checkbox
                    checked={o.right}
                    aria-label={t("quizzes.rightOption", { n: i + 1 })}
                    onCheckedChange={(right) => setOption(i, { right })}
                  />
                  <Input
                    dir="auto"
                    aria-label={t("quizzes.option", { n: i + 1 })}
                    value={o.text}
                    onChange={(e) => setOption(i, { text: e.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("quizzes.removeOption", { n: i + 1 })}
                    disabled={draft.options.length <= 2}
                    onClick={() => onChange({ options: draft.options.filter((_, j) => j !== i) })}
                  >
                    <XIcon aria-hidden />
                  </Button>
                </div>
              ))}
              <p className="text-sm text-muted-foreground">{t("quizzes.optionsHelp")}</p>
              {draft.options.length < 10 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  onClick={() =>
                    onChange({ options: [...draft.options, { text: "", right: false }] })
                  }
                >
                  <PlusIcon aria-hidden />
                  {t("quizzes.addOption")}
                </Button>
              )}
            </fieldset>
          )}
          {draft.kind === "trueFalse" && (
            <Field>
              <FieldLabel htmlFor={`${id}-tf`}>{t("quizzes.rightAnswer")}</FieldLabel>
              <Select
                items={[
                  { value: "true", label: t("quizzes.true") },
                  { value: "false", label: t("quizzes.false") },
                ]}
                value={String(draft.trueIsRight)}
                onValueChange={(v) => onChange({ trueIsRight: v === "true" })}
              >
                <SelectTrigger id={`${id}-tf`} className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="true">{t("quizzes.true")}</SelectItem>
                  <SelectItem value="false">{t("quizzes.false")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          )}
          {draft.kind === "short" && (
            <Field>
              <FieldLabel htmlFor={`${id}-accepted`}>{t("quizzes.accepted")}</FieldLabel>
              <Textarea
                id={`${id}-accepted`}
                dir="auto"
                rows={3}
                value={draft.accepted}
                aria-describedby={`${id}-accepted-help`}
                onChange={(e) => onChange({ accepted: e.target.value })}
              />
              <p id={`${id}-accepted-help`} className="text-sm text-muted-foreground">
                {t("quizzes.acceptedHelp")}
              </p>
            </Field>
          )}
          {draft.kind === "number" && (
            <div className="grid grid-cols-2 gap-4 sm:max-w-sm">
              <Field>
                <FieldLabel htmlFor={`${id}-answer`}>{t("quizzes.rightAnswer")}</FieldLabel>
                <Input
                  id={`${id}-answer`}
                  type="number"
                  inputMode="decimal"
                  value={draft.answer}
                  onChange={(e) => onChange({ answer: e.target.value })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-tolerance`}>{t("quizzes.tolerance")}</FieldLabel>
                <Input
                  id={`${id}-tolerance`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={draft.tolerance}
                  onChange={(e) => onChange({ tolerance: e.target.value })}
                />
              </Field>
            </div>
          )}
          {invalid && <FieldError>{t(`quizzes.unfinished.${draft.kind}`)}</FieldError>}
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
