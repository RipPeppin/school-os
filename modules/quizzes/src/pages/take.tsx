import {
  blankParts,
  type QuizAnswer,
  type QuizAttempt,
  capLog,
  type QuizLogEntry,
  type QuizQuestionForStudent,
} from "@school-os/contract";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { Button } from "@school-os/ui/components/button";
import { Card, CardContent } from "@school-os/ui/components/card";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { Textarea } from "@school-os/ui/components/textarea";
import { shortDate, time } from "@school-os/ui/lib/format";

import { useQuizAttempts, useQuizLeaveLog, useStartQuiz, useSubmitQuiz } from "../hooks.ts";

function empty(q: QuizQuestionForStudent): QuizAnswer {
  switch (q.kind) {
    case "choice":
      return { kind: "choice", picked: [] };
    case "trueFalse":
      return { kind: "trueFalse", value: null };
    case "short":
    case "essay":
      return { kind: q.kind, text: "" };
    case "matching":
      return { kind: "matching", picked: q.lefts.map(() => null) };
    case "blank":
      return {
        kind: "blank",
        texts: blankParts(q.prompt)
          .slice(1)
          .map(() => ""),
      };
    case "number":
      return { kind: "number", value: null };
    default:
      return q satisfies never;
  }
}

/** Fully answered: a partly matched or partly filled question still counts as blank. */
function answered(a: QuizAnswer) {
  switch (a.kind) {
    case "choice":
      return a.picked.length > 0;
    case "short":
    case "essay":
      return a.text.trim() !== "";
    case "matching":
      return a.picked.every((p) => p !== null);
    case "blank":
      return a.texts.every((text) => text.trim() !== "");
    case "trueFalse":
    case "number":
      return a.value !== null;
    default:
      return a satisfies never;
  }
}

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
  if (query.isError) return <ErrorText>{t("quizzes.loadFailed")}</ErrorText>;
  if (!query.data) return <ListSkeleton rows={3} />;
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

