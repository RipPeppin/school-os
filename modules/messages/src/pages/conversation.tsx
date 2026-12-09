import { useNavigate } from "@tanstack/react-router";
import { ArchiveIcon, ArchiveRestoreIcon, MailIcon, StarIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ThreadWithPeople } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";
import { cn } from "@school-os/ui/lib/utils";
import { useMe, useSend, useUpdateThread } from "../hooks.ts";
import { BackLink, useDates, usePersonName } from "./parts.tsx";

export function Conversation({ thread }: { thread: ThreadWithPeople }) {
  const { t } = useTranslation();
  const me = useMe();
  const meId = me.person.id;
  const name = usePersonName();
  const dates = useDates();
  const navigate = useNavigate();
  const [body, setBody] = useState("");
  const update = useUpdateThread();
  const { mutate } = update;
  const send = useSend();
  const back = () => void navigate({ to: "/inbox" });
  const others = thread.participants.filter((p) => p.id !== meId);
  const nameOf = (id: string) => {
    const p = thread.participants.find((x) => x.id === id);
    return p ? name(p) : "";
  };

  // Opening a conversation reads it, as in any inbox.
  useEffect(() => {
    if (thread.unread) mutate({ threadId: thread.id, unread: false });
  }, [thread.unread, thread.id, mutate]);

  return (
    <article
      aria-labelledby="thread-title"
      className="flex flex-col gap-4 rounded-xl border bg-card p-4"
    >
      <header className="flex flex-col gap-2">
        <BackLink />
        <div className="flex flex-wrap items-start gap-2">
          <div className="me-auto flex min-w-0 flex-col gap-0.5">
            <h2 id="thread-title" dir="auto" className="font-heading text-lg font-semibold">
              {thread.subject}
            </h2>
            <p className="text-sm text-muted-foreground">
              {thread.sectionName && `${thread.sectionName} · `}
              {others.length
                ? t("messages.withYou", { names: others.map(name).join(", ") })
                : t("messages.onlyYou")}
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("messages.star")}
              aria-pressed={thread.starred}
              onClick={() => update.mutate({ threadId: thread.id, starred: !thread.starred })}
            >
              <StarIcon aria-hidden="true" className={cn(thread.starred && "fill-current")} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                update.mutate({ threadId: thread.id, unread: true }, { onSuccess: back })
              }
            >
              <MailIcon data-icon="inline-start" aria-hidden="true" />
              {t("messages.markUnread")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                update.mutate(
                  { threadId: thread.id, archived: !thread.archived },
                  { onSuccess: back },
                )
              }
            >
              {thread.archived ? (
                <ArchiveRestoreIcon data-icon="inline-start" aria-hidden="true" />
              ) : (
                <ArchiveIcon data-icon="inline-start" aria-hidden="true" />
              )}
              {thread.archived ? t("messages.unarchive") : t("messages.archive")}
            </Button>
          </div>
        </div>
      </header>

      <ol className="flex flex-col gap-3">
        {thread.messages.map((m) => {
          const mine = m.authorId === meId;
          return (
            <li
              key={m.id}
              className={cn("flex flex-col gap-1", mine ? "items-end" : "items-start")}
            >
              <span className="text-xs text-muted-foreground">
                {mine ? t("messages.you") : nameOf(m.authorId)} ·{" "}
                <time dateTime={m.sentAt}>{dates.long(m.sentAt)}</time>
              </span>
              <p
                dir="auto"
                className={cn(
                  "max-w-[85%] rounded-2xl px-4 py-2 whitespace-pre-wrap",
                  mine ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
                )}
              >
                {m.body}
              </p>
            </li>
          );
        })}
      </ol>

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!body.trim()) return;
          send.mutate(
            { threadId: thread.id, body },
            {
              onSuccess: () => setBody(""),
              onError: () => toast.add({ title: t("messages.notSent"), type: "error" }),
            },
          );
        }}
      >
        <label htmlFor="reply" className="sr-only">
          {t("messages.reply")}
        </label>
        <Textarea
          id="reply"
          dir="auto"
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t("messages.replyPlaceholder")}
        />
        <Button type="submit" className="self-end" disabled={send.isPending || !body.trim()}>
          {send.isPending ? t("messages.sending") : t("messages.send")}
        </Button>
      </form>
    </article>
  );
}
