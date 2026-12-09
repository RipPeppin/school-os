import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  InboxIcon,
  MailIcon,
  PencilIcon,
  SearchIcon,
  StarIcon,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { Class, Conversation, Folder, Person } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@school-os/ui/components/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@school-os/ui/components/input-group";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { Textarea } from "@school-os/ui/components/textarea";
import { tint } from "@school-os/ui/lib/tint";
import { cn } from "@school-os/ui/lib/utils";
import {
  useConversation,
  useConversations,
  useMe,
  useMyClasses,
  useReply,
  useUpdateConversation,
} from "../hooks.ts";
import { Compose } from "./compose.tsx";
import { BackLink, fullName, PersonAvatar } from "./parts.tsx";

const FOLDERS: { value: Folder; label: string }[] = [
  { value: "inbox", label: "Inbox" },
  { value: "unread", label: "Unread" },
  { value: "starred", label: "Starred" },
  { value: "sent", label: "Sent" },
  { value: "archived", label: "Archived" },
];

/** Conversation list on the start side, the open thread or a new message on the end side. Phones show one at a time. */
export function InboxPage({
  conversationId,
  compose = false,
}: {
  conversationId?: string | undefined;
  compose?: boolean | undefined;
}) {
  const [folder, setFolder] = useState<Folder>("inbox");
  const [classId, setClassId] = useState("");
  const [q, setQ] = useState("");
  const classes = useMyClasses();
  const me = useMe();
  const list = useConversations({ folder, ...(classId && { classId }), ...(q && { q }) });
  const classById = new Map((classes.data ?? []).map((c) => [c.id, c]));
  const detailOpen = compose || !!conversationId;

  return (
    <div className="flex flex-col gap-4">
      <div className={cn("flex flex-wrap items-center gap-3", detailOpen && "max-md:hidden")}>
        <h1 className="me-auto text-2xl font-semibold">Inbox</h1>
        <Button render={<Link to="/inbox" search={{ compose: true }} />}>
          <PencilIcon aria-hidden="true" />
          Compose
        </Button>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-lg border bg-card md:h-[calc(100svh-9rem)] md:grid-cols-[minmax(18rem,22rem)_1fr]">
        <section
          aria-label="Conversations"
          className={cn("flex min-h-0 flex-col md:border-e", detailOpen && "max-md:hidden")}
        >
          <div className="flex flex-col gap-2 border-b p-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                Class
                <select
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"
                >
                  <option value="">All classes</option>
                  {classes.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                Show
                <select
                  value={folder}
                  onChange={(e) =>
                    setFolder(FOLDERS.find((f) => f.value === e.target.value)?.value ?? "inbox")
                  }
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"
                >
                  {FOLDERS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <InputGroup>
              <InputGroupAddon>
                <SearchIcon aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                aria-label="Search messages"
                placeholder="Search messages"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </InputGroup>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {list.isPending ? (
              <div
                aria-busy="true"
                aria-label="Loading conversations"
                className="flex flex-col gap-2 p-3"
              >
                {[1, 2, 3, 4].map((n) => (
                  <Skeleton key={n} className="h-16" />
                ))}
              </div>
            ) : list.isError ? (
              <p role="alert" className="p-4">
                Couldn't load your messages. Try again in a moment.
              </p>
            ) : list.data.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <InboxIcon aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>No conversations</EmptyTitle>
                  <EmptyDescription>
                    {q ? "Nothing matches your search." : "Nothing in this folder yet."}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ul className="divide-y">
                {list.data.map((c) => (
                  <ConversationRow
                    key={c.id}
                    conversation={c}
                    meId={me.data?.id}
                    cls={classById.get(c.classId)}
                    selected={c.id === conversationId}
                  />
                ))}
              </ul>
            )}
          </div>
        </section>

        <div className={cn("min-h-0 min-w-0", !detailOpen && "max-md:hidden")}>
          {compose ? (
            <Compose classes={classes.data ?? []} />
          ) : conversationId ? (
            <Thread
              key={conversationId}
              conversationId={conversationId}
              meId={me.data?.id}
              classById={classById}
            />
          ) : (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MailIcon aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No conversation open</EmptyTitle>
                <EmptyDescription>
                  Choose one from the list, or write a new message.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>
      </div>
    </div>
  );
}

function ConversationRow({
  conversation: c,
  meId,
  cls,
  selected,
}: {
  conversation: Conversation;
  meId: string | undefined;
  cls: Class | undefined;
  selected: boolean;
}) {
  const others = c.participants.filter((p) => p.id !== meId);
  const author = c.participants.find((p) => p.id === c.lastMessage.authorId);
  return (
    <li>
      <Link
        to="/inbox"
        search={{ c: c.id }}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "relative flex gap-3 border-s-4 border-transparent p-3 ps-3 outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset",
          selected && "border-primary bg-accent",
        )}
      >
        <PersonAvatar person={others[0]} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-baseline gap-2">
            <span className={cn("min-w-0 flex-1 truncate", c.unread && "font-semibold")}>
              {names(others)}
            </span>
            <time
              dateTime={c.lastMessage.sentAt}
              className="shrink-0 text-xs text-muted-foreground"
            >
              {shortTime(c.lastMessage.sentAt)}
            </time>
          </div>
          <span className={cn("truncate text-sm", c.unread && "font-semibold")}>
            {c.unread && <span className="sr-only">Unread: </span>}
            {c.subject}
          </span>
          <span className="truncate text-sm text-muted-foreground" dir="auto">
            {author && author.id === meId ? "You: " : ""}
            {c.lastMessage.body}
          </span>
          <div className="flex items-center gap-2 text-xs">
            {cls && <span className={cn("font-medium", tint[cls.color].text)}>{cls.name}</span>}
            {c.starred && (
              <StarIcon
                aria-label="Starred"
                className="size-3.5 fill-current text-muted-foreground"
              />
            )}
            {c.messageCount > 1 && (
              <span dir="auto" className="text-muted-foreground">
                {c.messageCount} messages
              </span>
            )}
          </div>
        </div>
        {c.unread && (
          <span aria-hidden="true" className="mt-1.5 size-2.5 shrink-0 rounded-full bg-primary" />
        )}
      </Link>
    </li>
  );
}

function Thread({
  conversationId,
  meId,
  classById,
}: {
  conversationId: string;
  meId: string | undefined;
  classById: Map<string, Class>;
}) {
  const thread = useConversation(conversationId);
  const update = useUpdateConversation();
  const { mutate } = update;
  const reply = useReply();
  const navigate = useNavigate();
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const unread = thread.data?.conversation.unread;

  // Opening a conversation reads it, as in any inbox.
  useEffect(() => {
    if (unread) mutate({ conversationId, unread: false });
  }, [unread, conversationId, mutate]);

  if (thread.isPending)
    return (
      <div aria-busy="true" aria-label="Loading conversation" className="flex flex-col gap-3 p-4">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    );
  if (thread.isError)
    return (
      <div className="flex flex-col gap-3 p-4">
        <BackLink />
        <p role="alert">This conversation doesn't exist, or you're not in it.</p>
      </div>
    );

  const { conversation: c, messages } = thread.data;
  const byId = new Map(c.participants.map((p) => [p.id, p]));
  const cls = classById.get(c.classId);
  const back = () => void navigate({ to: "/inbox" });

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return setError("Write a reply before sending.");
    setError("");
    reply.mutate({ conversationId, body }, { onSuccess: () => setBody("") });
  };

  return (
    <article aria-labelledby="thread-subject" className="flex h-full flex-col">
      <header className="flex flex-col gap-2 border-b p-4">
        <BackLink />
        <div className="flex flex-wrap items-start gap-2">
          <div className="me-auto min-w-0">
            <h2 id="thread-subject" className="text-xl font-semibold" dir="auto">
              {c.subject}
            </h2>
            <p className="text-sm text-muted-foreground">
              {cls && (
                <span className={cn("font-medium", tint[cls.color].text)}>{cls.name} · </span>
              )}
              {names(c.participants.filter((p) => p.id !== meId))} and you
            </p>
          </div>
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Starred"
              aria-pressed={c.starred}
              onClick={() => update.mutate({ conversationId, starred: !c.starred })}
            >
              <StarIcon aria-hidden="true" className={cn(c.starred && "fill-current")} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => update.mutate({ conversationId, unread: true }, { onSuccess: back })}
            >
              <MailIcon aria-hidden="true" />
              Mark unread
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                update.mutate({ conversationId, archived: !c.archived }, { onSuccess: back })
              }
            >
              {c.archived ? (
                <ArchiveRestoreIcon aria-hidden="true" />
              ) : (
                <ArchiveIcon aria-hidden="true" />
              )}
              {c.archived ? "Move to inbox" : "Archive"}
            </Button>
          </div>
        </div>
      </header>

      <ol className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {messages.map((m) => {
          const author = byId.get(m.authorId);
          const mine = m.authorId === meId;
          return (
            <li key={m.id} className="flex gap-3">
              <PersonAvatar person={author} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">
                    {mine ? "You" : author ? fullName(author) : "Someone"}
                  </span>
                  {author && !mine && (
                    <span className="text-xs text-muted-foreground">{kindLabel(author)}</span>
                  )}
                  <time dir="auto" dateTime={m.sentAt} className="text-xs text-muted-foreground">
                    {longTime(m.sentAt)}
                  </time>
                </div>
                <p dir="auto" className="whitespace-pre-wrap">
                  {m.body}
                </p>
              </div>
            </li>
          );
        })}
      </ol>

      <form onSubmit={send} className="flex flex-col gap-2 border-t p-4" noValidate>
        <label htmlFor="reply" className="text-sm font-medium">
          Reply
        </label>
        <Textarea
          id="reply"
          dir="auto"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? "reply-error" : undefined}
          rows={3}
        />
        {error && (
          <p id="reply-error" className="text-sm text-destructive-foreground">
            {error}
          </p>
        )}
        <div className="flex items-center justify-end gap-3">
          {reply.isError && (
            <p role="alert" className="me-auto text-sm text-destructive-foreground">
              Couldn't send. Your reply is still here; try again.
            </p>
          )}
          <Button type="submit" disabled={reply.isPending}>
            {reply.isPending ? "Sending…" : "Send"}
          </Button>
        </div>
      </form>
    </article>
  );
}

function names(people: Person[]) {
  const [first, ...rest] = people;
  if (!first) return "Only you";
  return rest.length ? `${fullName(first)} +${rest.length}` : fullName(first);
}

function kindLabel(p: Person) {
  return { student: "Student", guardian: "Parent or guardian", staff: "Staff" }[p.kind];
}

function shortTime(iso: string) {
  const d = new Date(iso);
  const days = (Date.now() - d.getTime()) / 86_400_000;
  if (new Date().toDateString() === d.toDateString())
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (days < 6) return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function longTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
