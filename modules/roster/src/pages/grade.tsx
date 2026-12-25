import {
  errorKind,
  type QueueEntry,
  type SectionId,
  type SubmissionMode,
  mayInClass,
  workStatus,
} from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  ListChecksIcon,
  TableIcon,
  PencilIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { statusIcon } from "@school-os/ui/lib/icons";
import { Badge } from "@school-os/ui/components/badge";
import { Button, buttonVariants } from "@school-os/ui/components/button";
import { ClosedNote } from "@school-os/ui/components/closed-note";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { Textarea } from "@school-os/ui/components/textarea";
import { AttachmentList } from "@school-os/ui/components/work-attachments";
import { saveWithDraft, useDraft } from "@school-os/ui/lib/drafts";
import { personName, shortDate } from "@school-os/ui/lib/format";
import { useScreenCommand } from "@school-os/ui/lib/shortcuts";
import { gradeCommands } from "../manifest.ts";
import { cn } from "@school-os/ui/lib/utils";
import { QuizMarking, QuizTaken, useMarkingQuiz } from "@school-os/module-quizzes";
import { RubricGrading } from "@school-os/module-rubrics";
import { StandardsDetails } from "@school-os/module-standards";

import {
  useAssignments,
  useClosedGrades,
  useFiles,
  useMe,
  useSections,
  useGrade,
  useGradingQueue,
  useSetDueDate,
  useSetPosted,
} from "../hooks.ts";
import { AssignmentForm, type OpenedWork } from "./assignment-form.tsx";
import { CopyAssignment } from "./copy-assignment.tsx";

const marks = ["late", "missing", "excused"] as const;
const markOf = (status: unknown): (typeof marks)[number] | "auto" =>
  marks.find((m) => m === status) ?? "auto";
const isGraded = (e: QueueEntry) =>
  e.result?.status === "graded" || e.result?.status === "excused" || e.result?.score != null;

/**
 * Grade one assignment for the whole class without leaving the screen: pick a student (or step
 * through with Next), read their work, enter a score, comment and status, and save to move on.
 */
