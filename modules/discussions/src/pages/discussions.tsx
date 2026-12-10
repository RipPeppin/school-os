import { Link } from "@tanstack/react-router";
import { hasRole } from "@school-os/contract";
import { CheckIcon, ChevronLeftIcon, MessagesSquareIcon, PaperclipIcon, XIcon } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { wordCount, type Attachment, type RichText, type SectionId } from "@school-os/contract";
import { Badge } from "@school-os/ui/components/badge";
import { Button } from "@school-os/ui/components/button";
import { Card, CardContent } from "@school-os/ui/components/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@school-os/ui/components/empty";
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
import {
  RichTextEditor,
  RichTextView,
  type RichTextLabels,
} from "@school-os/ui/components/rich-text-editor";
import { personName, shortDate } from "@school-os/ui/lib/format";

import { useCreateDiscussion, useDiscussion, useDiscussions, useMe, useReply } from "../hooks.ts";

const EMPTY: RichText = { type: "doc" };

function useEditorLabels(): RichTextLabels {
  const { t } = useTranslation();
  return {
    toolbar: t("editor.toolbar"),
    heading: t("editor.heading"),
    subheading: t("editor.subheading"),
    bold: t("editor.bold"),
    italic: t("editor.italic"),
    underline: t("editor.underline"),
    bulletList: t("editor.bulletList"),
    orderedList: t("editor.orderedList"),
    quote: t("editor.quote"),
    link: t("editor.link"),
    linkPrompt: t("editor.linkPrompt"),
    image: t("editor.image"),
    attach: t("editor.attach"),
  };
}

/** The class's Discussions tab: the list, or one discussion when `open` is set. */
export function DiscussionsPage({
  sectionId,
  open,
}: {
  sectionId: SectionId;
  open?: string | undefined;
}) {
  return open ? (
    <DiscussionThread id={open} sectionId={sectionId} />
  ) : (
    <DiscussionList sectionId={sectionId} />
  );
}

