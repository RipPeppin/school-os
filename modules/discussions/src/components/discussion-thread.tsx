import { errorKind, hasRole, type Attachment, type RichText } from "@school-os/contract";
import { ChevronLeftIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { Button } from "@school-os/ui/components/button";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";
import { RichTextView } from "@school-os/ui/components/rich-text-editor";
import { personName, shortDate } from "@school-os/ui/lib/format";
import { senderIcon } from "@school-os/ui/lib/icons";
import { useDiscussion, useMayEdit, useMe } from "../hooks.ts";
import { AttachmentList } from "./attachment-list.tsx";
import { ToDiscussion, type Place } from "./discussion-link.tsx";
import { ReplyBox } from "./reply-box.tsx";

/** One discussion: its prompt, the replies one level deep, and boxes to answer. */
export function DiscussionThread({ id, place }: { id: string; place: Place }) {
  const { t } = useTranslation();
  const thread = useDiscussion(id);
  const viewer = useMe().data?.person;
  // The office reads a class's discussions without joining them; the server refuses its replies.
  const mayGrade = useMayEdit(place.sectionId);
  const mayReply = (!!viewer && hasRole(viewer, "student")) || mayGrade;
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
  const staff = !!viewer && (hasRole(viewer, "teacher") || hasRole(viewer, "admin"));
  const fromStudent = (personId: string) =>
    staff && !!people.find((x) => x.id === personId)?.roles.includes("student");
  const top = replies.filter((r) => r.parentId === null);
  const under = (parentId: string) => replies.filter((r) => r.parentId === parentId);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {back}
      <article className="flex flex-col gap-3 rounded-xl border bg-card p-5">
        <h2 dir="auto" className="font-heading text-xl font-bold">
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
                student={fromStudent(r.authorId)}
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
                        student={fromStudent(c.authorId)}
                        at={c.createdAt}
                        body={c.body}
                        files={c.attachments}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {mayReply &&
                !mustPost &&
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

      {mayReply && (
        <ReplyBox
          id={discussion.id}
          minWords={discussion.minWords}
          label={t("discussions.yourReply")}
        />
      )}
    </div>
  );
}

function ReplyBody({
  author,
  student,
  at,
  body,
  files,
}: {
  author: string;
  /** Set for staff, who are told when a student wrote. */
  student: boolean;
  at: string;
  body: RichText;
  files: Attachment[];
}) {
  const { t } = useTranslation();
  return (
    <>
      <p className="text-sm">
        <bdi className="font-medium">{author}</bdi>{" "}
        {student && (
          <span className="text-muted-foreground">
            · <senderIcon.student aria-hidden className="inline size-3.5" />{" "}
            {t("discussions.student")}{" "}
          </span>
        )}
        <span className="text-muted-foreground">· {shortDate(at)}</span>
      </p>
      <RichTextView value={body} />
      <AttachmentList files={files} />
    </>
  );
}
