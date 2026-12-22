import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { RichText } from "./rich-text.tsx";
import { swipe, type TouchStart } from "../swipe.ts";
import {
  BookmarkIcon,
  ClockIcon,
  EllipsisIcon,
  PinIcon,
  QuoteIcon,
  ReplyIcon,
  SmilePlusIcon,
} from "lucide-react";
import { hubPlain } from "@school-os/contract/staff-text";
import {
  newRequestId,
  type HubAction,
  type HubMessage,
  type HubSend,
  type HubTopic,
  type PersonId,
} from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Input } from "@school-os/ui/components/input";
import { Textarea } from "@school-os/ui/components/textarea";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuGroup,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@school-os/ui/components/dropdown-menu";
import { toast } from "@school-os/ui/components/toast";
import { cn } from "@school-os/ui/lib/utils";
import {
  useAct,
  useForward,
  useInbox,
  useOrganise,
  useSending,
  useSettledPhrase,
} from "../hooks.ts";
import { Media } from "./media.tsx";
import { EmojiPicker } from "./emoji.tsx";
import { Ballot } from "./poll.tsx";
import {
  Choice,
  DateTime,
  Face,
  Failure,
  Loading,
  Modal,
  People,
  PersonLine,
  useHub,
} from "./parts.tsx";