export function GradePage({
  sectionId,
  assignmentId,
}: {
  sectionId: SectionId;
  assignmentId: string;
}) {
  const { t } = useTranslation();
  const queue = useGradingQueue(assignmentId);
  const list = useAssignments(sectionId);
  const setPosted = useSetPosted();
  const [index, setIndex] = useState(0);
  // The work as it was when its form opened; each round starts the form again.
  const [editing, setEditing] = useState<{ work: OpenedWork; round: number } | null>(null);
  const [copying, setCopying] = useState(false);
  // Here, not in the form: Save and next replaces the form with the next student's.
  const [savedFor, setSavedFor] = useState<string>();
  const me = useMe();
  // Copies go only to the teacher's own other classes.
  const sections = useSections().data ?? [];
  const section = sections.find((s) => s.id === sectionId);
  // Someone who may only read the class's work sees the same screen with nothing to press.
  const edits = !!section && mayInClass(me.person, section, "changeGrades");
  const otherClasses = sections.filter(
    (s) => s.id !== sectionId && s.teacherIds.includes(me.person.id),
  );

  const closed = useClosedGrades(sectionId, queue.data?.assignment.lineItem.gradingPeriodId);
  // The title and instructions can still change; nothing a grade is worked out from.
  const grades = edits && (!closed || closed.mayChange);

  const entries = queue.data?.entries ?? [];
  const move = (by: number) =>
    setIndex((i) => Math.min(Math.max(i + by, 0), Math.max(entries.length - 1, 0)));
  // Repeats, so holding the keys steps through the class.
  useScreenCommand(gradeCommands.next, () => move(1), {
    repeat: true,
    enabled: entries.length > 0,
  });
  useScreenCommand(gradeCommands.previous, () => move(-1), {
    repeat: true,
    enabled: entries.length > 0,
  });

  // Outside the guard below, at the same place in both: work someone deleted must not take what was
  // typed with it before the person has read that it was deleted.
  const editor = editing && list.data && (
    <AssignmentForm
      key={editing.round}
      sectionId={sectionId}
      categories={list.data.categories}
      editing={editing.work}
      locked={!grades}
      onReload={(work) => setEditing({ work, round: editing.round + 1 })}
      open
      onOpenChange={() => setEditing(null)}
    />
  );
  if (!queue.data) {
    // Asked again, a deleted assignment has no data and no error for a moment: the editor stays.
    const kind = queue.isError ? errorKind(queue.error) : undefined;
    return (
      <>
        {!kind ? (
          <ListSkeleton rows={6} />
        ) : kind === "notFound" ? (
          <ErrorText>{t("work.notFound")}</ErrorText>
        ) : (
          <QueryError kind={kind} onRetry={queue.refetch} />
        )}
        {editor}
      </>
    );
  }
  const { assignment, standards } = queue.data;
  const item = assignment.lineItem;
  const current = entries[index];
  const done = entries.filter(isGraded).length;

  return (
    <>
      <section aria-labelledby="grade-heading" className="flex flex-col gap-4">
        <Link
          to="/classes/$sectionId/assignments"
          params={{ sectionId }}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeftIcon className="size-4 rtl:rotate-180" aria-hidden />
          {t("work.back")}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id="grade-heading" className="text-lg font-semibold" dir="auto">
              {t("work.gradeTitle", { title: item.title })}
            </h2>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {t("classes.assignments.due", { date: shortDate(item.dueAt) })} ·{" "}
              {t("work.progress", { done, total: entries.length })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {assignment.submission === "quiz" && (
              <Link
                to="/classes/$sectionId/assignments/$assignmentId/questions"
                params={{ sectionId, assignmentId }}
                className={buttonVariants({ variant: "outline" })}
              >
                <ListChecksIcon data-icon="inline-start" />
                {t("quizzes.questions")}
              </Link>
            )}
            {assignment.submission !== "quiz" && (
              <Link
                to="/classes/$sectionId/assignments/$assignmentId/rubric"
                params={{ sectionId, assignmentId }}
                className={buttonVariants({ variant: "outline" })}
              >
                <TableIcon data-icon="inline-start" />
                {t("rubrics.title")}
              </Link>
            )}
            {edits && list.data && (
              <Button variant="outline" onClick={() => setEditing({ work: queue.data, round: 0 })}>
                <PencilIcon data-icon="inline-start" />
                {t("work.edit")}
              </Button>
            )}
            {/* Quizzes and discussions carry questions and replies a copy can't take along. */}
            {/* A copy keeps the due date, so it would land in the closed quarter. */}
            {grades &&
              otherClasses.length > 0 &&
              assignment.submission !== "quiz" &&
              assignment.submission !== "discussion" && (
                <Button variant="outline" onClick={() => setCopying(true)}>
                  <CopyIcon data-icon="inline-start" />
                  {t("work.copy")}
                </Button>
              )}
            {grades && (
              <Button
                variant={assignment.posted ? "outline" : "default"}
                disabled={setPosted.isPending}
                onClick={() => setPosted.mutate({ assignmentId, posted: !assignment.posted })}
              >
                {assignment.posted ? t("work.hold") : t("work.post")}
              </Button>
            )}
          </div>
        </div>
        <p className="text-sm" aria-live="polite">
          {assignment.posted ? t("work.posted") : t("work.held")}
        </p>
        <ClosedNote closed={closed} />
        <StandardsDetails standards={standards} />
        {setPosted.isError && <ErrorText>{t("work.postFailed")}</ErrorText>}

        {copying && (
          <CopyAssignment
            assignmentId={assignmentId}
            classes={otherClasses}
            open
            onOpenChange={setCopying}
          />
        )}

        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("work.noStudents")}</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
            <nav aria-label={t("work.students")} className="hidden md:block">
              <ul className="flex flex-col divide-y rounded-xl border bg-card">
                {entries.map((e, i) => (
                  <li key={e.student.id}>
                    <button
                      type="button"
                      aria-current={i === index || undefined}
                      onClick={() => setIndex(i)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 p-2.5 text-start text-sm",
                        "hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring",
                        i === index && "bg-muted font-medium",
                      )}
                    >
                      <span className="min-w-0 truncate" dir="auto">
                        {e.student.familyName}, {e.student.givenName}
                        {e.left && (
                          <span className="ms-1 text-muted-foreground">· {t("work.left")}</span>
                        )}
                      </span>
                      <StatusBadge entry={e} />
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
            {current && (
              <div className="flex min-w-0 flex-col gap-4">
                <GradeForm
                  key={current.student.id}
                  entry={current}
                  assignmentId={assignmentId}
                  pointsPossible={item.pointsPossible}
                  mode={assignment.submission}
                  position={`${index + 1} / ${entries.length}`}
                  onPrevious={index > 0 ? () => move(-1) : undefined}
                  onNext={index < entries.length - 1 ? () => move(1) : undefined}
                  onSaved={setSavedFor}
                  readOnly={!grades}
                  closed={closed}
                />
                <p className="text-sm" aria-live="polite">
                  {savedFor && (
                    <>
                      <statusIcon.done
                        className="me-1 inline size-4 text-muted-foreground"
                        aria-hidden
                      />
                      {t("work.savedFor", { name: savedFor })}
                    </>
                  )}
                </p>
                {grades && !current.left && (
                  <DueDateForm
                    key={`due-${current.student.id}`}
                    entry={current}
                    assignmentId={assignmentId}
                    classDueAt={item.dueAt}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </section>
      {editor}
    </>
  );
}

function StatusBadge({ entry }: { entry: QueueEntry }) {
  const { t } = useTranslation();
  const status = entry.result ? workStatus(entry.result) : "notSubmitted";
  if (entry.result?.score != null)
    return <span className="text-sm tabular-nums">{entry.result.score}</span>;
  return (
    <Badge
      variant={status === "missing" ? "destructive" : status === "submitted" ? "done" : "secondary"}
    >
      {status === "excused" && <statusIcon.info data-icon="inline-start" aria-hidden />}
      {t(`work.status.${status}`)}
    </Badge>
  );
}

/** One student's own due date (issue 197): their to-do list, calendar and late marking follow it. */
function DueDateForm({
  entry,
  assignmentId,
  classDueAt,
}: {
  entry: QueueEntry;
  assignmentId: string;
  classDueAt: string;
}) {
  const { t } = useTranslation();
  const setDueDate = useSetDueDate();
  const id = useId();
  const [dueAt, setDueAt] = useState(entry.dueAt.slice(0, 16));
  const name = personName(entry.student);
  const own = entry.dueAt !== classDueAt;
  const save = (value: string | null) =>
    setDueDate.mutate(
      { assignmentId, studentId: entry.student.id, dueAt: value },
      { onSuccess: (r) => setDueAt(r.dueAt.slice(0, 16)) },
    );

  return (
    <form
      className="flex flex-col gap-2 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (dueAt) save(`${dueAt}:00`);
      }}
    >
      <Field>
        <FieldLabel htmlFor={id}>{t("work.dueFor", { name })}</FieldLabel>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={id}
            type="datetime-local"
            required
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
            className="w-auto"
          />
          <Button type="submit" variant="outline" disabled={setDueDate.isPending}>
            {t("work.saveDueDate")}
          </Button>
          {own && (
            <Button
              type="button"
              variant="ghost"
              disabled={setDueDate.isPending}
              onClick={() => save(null)}
            >
              {t("work.classDueDate")}
            </Button>
          )}
        </div>
      </Field>
      {own && (
        <p className="text-sm text-muted-foreground">
          {t("work.ownDueDate", { name, date: shortDate(classDueAt) })}
        </p>
      )}
      {setDueDate.isError && <ErrorText>{t("work.dueDateFailed")}</ErrorText>}
      <p className="text-sm" aria-live="polite">
        {setDueDate.isSuccess && (
          <>
            <statusIcon.done className="me-1 inline size-4 text-muted-foreground" aria-hidden />
            {t("work.dueDateSaved")}
          </>
        )}
      </p>
    </form>
  );
}

function GradeForm({
  entry,
  assignmentId,
  pointsPossible,
  mode,
  position,
  onPrevious,
  onNext,
  onSaved,
  readOnly,
  closed,
}: {
  entry: QueueEntry;
  assignmentId: string;
  pointsPossible: number;
  mode: SubmissionMode;
  position: string;
  onPrevious: (() => void) | undefined;
  onNext: (() => void) | undefined;
  /** Who was just saved, or undefined while a save is under way. */
  onSaved: (name: string | undefined) => void;
  readOnly: boolean;
  closed: { period: string; endsOn: string } | undefined;
}) {
  const { t } = useTranslation();
  const grade = useGrade();
  const files = useFiles();
  const ids = { score: useId(), comment: useId(), mark: useId() };
  const scoreInput = useRef<HTMLInputElement>(null);
  const { student, submission, result } = entry;
  const marking = useMarkingQuiz();
  const [score, setScore] = useState(result?.score == null ? "" : String(result.score));
  const draftKey = `grade-comment:${assignmentId}:${student.id}`;
  const [comment, setComment] = useDraft(draftKey, result?.comment);
  // Missing work that came in since is waiting for its score, so that score decides.
  const [mark, setMark] = useState(() =>
    markOf(result && result.score === null ? workStatus(result) : result?.status),
  );
  // The mark the teacher picked and hasn't saved: marking the quiz leaves that one.
  const picked = useRef<typeof mark>(undefined);
  const name = personName(student);

  // Focus the score so a teacher can type, press Ctrl+Enter, and type the next one.
  // Not on a touch screen, where it opens the keyboard over the work and hides the phone's menu.
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) scoreInput.current?.focus();
  }, []);
  const form = useRef<HTMLFormElement>(null);
  useScreenCommand(gradeCommands.saveNext, () => form.current?.requestSubmit(), {
    enabled: !readOnly && !grade.isPending && !marking,
  });

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (readOnly || marking) return;
    const value = score.trim() === "" ? null : Number(score);
    if (value !== null && !(value >= 0)) return;
    onSaved(undefined);
    let mounted = false;
    saveWithDraft({ [draftKey]: comment }, () =>
      grade.mutateAsync(
        {
          assignmentId,
          studentId: student.id,
          score: value,
          comment,
          ...(mark !== "auto" && { status: mark }),
        },
        {
          // No toast: it sat over "Save and next" (found by pnpm check:speed). An inline status
          // confirms instead, also when re-grading or saving the last student (no count change).
          onSuccess: () => {
            mounted = true;
            if (picked.current === mark) picked.current = undefined;
            onSaved(name);
          },
        },
      ),
    ).then(
      // A comment changed since the press stays open, so it can be saved too.
      ({ draftUnchanged }) => mounted && draftUnchanged && onNext?.(),
      // The form shows a failed save from `grade.isError`.
      () => {},
    );
  };

  return (
    <form
      ref={form}
      onSubmit={save}
      className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4"
      aria-label={name}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold" dir="auto">
          {name}
        </h3>
        <span className="text-sm text-muted-foreground tabular-nums">{position}</span>
      </div>

      <div className="flex flex-col gap-2 rounded-lg bg-muted p-3 text-sm">
        {submission ? (
          <>
            <p className="flex items-center gap-1 text-muted-foreground">
              <statusIcon.done className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span>
                {t("work.turnedInOn", { date: shortDate(submission.submittedAt) })}
                {result?.status === "late" && ` · ${t("work.status.late")}`}
              </span>
            </p>
            {submission.text && (
              <p className="whitespace-pre-wrap" dir="auto">
                {submission.text}
              </p>
            )}
            <AttachmentList items={submission.attachments} hrefFor={files.url} />
          </>
        ) : (
          <p className="text-muted-foreground">
            {mode === "online" ? (
              t("work.noWork")
            ) : mode === "discussion" ? (
              t("work.noReply")
            ) : mode === "quiz" ? (
              <QuizTaken assignmentId={assignmentId} studentId={student.id} result={result} />
            ) : (
              t("work.onPaper")
            )}
          </p>
        )}
      </div>

      {mode === "quiz" && (
        <QuizMarking
          assignmentId={assignmentId}
          studentId={student.id}
          readOnly={readOnly}
          closed={closed && { ...closed, score: result?.score ?? null }}
          onScore={(points) => setScore(String(points))}
          onStatus={(status) => !picked.current && setMark(markOf(status))}
        />
      )}
      {!readOnly && mode !== "quiz" && (
        <RubricGrading
          assignmentId={assignmentId}
          studentId={student.id}
          onScore={(points) => setScore(String(points))}
        />
      )}

      <fieldset disabled={readOnly} className="contents">
        <FieldGroup>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={ids.score}>{t("work.score")}</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  ref={scoreInput}
                  id={ids.score}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={score}
                  onChange={(e) => setScore(e.target.value)}
                  className="w-24 text-lg tabular-nums"
                />
                <span className="text-sm text-muted-foreground">
                  {t("work.outOf", { points: pointsPossible })}
                </span>
              </div>
            </Field>
            <Field>
              <FieldLabel htmlFor={ids.mark}>{t("work.markAs")}</FieldLabel>
              <Select
                items={[
                  { value: "auto", label: t("work.fromScore") },
                  ...marks.map((m) => ({ value: m, label: t(`work.status.${m}`) })),
                ]}
                value={mark}
                onValueChange={(v) => setMark((picked.current = markOf(v)))}
              >
                <SelectTrigger id={ids.mark} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">{t("work.fromScore")}</SelectItem>
                  {marks.map((m) => (
                    <SelectItem key={m} value={m}>
                      {t(`work.status.${m}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={ids.comment}>{t("work.comment")}</FieldLabel>
            <Textarea
              id={ids.comment}
              dir="auto"
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </Field>
        </FieldGroup>
      </fieldset>
      {grade.isError && (
        <ErrorText>
          {t(errorKind(grade.error) === "periodClosed" ? "errors.periodClosed" : "work.notGraded")}
        </ErrorText>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("work.previous")}
            disabled={!onPrevious}
            onClick={onPrevious}
          >
            <ChevronLeftIcon className="rtl:rotate-180" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("work.next")}
            disabled={!onNext}
            onClick={onNext}
          >
            <ChevronRightIcon className="rtl:rotate-180" />
          </Button>
        </div>
        {!readOnly && (
          <Button type="submit" disabled={grade.isPending || marking}>
            {t("work.saveNext")}
          </Button>
        )}
      </div>
      {!readOnly && <p className="text-xs text-muted-foreground">{t("work.shortcuts")}</p>}
    </form>
  );
}
