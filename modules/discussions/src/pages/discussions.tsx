import { Link } from "@tanstack/react-router";
import { errorKind, hasRole } from "@school-os/contract";
import { CheckIcon, ChevronLeftIcon, MessagesSquareIcon, PaperclipIcon, XIcon } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { wordCount, type Attachment, type RichText, type SectionId } from "@school-os/contract";
import { Badge } from "@school-os/ui/components/badge";
import { Button } from "@school-os/ui/components/button";
import { Card, CardContent } from "@school-os/ui/components/card";
import { Checkbox } from "@school-os/ui/components/checkbox";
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
import { QueryError } from "@school-os/ui/components/query-error";
import { PageHeader, PageSection } from "@school-os/ui/components/page";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import {
  RichTextEditor,
  RichTextView,
  type RichTextLabels,
} from "@school-os/ui/components/rich-text-editor";
import { personName, shortDate } from "@school-os/ui/lib/format";

import {
  useCategories,
  useCreateDiscussion,
  useDiscussion,
  useDiscussions,
  useMe,
  useMySections,
  useReply,
} from "../hooks.ts";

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

/** Where discussion links go: the class tab for staff, or the student's own Discussions page. */
type Place = { sectionId: SectionId; student: boolean };

function ToDiscussion({
  place,
  open,
  className,
  children,
}: {
  place: Place;
  open?: string;
  className: string;
  children: ReactNode;
}) {
  return place.student ? (
    <Link to="/discussions" search={{ class: place.sectionId, open }} className={className}>
      {children}
    </Link>
  ) : (
    <Link
      to="/classes/$sectionId/discussions"
      params={{ sectionId: place.sectionId }}
      search={{ open }}
      className={className}
    >
      {children}
    </Link>
  );
}

/** The class's Discussions tab: the list, or one discussion when `open` is set. */
export function DiscussionsPage({
  sectionId,
  open,
  student = false,
}: {
  sectionId: SectionId;
  open?: string | undefined;
  /** On the student's own page rather than the class tab. */
  student?: boolean;
}) {
  const place = { sectionId, student };
  return open ? <DiscussionThread id={open} place={place} /> : <DiscussionList place={place} />;
}

