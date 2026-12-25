import { Link } from "@tanstack/react-router";
import { errorKind, hasRole, periodClosed, type WorkAttachment } from "@school-os/contract";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { statusIcon } from "@school-os/ui/lib/icons";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldLabel } from "@school-os/ui/components/field";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";

import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";
import { AttachmentList, AttachmentsField } from "@school-os/ui/components/work-attachments";
import { shortDate } from "@school-os/ui/lib/format";
import { saveWithDraft, useDraft, useDraftReceipt } from "@school-os/ui/lib/drafts";

import { QuizWork } from "@school-os/module-quizzes";
import { RubricView } from "@school-os/module-rubrics";
import { StandardsList } from "@school-os/module-standards";
import { useAssignment, useFiles, useMe, useSubmitWork } from "../hooks.ts";

/**
 * One assignment for a student (or their parent, read-only): the instructions, their work, and the
 * score and comment once the teacher posts them.
 */
export function WorkPage({
  assignmentId,
  studentId,
}: {
  assignmentId: string;
  studentId?: string | undefined;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const query = useAssignment(assignmentId, studentId);
  const files = useFiles();
  if (!query.data) {
    if (!query.isError) return <ListSkeleton rows={4} />;
    const kind = errorKind(query.error);
    return kind === "notFound" ? (
      <Page width="narrow">
        <PageHeader title={t("work.notFound")} />
        <p role="alert">{t("work.notFoundDetail")}</p>
        <Link to="/" className="underline underline-offset-4">
          {t("work.notFoundBack")}
        </Link>
      </Page>
    ) : (
      <QueryError kind={kind} onRetry={query.refetch} />
    );
  }
  const { assignment, section, submission, result, counted, standards } = query.data;
  const item = assignment.lineItem;
  const own = hasRole(me.person, "student") && (!studentId || studentId === me.person.id);
  // Nothing is handed in after leaving the school (issue 947).
  const left = me.students.find((s) => s.id === me.person.id)?.left;
  // Late work still reaches the teacher, but a closed quarter's grade doesn't move by itself (issue 893).
  const closed =
    own && periodClosed(me.school.gradingPeriods, item.gradingPeriodId, me.today)
      ? me.school.gradingPeriods.find((p) => p.id === item.gradingPeriodId)
      : undefined;
  const graded = result?.score != null || result?.status === "excused";

  return (
    <Page width="narrow">
      <PageHeader
        title={<span dir="auto">{item.title}</span>}
        description={`${section.courseName} · ${t(`work.kind.${item.kind}`)} · ${t(
          "classes.assignments.due",
          { date: shortDate(item.dueAt) },
        )} · ${t("classes.assignments.outOf", { points: item.pointsPossible })}`}
      />
      <PageSection title={t("work.instructions")}>
        <p className="whitespace-pre-wrap" dir="auto">
          {item.description || t("work.noInstructions")}
        </p>
        <AttachmentList items={assignment.attachments} hrefFor={files.url} />
      </PageSection>

      <PageSection title={t("work.feedback")}>
        {graded ? (
          <div className="flex flex-col gap-2">
            <p className="text-2xl font-semibold tabular-nums">
              {result.status === "excused" && (
                <statusIcon.info className="me-2 inline size-5 text-muted-foreground" aria-hidden />
              )}
              {result.status === "excused"
                ? t("work.status.excused")
                : t("work.scoreOf", {
                    score: counted?.score ?? result.score,
                    points: item.pointsPossible,
                  })}
            </p>
            {counted != null && counted.beforePenalty !== null && (
              <p className="text-sm text-muted-foreground">
                {t("classes.grades.latePenalty", { score: counted.beforePenalty })}
              </p>
            )}
            {result.comment && (
              <p className="whitespace-pre-wrap" dir="auto">
                {result.comment}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("work.awaiting")}</p>
        )}
        {assignment.submission !== "quiz" && (
          <RubricView assignmentId={assignmentId} studentId={studentId} />
        )}
      </PageSection>

      <PageSection title={t("work.yourWork")}>
        {closed && <p className="text-sm">{t("work.closedNote", { period: closed.name })}</p>}
        {assignment.submission === "paper" && <p>{t("work.paperNote")}</p>}
        {assignment.submission === "none" && <p>{t("work.noneNote")}</p>}
        {assignment.submission === "discussion" &&
          (own ? (
            <Link
              to="/discussions"
              search={{ class: section.id }}
              className="text-primary underline-offset-4 hover:underline"
            >
              {t("work.discussionNote")}
            </Link>
          ) : (
            <p>{t("work.discussionNoteFamily")}</p>
          ))}
        {assignment.submission === "quiz" && (
          <QuizWork assignmentId={assignmentId} studentId={studentId} own={own && !left} />
        )}
        {submission && (
          <div className="flex flex-col gap-2 rounded-lg bg-muted p-3 text-sm">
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
          </div>
        )}
        {own && !left && assignment.submission === "online" && (
          <HandIn assignmentId={assignmentId} again={Boolean(submission)} />
        )}
      </PageSection>

      {standards.length > 0 && (
        <PageSection title={t("standards.title")} description={t("standards.tag.familyHelp")}>
          <StandardsList standards={standards} />
        </PageSection>
      )}
    </Page>
  );
}

function HandIn({ assignmentId, again }: { assignmentId: string; again: boolean }) {
  const { t } = useTranslation();
  const submit = useSubmitWork();
  const files = useFiles();
  const id = useId();
  const draftKey = `hand-in:${assignmentId}`;
  const [text, setText] = useDraft(draftKey);
  useDraftReceipt(draftKey, () => setText(""));
  const [attachments, setAttachments] = useState<WorkAttachment[]>([]);
  const [empty, setEmpty] = useState(false);
  const [uploading, setUploading] = useState(false);

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (submit.isPending || uploading) return;
    if (!text.trim() && attachments.length === 0) {
      setEmpty(true);
      return;
    }
    setEmpty(false);
    // The form shows a failed hand-in from `submit.isError`.
    saveWithDraft({ [draftKey]: text }, () =>
      submit.mutateAsync(
        { assignmentId, text, attachments },
        {
          onSuccess: () => {
            toast.add({ title: t("work.sent"), type: "success" });
            // A file or link added while it was sending stays for the next hand-in.
            setAttachments((now) => now.filter((a) => !attachments.includes(a)));
          },
        },
      ),
    ).then(
      ({ draftUnchanged }) => draftUnchanged && setText(""),
      () => {},
    );
  };

  return (
    <form onSubmit={send} noValidate className="flex flex-col gap-3">
      <Field>
        <FieldLabel htmlFor={id}>{t("work.answer")}</FieldLabel>
        <Textarea
          id={id}
          dir="auto"
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <AttachmentsField
        value={attachments}
        onChange={setAttachments}
        upload={files.upload}
        hrefFor={files.url}
        onUploadingChange={setUploading}
        labels={{
          addFile: t("work.addFile"),
          uploading: t("work.uploading"),
          uploadFailed: t("work.uploadFailed"),
          link: t("work.link"),
          addLink: t("work.addLink"),
          badLink: t("work.badLink"),
          remove: (name) => t("work.remove", { name }),
        }}
      />
      {empty && <ErrorText>{t("work.needSomething")}</ErrorText>}
      {submit.isError && <ErrorText>{t("work.notSent")}</ErrorText>}
      <div>
        <Button type="submit" disabled={submit.isPending || uploading}>
          {again ? t("work.turnInAgain") : t("work.turnIn")}
        </Button>
      </div>
    </form>
  );
}