function AttemptLine({ attempt, n }: { attempt: QuizAttempt; n: number }) {
  const { t } = useTranslation();
  const when = shortDate(attempt.submittedAt);
  const line =
    attempt.score !== null && attempt.right !== null
      ? t("quizzes.attemptScore", {
          n,
          when,
          right: attempt.right.filter(Boolean).length,
          count: attempt.right.filter((r) => r !== null).length,
          score: attempt.score,
        })
      : attempt.points?.includes(null)
        ? t("quizzes.attemptMarking", { n, when })
        : t("quizzes.attemptHeld", { n, when });
  const shown = (
    <>
      {line}
      {attempt.late && (
        <Badge variant="warning" className="ms-2">
          {t("quizzes.overTime")}
        </Badge>
      )}
    </>
  );
  if (!attempt.log) return shown;
  const times = (kind: QuizLogEntry["kind"]) => attempt.log?.filter((e) => e.kind === kind) ?? [];
  return (
    <>
      {shown}
      <span className="block text-muted-foreground">
        {t("quizzes.attemptLog", {
          start: time(attempt.startedAt),
          end: time(attempt.submittedAt),
          tab: times("leftTab").length,
          full: times("leftFullScreen").length,
        })}
        {attempt.logDropped > 0 &&
          ` ${t("quizzes.attemptLogDropped", { count: attempt.logDropped })}`}
      </span>
    </>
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

const mmss = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function TakeQuiz({
  assignmentId,
  questions,
  secondsLeft,
  startedAt,
  oneAtATime,
}: {
  assignmentId: string;
  questions: QuizQuestionForStudent[];
  secondsLeft: number | null;
  startedAt: string;
  oneAtATime: boolean;
}) {
  const { t } = useTranslation();
  const submit = useSubmitQuiz();
  const [answers, setAnswers] = useState<QuizAnswer[]>(() => questions.map(empty));
  const [shown, setShown] = useState(0);
  const [endsAt] = useState(() => (secondsLeft === null ? null : Date.now() + secondsLeft * 1000));
  const [left, setLeft] = useState(secondsLeft);
  const log = useQuizLeaveLog(assignmentId, startedAt);
  const blank = answers.filter((a) => !answered(a)).length;
  const set = (i: number, a: QuizAnswer) => setAnswers((as) => as.map((x, j) => (j === i ? a : x)));
  // The page shows a failed hand-in from `submit.isError`; the unsent log stays for the retry.
  const handIn = () => {
    void submit
      .mutateAsync({ assignmentId, answers, ...capLog(log.unsent()) })
      .then(log.clear, () => {});
  };

  // Note when the student leaves the tab or full screen. It only informs the teacher (issue 99).
  const { note } = log;
  useEffect(() => {
    const onVisibility = () => document.hidden && note("leftTab");
    const onFullScreen = () => !document.fullscreenElement && note("leftFullScreen");
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("fullscreenchange", onFullScreen);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("fullscreenchange", onFullScreen);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [note]);

  // The clock counts from the server's time left, so leaving the page doesn't stop it.
  useEffect(() => {
    const tick = () =>
      endsAt !== null && setLeft(Math.max(0, Math.round((endsAt - Date.now()) / 1000)));
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [endsAt]);

  // Hand in once when time runs out; a failed hand-in leaves the button to retry.
  const timeUp = left === 0;
  const handedInAtZero = useRef(false);
  useEffect(() => {
    if (!timeUp || handedInAtZero.current) return;
    handedInAtZero.current = true;
    handIn();
  });

  const send = (e: FormEvent) => {
    e.preventDefault();
    handIn();
  };
  const visible = oneAtATime ? [shown] : questions.map((_, i) => i);
  // One at a time, Previous and Next move focus to the question they show, so a screen reader
  // reads it and focus never stays on a button that just became disabled.
  const moved = useRef(false);
  // Each question is its own list item, so this runs when the next one appears.
  const focusShown = (el: HTMLLIElement | null) => {
    if (!el || !moved.current) return;
    moved.current = false;
    el.focus();
  };
  const go = (n: number) => {
    moved.current = true;
    setShown(n);
  };

  return (
    <form onSubmit={send} className="flex flex-col gap-4">
      {left !== null && (
        <p role="timer" className="self-start rounded-md bg-muted px-3 py-1 text-sm font-medium">
          {timeUp ? t("quizzes.timeUp") : t("quizzes.timeLeft", { time: mmss(left) })}
        </p>
      )}
      {left !== null && (
        <p aria-live="polite" className="sr-only">
          {left > 0 && left <= 60 ? t("quizzes.oneMinute") : ""}
        </p>
      )}
      {oneAtATime && (
        <p className="text-sm text-muted-foreground">
          {t("quizzes.progress", { n: shown + 1, count: questions.length })}
        </p>
      )}
      <ol className="flex flex-col gap-4">
        {visible.map((i) => {
          const q = questions[i];
          return (
            q && (
              <li
                key={i}
                value={i + 1}
                ref={oneAtATime ? focusShown : undefined}
                tabIndex={oneAtATime ? -1 : undefined}
                className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <Question question={q} n={i + 1} answer={answers[i]} onChange={(a) => set(i, a)} />
              </li>
            )
          );
        })}
      </ol>
      {oneAtATime && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={shown === 0}
            onClick={() => go(shown - 1)}
          >
            {t("quizzes.previous")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={shown === questions.length - 1}
            onClick={() => go(shown + 1)}
          >
            {t("quizzes.next")}
          </Button>
        </div>
      )}
      {/* Always in the page, so a change of its text is announced. */}
      <p className="text-sm text-muted-foreground empty:hidden" aria-live="polite">
        {blank > 0 ? t("quizzes.blank", { count: blank }) : ""}
      </p>
      {submit.isError && <ErrorText>{t("quizzes.sendFailed")}</ErrorText>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={submit.isPending}>
          {t("quizzes.handIn")}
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
        {t("quizzes.questionShort", { n })} {q.kind === "blank" ? t("quizzes.fillIn") : q.prompt}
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
              defaultValue={answer.value === null ? "" : String(answer.value)}
              onChange={(e) =>
                onChange({
                  kind: "number",
                  value: e.target.value === "" ? null : e.target.valueAsNumber,
                })
              }
            />
          )}
          {q.kind === "essay" && answer?.kind === "essay" && (
            <Textarea
              dir="auto"
              rows={6}
              aria-label={t("quizzes.yourAnswer")}
              maxLength={20000}
              value={answer.text}
              onChange={(e) => onChange({ kind: "essay", text: e.target.value })}
            />
          )}
          {q.kind === "blank" && answer?.kind === "blank" && (
            <p className="leading-10" dir="auto">
              {blankParts(q.prompt).map((part, i) => (
                <span key={i}>
                  {part}
                  {i < answer.texts.length && (
                    <Input
                      dir="auto"
                      className="mx-1 inline-flex w-36 align-baseline"
                      aria-label={t("quizzes.blankN", { n: i + 1 })}
                      maxLength={200}
                      value={answer.texts[i] ?? ""}
                      onChange={(e) =>
                        onChange({
                          kind: "blank",
                          texts: answer.texts.map((x, j) => (j === i ? e.target.value : x)),
                        })
                      }
                    />
                  )}
                </span>
              ))}
            </p>
          )}
          {q.kind === "matching" && answer?.kind === "matching" && (
            <div className="flex flex-col gap-2">
              {q.lefts.map((left, i) => {
                const items = [
                  { value: "", label: t("quizzes.pickMatch") },
                  ...q.rights.map((right, r) => ({ value: String(r), label: right })),
                ];
                return (
                  <div key={i} className="grid items-center gap-2 sm:grid-cols-2">
                    <span id={`${id}-left-${i}`} dir="auto">
                      {left}
                    </span>
                    <Select
                      items={items}
                      value={String(answer.picked[i] ?? "")}
                      onValueChange={(v) =>
                        onChange({
                          kind: "matching",
                          picked: answer.picked.map((p, j) =>
                            j === i ? (v === "" || v === null ? null : Number(v)) : p,
                          ),
                        })
                      }
                    >
                      <SelectTrigger aria-labelledby={`${id}-left-${i}`} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {items.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })}
            </div>
          )}
        </fieldset>
      </CardContent>
    </Card>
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
  const [answers, setAnswers] = useState<QuizAnswer[]>(() => questions.map(empty));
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
              <Badge variant={result.right[i] ? "success" : "destructive"} className="self-start">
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