export function MessageMenu({
  label,
  actions,
}: {
  label: string;
  actions: (false | null | undefined | { label: string; run: () => void })[];
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button data-message-menu size="icon" variant="ghost" aria-label={label} title={label} />
        }
      >
        <EllipsisIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          {actions.map(
            (item) =>
              item && (
                <DropdownMenuItem key={item.label} onClick={item.run}>
                  {item.label}
                </DropdownMenuItem>
              ),
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type DialogAction = "edit" | "delete" | "remind" | "report" | "split";
function MessageForm({
  action,
  m,
  close,
  open,
}: {
  action: DialogAction;
  m: HubMessage;
  close: () => void;
  open: (topicId: string) => void;
}) {
  const { t, d } = useHub();
  const act = useAct();
  const organise = useOrganise();
  const [value, set] = useState(action === "edit" ? m.body : "");
  // Optimistic concurrency is checked against the revision the editor actually saw.
  const [editedAt] = useState(m.editedAt);
  const [at, choose] = useState<string | null>(m.reminder);
  const title = {
    edit: t("editMessage"),
    delete: t("deleteMessage"),
    report: t("report"),
    split: t("split"),
    remind: t("remind"),
  }[action];
  const submit = () => {
    if (action === "split") {
      organise.mutate(
        { topicId: m.topicId, action: { kind: "split", messageId: m.id, title: value } },
        {
          onSuccess: (result) => {
            close();
            open(result.topicId);
          },
        },
      );
      return;
    }
    const command: HubAction =
      action === "remind"
        ? { kind: "remind", at }
        : action === "edit"
          ? { kind: "edit", body: value, editedAt }
          : { kind: action, reason: value };
    act.mutate(
      { messageId: m.id, action: command },
      {
        onSuccess: () => {
          if (action === "report") toast.add({ title: t("reported") });
          close();
        },
      },
    );
  };
  const reason = action === "delete" || action === "report";
  return (
    <Modal title={title} close={close}>
      {action === "delete" && <p>{t("whyDelete")}</p>}
      {action === "report" && <p>{t("whyReport")}</p>}
      {action === "split" && <p>{t("splitHelp")}</p>}
      {action === "remind" ? (
        <DateTime label={t("remindAt")} iso={at} set={choose} />
      ) : (
        <label className="flex flex-col gap-2">
          {reason ? t("reason") : action === "split" ? t("title") : t("message")}
          <Textarea
            dir="auto"
            value={value}
            maxLength={reason ? 500 : action === "split" ? 120 : 8000}
            onChange={(e) => set(e.target.value)}
          />
        </label>
      )}
      <Failure error={act.error ?? organise.error} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={close}>
          {t("cancel")}
        </Button>
        <Button
          variant={action === "delete" ? "danger" : "default"}
          disabled={
            act.isPending ||
            organise.isPending ||
            (action === "remind" ? !at || at <= d.now : value.trim().length < (reason ? 3 : 1))
          }
          onClick={submit}
        >
          {action === "edit" || action === "remind" ? t("save") : title}
        </Button>
      </div>
    </Modal>
  );
}

export function Forward({
  source,
  ids,
  close,
}: {
  source: HubTopic;
  ids: string[];
  close: () => void;
}) {
  const { t, title, channels, channelName, reach } = useHub();
  const [target, choose] = useState("");
  const [clientId] = useState(newRequestId);
  const [search, find] = useState("");
  const list = useInbox({ phrase: useSettledPhrase(search) });
  const forward = useForward();
  const members = new Set(
    source.participants.length
      ? source.participants
      : channels.get(source.channelId ?? "")?.members,
  );
  const options = (list.isSuccess ? list.data.topics : []).filter(
    (topic) =>
      topic.id !== source.id &&
      topic.canReply &&
      (topic.participants.length
        ? topic.participants
        : channels.get(topic.channelId ?? "")?.members
      )?.every((id) => members.has(id)),
  );
  const selected = options.find((option) => option.id === target);
  const people = selected?.participants.length
    ? selected.participants
    : channels.get(selected?.channelId ?? "")?.members;
  return (
    <Modal title={t("forward")} description={t("forwardInfo")} close={close}>
      <Input
        type="search"
        maxLength={150}
        aria-label={t("search")}
        placeholder={t("search")}
        value={search}
        onChange={(e) => find(e.target.value)}
      />
      <Choice
        label={t("chooseTopic")}
        value={target}
        set={choose}
        options={[
          { value: "", label: t("choose") },
          ...options.map((row) => ({
            value: row.id,
            label: (row.channelId ? channelName(row.channelId) + " · " : "") + title(row),
          })),
        ]}
      />
      {list.isPending && <Loading />}
      {!options.length && list.isSuccess && <p>{t("noDestination")}</p>}
      {people && (
        <details>
          <summary className="cursor-pointer">{reach(people.length)}</summary>
          <People ids={people} />
        </details>
      )}
      <Failure error={forward.error} />
      <Failure error={list.error} retry={list.refetch} />
      <Button
        disabled={!selected || forward.isPending}
        onClick={() => {
          if (selected)
            forward.mutate(
              { topicId: selected.id, audience: selected.audience, clientId, messageIds: ids },
              {
                onSuccess: () => {
                  toast.add({ title: t("forwarded") });
                  close();
                },
              },
            );
        }}
      >
        {t("forwardHere")}
      </Button>
    </Modal>
  );
}

function Profile({
  id,
  close,
  chat,
}: {
  id: PersonId;
  close: () => void;
  chat: (id: PersonId) => void;
}) {
  const { t, d, people } = useHub();
  const person = people.get(id);
  return (
    <Modal title={t("profile")} close={close}>
      {person ? (
        <div className="flex items-center gap-3">
          <PersonLine person={person} />
        </div>
      ) : (
        <p>{t("former")}</p>
      )}
      {person && id !== d.viewerId && person.acceptDirect && d.preferences.acceptDirect && (
        <Button
          onClick={() => {
            close();
            chat(id);
          }}
        >
          {t("selectDirect")}
        </Button>
      )}
    </Modal>
  );
}

const interactive = (e: { target: EventTarget | null }) =>
  e.target instanceof Element &&
  e.target.closest("a,button,input,textarea,video,audio,select,[role=dialog],[role=menu]");

/** Memoised: a list redraw re-renders only the messages whose data or selection changed. */
export const Message = memo(function Message({
  message: m,
  topic,
  quote,
  jump,
  open,
  chat,
  passage: highlight,
  selected,
  select,
  editLast,
  endEdit,
  inlineReply,
}: {
  message: HubMessage;
  topic?: HubTopic;
  quote?: ((q: NonNullable<HubSend["quote"]>) => void) | undefined;
  passage?: string | undefined;
  jump: (messageId: string, from?: string, passage?: string) => void;
  open: (topicId: string) => void;
  chat: (id: PersonId) => void;
  selected?: boolean;
  select?: ((message: HubMessage) => void) | undefined;
  editLast?: boolean;
  endEdit?: () => void;
  inlineReply?: (() => void) | undefined;
}) {
  const { d, t, name, dateOf, time } = useHub();
  const act = useAct();
  const [modal, show] = useState<DialogAction | "emoji" | "profile" | null>(null);
  const [manual, setManual] = useState("");
  const body = useRef<HTMLDivElement>(null);
  const selectedText = useRef("");
  const remember = useCallback(() => {
    const s = window.getSelection();
    if (s && s.rangeCount && body.current?.contains(s.getRangeAt(0).commonAncestorContainer))
      selectedText.current = s.toString().trim();
  }, []);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.add({ title: t("copied") });
    } catch {
      setManual(text);
    }
  };
  const change = (action: HubAction) => act.mutate({ messageId: m.id, action });
  const react = (value: string) => {
    change({
      kind: "react",
      emoji: value,
      active: !m.reactions.some((r) => r.emoji === value && r.mine),
    });
    show(null);
  };
  const press = useRef<(TouchStart & { timer: ReturnType<typeof setTimeout> }) | null>(null);
  const cancelPress = useCallback(() => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }, []);
  useEffect(() => cancelPress, [cancelPress]);
  const openMenu = useCallback(
    (article: HTMLElement) => {
      cancelPress();
      remember();
      const button = article.querySelector<HTMLButtonElement>("[data-message-menu]");
      if (button && button.getAttribute("aria-expanded") !== "true") {
        button.focus({ preventScroll: true });
        button.click();
      }
    },
    [cancelPress, remember],
  );
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const article = row.current;
    if (!article) return undefined;
    const context = (e: MouseEvent) => {
      if (interactive(e)) return;
      e.preventDefault();
      openMenu(article);
    };
    article.addEventListener("contextmenu", context);
    return () => article.removeEventListener("contextmenu", context);
  }, [openMenu]);
  const pressStart = (e: PointerEvent<HTMLElement>) => {
    cancelPress();
    if (
      e.pointerType !== "touch" ||
      !e.isPrimary ||
      interactive(e) ||
      (e.target instanceof Element && e.target.closest("pre"))
    )
      return;
    const article = e.currentTarget;
    press.current = {
      timer: setTimeout(() => openMenu(article), 550),
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
    };
  };
  const quoteText = () => {
    remember();
    const selection = selectedText.current;
    const text = hubPlain(m.body);
    const passage = (selection && text.includes(selection) ? selection : text)
      .slice(0, 1000)
      .trim();
    selectedText.current = "";
    if (passage) quote?.({ messageId: m.id, passage, sourceEditedAt: m.editedAt });
  };
  const author = name(m.authorId);
  const canForward =
    d.policy.allowForward &&
    !!topic?.channelId &&
    !m.forwardedBy &&
    !!select &&
    m.canReact &&
    !!m.body &&
    !m.poll &&
    !m.files.length;
  const form = editLast ? "edit" : modal;
  // A reply waiting for the school's receipt: its copy is replaced, so it offers no actions or links yet.
  const pending = m.id.startsWith("pending:");
  const sending = useSending(m);
  const messageLink = useMemo(() => {
    const link = new URL("/staff-hub", window.location.origin);
    link.searchParams.set("message", m.id);
    return link.href;
  }, [m.id]);
  return (
    <article
      aria-label={author}
      ref={row}
      onPointerDown={pressStart}
      onPointerUp={(e) => {
        const direction = swipe(press.current, e);
        cancelPress();
        if (direction !== 1 || m.deleted) return;
        if (inlineReply) inlineReply();
        else if (quote && m.body && !m.forwardedBy) quoteText();
      }}
      onPointerCancel={cancelPress}
      onPointerLeave={cancelPress}
      onPointerMove={(e) => {
        const p = press.current;
        if (!p) return;
        if (Math.abs(e.clientY - p.y) > 32) cancelPress();
        else if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) clearTimeout(p.timer);
      }}
      className={cn(
        "flex min-w-0 items-start gap-2.5",
        selected && "rounded-lg bg-accent",
        d.preferences.density === "compact"
          ? "py-1"
          : d.preferences.density === "comfortable"
            ? "py-4"
            : "py-2.5",
      )}
    >
      {d.preferences.density !== "compact" && (
        <div className="mt-1 hidden sm:block">
          <Face id={m.authorId} />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div
          className={cn(
            "flex min-w-0 items-center gap-x-1.5 text-sm",
            // One line while pending: "Sending…" leaving a wrapped line would shrink the row.
            !pending && "flex-wrap",
          )}
        >
          <Button
            variant="ghost"
            onKeyDown={(e) => {
              if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
                e.preventDefault();
                if (row.current) openMenu(row.current);
              }
            }}
            className="h-7 max-w-full min-w-0 shrink px-0 text-start"
            onClick={() => show("profile")}
          >
            <bdi className="truncate font-semibold">{author}</bdi>
          </Button>
          <time
            dateTime={m.sentAt}
            className="relative shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums"
            title={dateOf(m.sentAt) + " " + time(m.sentAt)}
          >
            {m.authorId === d.viewerId && !sending && <span className="sr-only">{t("sent")} </span>}
            {time(m.sentAt)}
          </time>
          {/* There from the start for screen readers; a fast send ends before the eye sees it. */}
          {sending && (
            <span className="animate-in text-xs whitespace-nowrap text-muted-foreground delay-300 fill-mode-backwards fade-in">
              {t("sending")}
            </span>
          )}
          {m.editedAt && !m.deleted && (
            <span className="text-xs text-muted-foreground">{t("edited")}</span>
          )}
          {m.pinned && <PinIcon className="size-3.5" aria-label={t("pinned")} />}
          {m.saved && (
            <BookmarkIcon className="size-3.5 fill-current text-primary" aria-label={t("saved")} />
          )}
          {m.reminder && (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <ClockIcon className="size-3.5" aria-label={t("remind")} />
              {dateOf(m.reminder)} {time(m.reminder)}
            </span>
          )}
          {!pending && (
            <div className="ms-auto flex items-center [&_button]:max-sm:min-h-9 [&_button]:max-sm:min-w-9">
              {!m.deleted && (
                <>
                  {quote && m.body && !m.forwardedBy && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onPointerDown={remember}
                      onClick={quoteText}
                      title={t("quote")}
                      aria-label={t("quote")}
                    >
                      <QuoteIcon aria-hidden />
                    </Button>
                  )}
                  {m.canReact && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => show("emoji")}
                      title={t("react")}
                      aria-label={t("react")}
                    >
                      <SmilePlusIcon aria-hidden />
                    </Button>
                  )}
                </>
              )}
              <MessageMenu
                label={t("actionsFor", { person: author })}
                actions={[
                  { label: t("copyLink"), run: () => void copy(messageLink) },
                  !m.deleted && !!m.body && { label: t("copy"), run: () => void copy(m.body) },
                  !!quote &&
                    !!m.body &&
                    !m.forwardedBy && { label: t("quoteSelection"), run: quoteText },
                  !m.deleted && {
                    label: m.saved ? t("unsave") : t("saveMessage"),
                    run: () => change({ kind: "save", saved: !m.saved }),
                  },
                  !m.deleted && {
                    label: m.reminder ? t("removeReminder") : t("remind"),
                    run: () => (m.reminder ? change({ kind: "remind", at: null }) : show("remind")),
                  },
                  m.canReact &&
                    topic?.canManage && {
                      label: m.pinned ? t("unpin") : t("pin"),
                      run: () => change({ kind: "pin", pinned: !m.pinned }),
                    },
                  canForward && {
                    label: t(selected ? "removeForward" : "selectForward"),
                    run: () => select?.(m),
                  },
                  m.canReact &&
                    topic?.canModerate && { label: t("split"), run: () => show("split") },
                  m.canEdit && { label: t("edit"), run: () => show("edit") },
                  !m.deleted &&
                    m.authorId !== d.viewerId && { label: t("report"), run: () => show("report") },
                  m.canDelete && { label: t("deleteMessage"), run: () => show("delete") },
                ]}
              />
            </div>
          )}
        </div>
        {m.deleted ? (
          <p className="text-sm text-muted-foreground italic">{t("deleted")}</p>
        ) : (
          <>
            {m.forwardedBy && m.originalId && (
              <Button
                size="xs"
                variant="link"
                className="w-fit px-0 text-xs"
                onClick={() => {
                  if (m.originalId) jump(m.originalId, m.id);
                }}
              >
                {t("sentBy", { person: name(m.forwardedBy) })}
              </Button>
            )}
            {m.quote && (
              <Button
                className="h-auto w-fit max-w-full flex-col items-start gap-0.5 px-3 py-2 text-start whitespace-normal"
                variant="secondary"
                aria-label={t("openQuote")}
                disabled={pending}
                onClick={() => {
                  if (m.quote) jump(m.quote.messageId, m.id, m.quote.passage);
                }}
              >
                <bdi className="text-xs font-semibold">{name(m.quote.authorId)}</bdi>
                <bdi className="line-clamp-3 max-w-full wrap-anywhere">{m.quote.passage}</bdi>
              </Button>
            )}
            {m.body && (
              <div
                ref={body}
                className={cn(
                  (inlineReply || (quote && !m.forwardedBy)) &&
                    !m.body.includes("```") &&
                    "[touch-action:pan-y_pinch-zoom]",
                )}
              >
                <RichText body={m.body} passage={highlight} />
              </div>
            )}
            {m.files.length > 0 && <Media files={m.files} />}
            {m.poll && <Ballot message={m} moderate={topic?.canModerate ?? false} />}
            {(!!m.reactions.length || inlineReply) && (
              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                {m.reactions.map((r) => (
                  <Button
                    key={r.emoji}
                    disabled={!m.canReact}
                    size="sm"
                    variant={r.mine ? "secondary" : "outline"}
                    aria-pressed={r.mine}
                    aria-label={t("reactionCount", { emoji: r.emoji, count: r.count })}
                    onClick={() => react(r.emoji)}
                  >
                    {r.emoji} {r.count}
                  </Button>
                ))}
                {inlineReply && (
                  <Button variant="ghost" size="sm" onClick={inlineReply}>
                    <ReplyIcon aria-hidden data-icon="inline-start" className="rtl:-scale-x-100" />
                    {t("reply")}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
        <Failure error={act.error} />
      </div>
      {form === "emoji" ? (
        <EmojiPicker reacting pick={react} close={() => show(null)} />
      ) : form === "profile" ? (
        <Profile id={m.authorId} close={() => show(null)} chat={chat} />
      ) : (
        form && (
          <MessageForm
            m={m}
            action={form}
            close={() => {
              show(null);
              endEdit?.();
            }}
            open={open}
          />
        )
      )}
      {manual && (
        <Modal title={t("copyManually")} close={() => setManual("")}>
          <Textarea
            aria-label={t("copy")}
            value={manual}
            readOnly
            onFocus={(e) => e.target.select()}
          />
        </Modal>
      )}
    </article>
  );
});