/** A student's discussions, one class at a time (?class=), and one discussion (?open=). */
export function StudentDiscussionsPage({
  classId,
  open,
}: {
  classId?: string | undefined;
  open?: string | undefined;
}) {
  const { t } = useTranslation();
  const sections = useMySections();
  if (!sections.data)
    return sections.isError ? (
      <QueryError kind={errorKind(sections.error)} onRetry={sections.refetch} />
    ) : (
      <ListSkeleton rows={5} />
    );
  const current = sections.data.find((s) => s.id === classId) ?? sections.data[0];
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("discussions.title")} />
      {!current ? (
        <p className="text-muted-foreground">{t("discussions.noClasses")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_3fr]">
          <PageSection title={t("discussions.classes")}>
            <ul className="flex flex-col gap-2">
              {sections.data.map((s) => (
                <li key={s.id}>
                  <Link
                    to="/discussions"
                    search={{ class: s.id }}
                    aria-current={s.id === current.id ? "true" : undefined}
                    className="flex rounded-xl border bg-card p-3 font-medium outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring aria-[current]:border-primary aria-[current]:ring-1 aria-[current]:ring-primary"
                  >
                    <span dir="auto">{s.courseName}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </PageSection>
          <DiscussionsPage key={current.id} sectionId={current.id} open={open} student />
        </div>
      )}
    </div>
  );
}

function DiscussionList({ place }: { place: Place }) {
  const { sectionId } = place;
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
          discussions.isError ? (
            <QueryError kind={errorKind(discussions.error)} onRetry={discussions.refetch} />
          ) : (
            <ListSkeleton rows={2} />
          )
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
                <ToDiscussion
                  place={place}
                  open={d.id}
                  className="flex flex-col gap-1 rounded-xl border bg-card p-4 hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <span dir="auto" className="font-medium">
                    {d.title}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {[
                      d.assignmentId && t("discussions.graded"),
                      t("discussions.replies", { count: d.replyCount }),
                      d.minWords > 0 && t("discussions.minWords", { count: d.minWords }),
                      shortDate(d.createdAt),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </ToDiscussion>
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
  const [postFirst, setPostFirst] = useState(false);
  const [graded, setGraded] = useState(false);
  const categories = useCategories(sectionId, graded);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [points, setPoints] = useState("10");
  const [dueAt, setDueAt] = useState("");
  const [tried, setTried] = useState(false);
  const titleMissing = title.trim() === "";
  const promptMissing = wordCount(prompt) === 0;
  const category = categoryId ?? categories.data?.[0]?.id ?? null;
  const pointsBad = !(Number(points) > 0);
  const gradedBad = graded && (!category || pointsBad || !dueAt);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (create.isPending) return;
    setTried(true);
    if (titleMissing || promptMissing || gradedBad) return;
    create.mutate(
      {
        sectionId,
        title: title.trim(),
        prompt,
        minWords: Math.max(0, Number(minWords) || 0),
        postFirst,
        graded:
          graded && category
            ? { categoryId: category, pointsPossible: Number(points), dueAt }
            : null,
      },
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
            <Field orientation="horizontal">
              <Checkbox
                id="discussion-post-first"
                checked={postFirst}
                onCheckedChange={setPostFirst}
              />
              <FieldLabel htmlFor="discussion-post-first" className="font-normal">
                {t("discussions.form.postFirst")}
              </FieldLabel>
            </Field>
            <Field orientation="horizontal">
              <Checkbox id="discussion-graded" checked={graded} onCheckedChange={setGraded} />
              <FieldLabel htmlFor="discussion-graded" className="font-normal">
                {t("discussions.form.graded")}
              </FieldLabel>
            </Field>
            {graded && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Field data-invalid={(tried && !category) || undefined}>
                  <FieldLabel htmlFor="discussion-category">
                    {t("discussions.form.category")}
                  </FieldLabel>
                  <Select
                    items={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
                    value={category}
                    onValueChange={(v) => typeof v === "string" && setCategoryId(v)}
                  >
                    <SelectTrigger id="discussion-category" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(categories.data ?? []).map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field data-invalid={(tried && pointsBad) || undefined}>
                  <FieldLabel htmlFor="discussion-points">
                    {t("discussions.form.points")}
                  </FieldLabel>
                  <Input
                    id="discussion-points"
                    type="number"
                    inputMode="decimal"
                    min={1}
                    value={points}
                    aria-invalid={(tried && pointsBad) || undefined}
                    onChange={(e) => setPoints(e.target.value)}
                  />
                </Field>
                <Field data-invalid={(tried && !dueAt) || undefined}>
                  <FieldLabel htmlFor="discussion-due">{t("discussions.form.due")}</FieldLabel>
                  <Input
                    id="discussion-due"
                    type="datetime-local"
                    value={dueAt.slice(0, 16)}
                    aria-invalid={(tried && !dueAt) || undefined}
                    onChange={(e) => setDueAt(e.target.value ? `${e.target.value}:00` : "")}
                  />
                </Field>
                {tried && gradedBad && (
                  <FieldError className="sm:col-span-3">
                    {t("discussions.form.gradedBad")}
                  </FieldError>
                )}
              </div>
            )}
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

function DiscussionThread({ id, place }: { id: string; place: Place }) {
  const { t } = useTranslation();
  const thread = useDiscussion(id);
  const [answering, setAnswering] = useState<string | null>(null);
  const back = (
    <ToDiscussion
      place={place}
      className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
    >
      <ChevronLeftIcon className="size-4 rtl:rotate-180" aria-hidden />
      {t("discussions.all")}
    </ToDiscussion>
  );

  if (!thread.data) {
    if (!thread.isError) return <ListSkeleton rows={3} />;
    const kind = errorKind(thread.error);
    return (
      <div className="flex flex-col gap-2">
        {back}
        {kind === "notFound" ? (
          <p role="alert">{t("discussions.notFound")}</p>
        ) : (
          <QueryError kind={kind} onRetry={thread.refetch} />
        )}
      </div>
    );
  }

  const { discussion, replies, people, mustPost } = thread.data;
  const nameOf = (personId: string) => {
    const p = people.find((x) => x.id === personId);
    return p ? personName(p) : "";
  };
  const top = replies.filter((r) => r.parentId === null);
  const under = (parentId: string) => replies.filter((r) => r.parentId === parentId);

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
        <div className="flex flex-wrap gap-2">
          {discussion.assignmentId && <Badge>{t("discussions.graded")}</Badge>}
          {discussion.minWords > 0 && (
            <Badge variant="secondary">
              {t("discussions.minWords", { count: discussion.minWords })}
            </Badge>
          )}
          {discussion.postFirst && (
            <Badge variant="secondary">{t("discussions.postFirstBadge")}</Badge>
          )}
        </div>
      </article>

      <section aria-labelledby="replies-heading" className="flex flex-col gap-3">
        <h3 id="replies-heading" className="font-medium">
          {t("discussions.replies", { count: replies.length })}
        </h3>
        {mustPost ? (
          <p className="rounded-lg bg-muted p-3 text-sm">{t("discussions.mustPost")}</p>
        ) : (
          replies.length === 0 && (
            <p className="text-sm text-muted-foreground">{t("discussions.noReplies")}</p>
          )
        )}
        <ul className="flex flex-col gap-3">
          {top.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 rounded-xl border p-4">
              <ReplyBody
                author={nameOf(r.authorId)}
                at={r.createdAt}
                body={r.body}
                files={r.attachments}
              />
              {under(r.id).length > 0 && (
                <ul
                  aria-label={t("discussions.answersTo", { name: nameOf(r.authorId) })}
                  className="flex flex-col gap-3 border-s-2 ps-4"
                >
                  {under(r.id).map((c) => (
                    <li key={c.id} className="flex flex-col gap-2">
                      <ReplyBody
                        author={nameOf(c.authorId)}
                        at={c.createdAt}
                        body={c.body}
                        files={c.attachments}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {!mustPost &&
                (answering === r.id ? (
                  <ReplyBox
                    id={discussion.id}
                    parentId={r.id}
                    minWords={0}
                    label={t("discussions.replyTo", { name: nameOf(r.authorId) })}
                    onDone={() => setAnswering(null)}
                  />
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    aria-label={t("discussions.replyTo", { name: nameOf(r.authorId) })}
                    onClick={() => setAnswering(r.id)}
                  >
                    {t("discussions.reply")}
                  </Button>
                ))}
            </li>
          ))}
        </ul>
      </section>

      <ReplyBox
        id={discussion.id}
        minWords={discussion.minWords}
        label={t("discussions.yourReply")}
      />
    </div>
  );
}

function ReplyBody({
  author,
  at,
  body,
  files,
}: {
  author: string;
  at: string;
  body: RichText;
  files: Attachment[];
}) {
  return (
    <>
      <p className="text-sm">
        <bdi className="font-medium">{author}</bdi>{" "}
        <span className="text-muted-foreground">· {shortDate(at)}</span>
      </p>
      <RichTextView value={body} />
      <AttachmentList files={files} />
    </>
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

function ReplyBox({
  id,
  parentId,
  minWords,
  label,
  onDone,
}: {
  id: string;
  /** Set for a reply to a reply. */
  parentId?: string;
  minWords: number;
  label: string;
  onDone?: () => void;
}) {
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
    if (reply.isPending) return;
    setTried(true);
    if (short || empty) return;

    reply.mutate(
      { id, ...(parentId && { parentId }), body, attachments: files },
      {
        onSuccess: () => {
          onDone?.();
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
      <h3 id={labelId} className={parentId ? "text-sm font-medium" : "font-medium"}>
        {label}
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