function DiscussionList({ sectionId }: { sectionId: SectionId }) {
  const { t } = useTranslation();
  const discussions = useDiscussions(sectionId);
  const me = useMe();
  const [creating, setCreating] = useState(false);
  const canStart = me.data && !hasRole(me.data.person, "student");

  return (
    <PageSection
      title={t("classes.tabs.discussions")}
      className="max-w-3xl"
      actions={
        canStart &&
        !creating && <Button onClick={() => setCreating(true)}>{t("discussions.new")}</Button>
      }
    >
      <div className="flex flex-col gap-4">
        {creating && <NewDiscussion sectionId={sectionId} onClose={() => setCreating(false)} />}
        {!discussions.data ? (
          <ListSkeleton rows={2} />
        ) : discussions.data.length === 0 ? (
          !creating && (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessagesSquareIcon />
                </EmptyMedia>
                <EmptyTitle>{t("discussions.none")}</EmptyTitle>
                <EmptyDescription>{t("discussions.noneDetail")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )
        ) : (
          <ul className="flex flex-col gap-3">
            {discussions.data.map((d) => (
              <li key={d.id}>
                <Link
                  to="/classes/$sectionId/discussions"
                  params={{ sectionId }}
                  search={{ open: d.id }}
                  className="flex flex-col gap-1 rounded-xl border bg-card p-4 hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <span dir="auto" className="font-medium">
                    {d.title}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {[
                      t("discussions.replies", { count: d.replyCount }),
                      d.minWords > 0 && t("discussions.minWords", { count: d.minWords }),
                      shortDate(d.createdAt),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageSection>
  );
}

function NewDiscussion({ sectionId, onClose }: { sectionId: SectionId; onClose: () => void }) {
  const { t } = useTranslation();
  const labels = useEditorLabels();
  const create = useCreateDiscussion();
  const promptLabel = useId();
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState<RichText>(EMPTY);
  const [minWords, setMinWords] = useState("0");
  const [tried, setTried] = useState(false);
  const titleMissing = title.trim() === "";
  const promptMissing = wordCount(prompt) === 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (titleMissing || promptMissing) return;
    create.mutate(
      { sectionId, title: title.trim(), prompt, minWords: Math.max(0, Number(minWords) || 0) },
      { onSuccess: onClose },
    );
  };

  return (
    <Card>
      <CardContent>
        <form onSubmit={submit} noValidate>
          <FieldGroup>
            <Field data-invalid={tried && titleMissing}>
              <FieldLabel htmlFor="discussion-title">{t("discussions.form.title")}</FieldLabel>
              <Input
                id="discussion-title"
                dir="auto"
                value={title}
                maxLength={200}
                aria-invalid={tried && titleMissing}
                onChange={(e) => setTitle(e.target.value)}
              />
              {tried && titleMissing && (
                <FieldError>{t("discussions.form.titleMissing")}</FieldError>
              )}
            </Field>
            <Field data-invalid={tried && promptMissing}>
              <FieldLabel id={promptLabel}>{t("discussions.form.prompt")}</FieldLabel>
              <RichTextEditor
                labels={labels}
                placeholder={t("discussions.form.promptPlaceholder")}
                aria-labelledby={promptLabel}
                aria-invalid={tried && promptMissing}
                onChange={setPrompt}
              />
              {tried && promptMissing && (
                <FieldError>{t("discussions.form.promptMissing")}</FieldError>
              )}
            </Field>
            <Field className="max-w-48">
              <FieldLabel htmlFor="discussion-min">{t("discussions.form.minWords")}</FieldLabel>
              <Input
                id="discussion-min"
                type="number"
                inputMode="numeric"
                min={0}
                max={5000}
                value={minWords}
                aria-describedby="discussion-min-help"
                onChange={(e) => setMinWords(e.target.value)}
              />
              <FieldDescription id="discussion-min-help">
                {t("discussions.form.minWordsHelp")}
              </FieldDescription>
            </Field>
            {create.isError && <p role="alert">{t("discussions.form.failed")}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                {t("discussions.form.cancel")}
              </Button>
              <Button type="submit" disabled={create.isPending}>
                {t("discussions.form.post")}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

function DiscussionThread({ id, sectionId }: { id: string; sectionId: SectionId }) {
  const { t } = useTranslation();
  const thread = useDiscussion(id);
  const back = (
    <Link
      to="/classes/$sectionId/discussions"
      params={{ sectionId }}
      className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
    >
      <ChevronLeftIcon className="size-4 rtl:rotate-180" aria-hidden />
      {t("discussions.all")}
    </Link>
  );

  if (thread.isError)
    return (
      <div className="flex flex-col gap-2">
        {back}
        <p role="alert">{t("discussions.notFound")}</p>
      </div>
    );
  if (!thread.data) return <ListSkeleton rows={3} />;

  const { discussion, replies, people } = thread.data;
  const nameOf = (personId: string) => {
    const p = people.find((x) => x.id === personId);
    return p ? personName(p) : "";
  };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {back}
      <article className="flex flex-col gap-3 rounded-xl border bg-card p-5">
        <h2 dir="auto" className="font-heading text-xl font-semibold">
          {discussion.title}
        </h2>
        <p className="text-sm text-muted-foreground">
          <bdi>{nameOf(discussion.authorId)}</bdi> · {shortDate(discussion.createdAt)}
        </p>
        <RichTextView value={discussion.prompt} />
        {discussion.minWords > 0 && (
          <Badge variant="secondary" className="self-start">
            {t("discussions.minWords", { count: discussion.minWords })}
          </Badge>
        )}
      </article>

      <section aria-labelledby="replies-heading" className="flex flex-col gap-3">
        <h3 id="replies-heading" className="font-medium">
          {t("discussions.replies", { count: replies.length })}
        </h3>
        {replies.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("discussions.noReplies")}</p>
        )}
        <ul className="flex flex-col gap-3">
          {replies.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 rounded-xl border p-4">
              <p className="text-sm">
                <bdi className="font-medium">{nameOf(r.authorId)}</bdi>{" "}
                <span className="text-muted-foreground">· {shortDate(r.createdAt)}</span>
              </p>
              <RichTextView value={r.body} />
              <AttachmentList files={r.attachments} />
            </li>
          ))}
        </ul>
      </section>

      <ReplyBox id={discussion.id} minWords={discussion.minWords} />
    </div>
  );
}

function fileSize(bytes: number, language: string) {
  return new Intl.NumberFormat(language === "ar" ? "ar-u-nu-latn" : "en-US", {
    style: "unit",
    unit: bytes < 1024 * 1024 ? "kilobyte" : "megabyte",
    maximumFractionDigits: bytes < 1024 * 1024 ? 0 : 1,
  }).format(bytes < 1024 * 1024 ? bytes / 1024 : bytes / 1024 / 1024);
}

function AttachmentList({
  files,
  onRemove,
}: {
  files: Attachment[];
  onRemove?: (i: number) => void;
}) {
  const { t, i18n } = useTranslation();
  if (files.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {files.map((f, i) => (
        <li
          key={`${f.name}-${i}`}
          className="flex items-center gap-1.5 rounded-lg border bg-muted px-2 py-1 text-sm"
        >
          <PaperclipIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <bdi className="max-w-48 truncate">{f.name}</bdi>
          <span className="text-muted-foreground">{fileSize(f.size, i18n.language)}</span>
          {onRemove && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("discussions.removeFile", { name: f.name })}
              onClick={() => onRemove(i)}
            >
              <XIcon aria-hidden />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function ReplyBox({ id, minWords }: { id: string; minWords: number }) {
  const { t } = useTranslation();
  const labels = useEditorLabels();
  const me = useMe();
  const reply = useReply();
  const labelId = useId();
  const countId = useId();
  const [body, setBody] = useState<RichText>(EMPTY);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [round, setRound] = useState(0);
  const [tried, setTried] = useState(false);
  const words = wordCount(body);
  // Only students are held to the minimum; a teacher's reply can be any length.
  const isStudent = hasRole(me.data?.person, "student");
  const short = isStudent && words < minWords;
  const empty = words === 0 && files.length === 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (short || empty) return;
    reply.mutate(
      { id, body, attachments: files },
      {
        onSuccess: () => {
          setBody(EMPTY);
          setFiles([]);
          setTried(false);
          setRound((n) => n + 1); // a fresh editor
        },
      },
    );
  };

  const met = minWords > 0 && words >= minWords;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-2">
      <h3 id={labelId} className="font-medium">
        {t("discussions.yourReply")}
      </h3>
      <RichTextEditor
        key={round}
        labels={labels}
        placeholder={t("discussions.replyPlaceholder")}
        aria-labelledby={labelId}
        aria-describedby={countId}
        aria-invalid={tried && (short || empty)}
        onChange={setBody}
        onAttach={(picked) =>
          setFiles((list) =>
            [
              ...list,
              ...picked.map((f) => ({
                name: f.name,
                size: f.size,
                mimeType: f.type || "application/octet-stream",
              })),
            ].slice(0, 10),
          )
        }
      />
      <AttachmentList
        files={files}
        onRemove={(i) => setFiles((l) => l.filter((_, j) => j !== i))}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p id={countId} className="flex items-center gap-1 text-sm text-muted-foreground">
          {met && <CheckIcon className="size-4 text-success" aria-hidden />}
          {minWords > 0
            ? t(isStudent ? "discussions.countOf" : "discussions.countTeacher", {
                count: words,
                min: minWords,
              })
            : t("discussions.count", { count: words })}
        </p>
        <Button type="submit" disabled={reply.isPending}>
          {t("discussions.post")}
        </Button>
      </div>
      {tried && short && (
        <p role="alert" className="text-sm text-destructive">
          {t("discussions.tooShort", { count: minWords - words })}
        </p>
      )}
      {tried && empty && !short && (
        <p role="alert" className="text-sm text-destructive">
          {t("discussions.empty")}
        </p>
      )}
      {reply.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t("discussions.failed")}
        </p>
      )}
    </form>
  );
}
