import {
  lazy,
  Suspense,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  BellIcon,
  ChevronDownIcon,
  HashIcon,
  ListFilterIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import type { HubAddress, HubFilter, PersonId } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@school-os/ui/components/input-group";
import { senderIcon } from "@school-os/ui/lib/icons";
import { cn } from "@school-os/ui/lib/utils";
import { draftKey, forgetDraft } from "../draft.ts";
import { StaffStatus, useDraftList, usePending, usePreferences } from "../hooks.ts";
import { Conversation } from "./conversation.tsx";
import { Activity, FilterPicker, SearchFilters, Topics } from "./inbox.tsx";
import { MessageMenu } from "./message.tsx";
import { NewMessage } from "./quick-message.tsx";
import { Choice, Failure, Loading, Modal, StaffOnly, matches, useHub, useText } from "./parts.tsx";
import type { Panel } from "./settings.tsx";

const Settings = lazy(() => import("./settings.tsx"));
type Route = {
  person?: string | undefined;
  topic?: string | undefined;
  message?: string | undefined;
  channel?: string | undefined;
  view?: "activity" | "mentions" | "alerts" | undefined;
};
type Popup =
  | Panel
  | { kind: "compose"; channelId?: string | undefined; people?: PersonId[] }
  | { kind: "filter" }
  | { kind: "drafts" }
  | { kind: "layout" };

export function StaffHubPage(props: Route) {
  return (
    <StaffOnly>
      <Hub {...props} />
    </StaffOnly>
  );
}

// Keep the two panes mounted through focus and width changes. Resizing should not rerender
// every message, clear an unsent draft, or lose the position in a long conversation list.
function Panes({
  list,
  children,
  compact,
  expanded,
  focused,
}: {
  list: ReactNode;
  children: ReactNode;
  compact: boolean;
  expanded: boolean;
  focused: boolean;
}) {
  const t = useText();
  const id = useId();
  const key = "school-os:hub-list-width";
  const [width, resize] = useState(() => {
    try {
      const value = Number(localStorage.getItem(key));
      if (Number.isInteger(value) && value >= 17 && value <= 32) return value;
    } catch {
      /* Site storage can be blocked. */
    }
    return 21;
  });
  const change = (value: number) => resize(Math.min(32, Math.max(17, Math.round(value))));
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(key, String(width));
      } catch {
        /* Size lasts for this visit. */
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [width]);
  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col lg:grid lg:grid-rows-[minmax(0,1fr)]"
      style={{
        gridTemplateColumns: focused
          ? "minmax(0,1fr)"
          : `minmax(17rem,min(${width}rem,100% - 25rem)) minmax(0,1fr)`,
      }}
    >
      <div
        id={id}
        className={cn(
          "relative flex min-h-0 min-w-0 flex-col bg-background lg:border-e",
          compact ? "shrink-0" : "flex-1",
          expanded && "hidden lg:flex",
          focused && "lg:hidden",
        )}
      >
        {list}
        <div className="absolute top-1/2 -end-1.5 z-10 hidden h-20 w-3 -translate-y-1/2 rounded-full focus-within:ring-2 focus-within:ring-ring lg:block">
          <input
            type="range"
            min={17}
            max={32}
            value={width}
            aria-label={t("listWidth")}
            title={t("resizeHelp")}
            aria-controls={id}
            className="peer absolute inset-0 h-full w-full cursor-col-resize touch-none opacity-0"
            onChange={(e) => change(e.currentTarget.valueAsNumber)}
            onDoubleClick={() => resize(21)}
            onPointerDown={(e) => {
              if (e.isPrimary && e.button === 0) {
                e.preventDefault();
                e.currentTarget.focus({ preventScroll: true });
                e.currentTarget.setPointerCapture(e.pointerId);
              }
            }}
            onPointerMove={(e) => {
              const bar = e.currentTarget;
              const panel = document.getElementById(id);
              if (!bar.hasPointerCapture(e.pointerId) || !panel) return;
              const bounds = panel.getBoundingClientRect();
              const pixels = bar.matches(":dir(rtl)")
                ? bounds.right - e.clientX
                : e.clientX - bounds.left;
              change(pixels / parseFloat(getComputedStyle(document.documentElement).fontSize));
            }}
          />
          <span className="pointer-events-none mx-auto block h-full w-1 rounded-full bg-border peer-hover:bg-primary peer-focus-visible:bg-primary" />
        </div>
      </div>
      {children}
    </div>
  );
}

function Hub({ topic, message, channel, view, person }: Route) {
  const { t, d, channelName, channels } = useHub();
  const navigate = useNavigate();
  const preferences = usePreferences();
  const [popup, set] = useState<Popup | null>(null);
  const [search, find] = useState("");
  const [phrase, commit] = useState("");
  const [filter, filterBy] = useState<HubFilter>({});
  const [channelSearch, lookup] = useState("");
  const pending = usePending();
  const [showPending, revealPending] = useState(false);
  const waiting = pending.length > 0;
  useEffect(() => {
    // The queue also contains calls in flight. Leave the toolbar still on fast sends.
    const timer = setTimeout(() => revealPending(waiting), waiting ? 300 : 0);
    return () => clearTimeout(timer);
  }, [waiting]);
  const live = useContext(StaffStatus);
  const alerts = live?.alerts ? t("alertsTotal", { n: live.alerts }) : t("alerts");
  const [listChannels, toggle] = useState(false);
  const previous = useRef<Route[]>([]);
  const [selection, highlight] = useState<{ id: string; passage: string } | null>(null);
  const c = channel ? channels.get(channel) : undefined;
  const showActivity = view === "activity" || (d.preferences.activity && view === undefined);
  const expanded = !!(topic || message);
  const [focus, focusOnly] = useState(false);
  const focused = focus && expanded;
  const groupFirst = d.preferences.layout === "channels";
  const isHub = d.preferences.layout === "inbox";
  const current = view === "alerts" || view === "mentions" ? view : (filter.filter ?? "all");
  const hasSearch = !!(phrase || filter.authorId || filter.file || filter.from || filter.until);
  const showResults =
    hasSearch ||
    ["alerts", "mentions", "groups", "saved", "reminders", "replies"].includes(current);
  const feed = showResults || showActivity;
  const base = { channel, view };
  const go = (route: Route) => void navigate({ to: "/staff-hub", search: route });
  const recipient =
    person && d.preferences.acceptDirect
      ? d.people.find((p) => p.id === person && p.id !== d.viewerId && p.acceptDirect)
      : undefined;
  const close = () => {
    set(null);
    if (person) go(base);
  };
  const jump = (id: string, from?: string, passage?: string) => {
    highlight(passage ? { id, passage } : null);
    if (message === id) return;
    if (expanded)
      previous.current.push({ ...base, message: from ?? message, topic: from ? undefined : topic });
    else previous.current = [];
    go({ ...base, message: id });
  };
  const chat = (id: PersonId) => set({ kind: "compose", people: [id] });
  const back = () => go((message && previous.current.pop()) || base);
  const clear = () => {
    filterBy({});
    find("");
    commit("");
    go({ channel });
  };
  const destination = (id: string | undefined, topicId?: string) => {
    lookup("");
    toggle(false);
    filterBy({});
    find("");
    commit("");
    go({ channel: id, topic: topicId });
  };
  const open = (id: string, nextChannel?: string | null) => {
    previous.current = [];
    if (nextChannel !== undefined && nextChannel !== channel) {
      destination(nextChannel ?? undefined, id);
    } else {
      go({ ...base, topic: id });
    }
  };
  const resume = (address: HubAddress): void => {
    switch (address.kind) {
      case "topic":
        close();
        open(address.topicId);
        break;
      case "channel":
        set({ kind: "compose", channelId: address.channelId });
        break;
      case "direct":
        set({ kind: "compose", people: address.recipients });
        break;
      default:
        address satisfies never;
    }
  };
  const compose = () => set({ kind: "compose", channelId: c?.canStart ? c.id : undefined });
  // Stable handlers, so memoised rows and messages skip redraws when the page state changes.
  const handlers = useRef({ open, jump, chat });
  useLayoutEffect(() => {
    handlers.current = { open, jump, chat };
  });
  const props = useMemo(
    () => ({
      open: (id: string, nextChannel?: string | null) => handlers.current.open(id, nextChannel),
      jump: (id: string, from?: string, passage?: string) =>
        handlers.current.jump(id, from, passage),
      chat: (id: PersonId) => handlers.current.chat(id),
    }),
    [],
  );
  const query: HubFilter = {
    ...filter,
    channelId: c?.id,
    filter: current,
    phrase: phrase.trim() || undefined,
  };
  const available = d.channels.filter(
    (row) => row.joined && matches(channelName(row.id) + " " + row.purpose, channelSearch),
  );
  const toggleView = (activity: boolean) => {
    if (activity !== d.preferences.activity) preferences.mutate({ ...d.preferences, activity });
    filterBy({});
    find("");
    commit("");
    go({ channel, view: activity ? "activity" : undefined });
  };
  useEffect(() => {
    const timer = setTimeout(() => commit(search), 100);
    return () => clearTimeout(timer);
  }, [search]);
  const mode = (activity: boolean) => (
    <Button
      size="sm"
      className="min-h-8 min-w-0 flex-1"
      variant={feed === activity ? "secondary" : "ghost"}
      aria-pressed={feed === activity}
      onClick={() => toggleView(activity)}
    >
      {activity ? t("activity") : t("conversations")}
    </Button>
  );
  const controls = (
    <div className="flex min-w-0 flex-col gap-2 px-3 pt-3 pb-2">
      <div className="flex min-w-0 items-center justify-between gap-1">
        {mode(false)}
        {mode(true)}
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <InputGroup className="min-w-0 flex-1">
          <InputGroupInput
            type="search"
            dir="auto"
            aria-label={t("search")}
            placeholder={c ? t("searchInside") : t("search")}
            maxLength={150}
            value={search}
            onChange={(e) => {
              find(e.target.value);
              if (expanded) go(base);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                commit(search);
                go(base);
              }
            }}
          />
          <InputGroupAddon>
            <SearchIcon aria-hidden />
          </InputGroupAddon>
        </InputGroup>
        <Button
          size="icon"
          variant={hasSearch ? "secondary" : "outline"}
          title={t("filters")}
          aria-label={t("filters")}
          onClick={() => set({ kind: "filter" })}
        >
          <ListFilterIcon aria-hidden />
        </Button>
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <FilterPicker
          value={current}
          set={(value) => {
            filterBy((f) => ({ ...f, filter: value }));
            go({ channel });
          }}
        />
        <Button
          variant="ghost"
          className="min-w-0 flex-1 justify-start"
          aria-expanded={listChannels || (groupFirst && !c)}
          onClick={() => {
            if (groupFirst && c) destination(undefined);
            else toggle(!listChannels);
          }}
        >
          <HashIcon aria-hidden />
          <bdi className="min-w-0 truncate">{c ? channelName(c.id) : t("channels")}</bdi>
          <ChevronDownIcon aria-hidden className="ms-auto" />
        </Button>
        {c && (
          <Button
            size="icon"
            variant="ghost"
            title={t("allChannels")}
            aria-label={t("allChannels")}
            onClick={() => destination(undefined)}
          >
            <XIcon aria-hidden />
          </Button>
        )}
      </div>
      {!!live?.reminders && current !== "reminders" && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            find("");
            commit("");
            filterBy({ filter: "reminders" });
            go({});
          }}
        >
          {t("dueReminders", { n: live.reminders })}
        </Button>
      )}
      {current === "unread" && feed && (
        <p className="px-1 text-xs text-muted-foreground">
          {t("quietBriefing", { n: live?.unread ?? 0 })}
        </p>
      )}
      {hasSearch && (
        <Button size="sm" variant="secondary" className="self-start" onClick={clear}>
          <XIcon aria-hidden />
          {t("clear")}
        </Button>
      )}
      {c && (
        <div className="flex items-center gap-1">
          <Button
            variant="link"
            className="min-w-0 flex-1 justify-start px-0"
            onClick={() => set({ kind: "channel", id: c.id })}
          >
            <span className="truncate">{t("channelMembers", { n: c.members.length })}</span>
          </Button>
          {c.canStart && (
            <Button variant="outline" size="sm" onClick={compose}>
              <PlusIcon aria-hidden />
              {t("newTopic")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
  const channelList = (
    <div className="flex flex-col gap-1 px-3 py-2">
      <InputGroup>
        <InputGroupInput
          type="search"
          aria-label={t("findChannel")}
          placeholder={t("findChannel")}
          value={channelSearch}
          onChange={(e) => lookup(e.target.value)}
        />
        <InputGroupAddon>
          <SearchIcon aria-hidden />
        </InputGroupAddon>
      </InputGroup>
      {available.map((row) => (
        <Button
          key={row.id}
          variant={row.id === channel ? "secondary" : "ghost"}
          className="h-auto min-h-10 justify-start gap-2 px-2 text-start"
          onClick={() => destination(row.id)}
        >
          <HashIcon aria-hidden />
          <bdi className="truncate">{channelName(row.id)}</bdi>
          <span className="ms-auto text-xs text-muted-foreground">{row.members.length}</span>
        </Button>
      ))}
      {!available.length && <p className="py-2 text-sm text-muted-foreground">{t("noMatches")}</p>}
      <Button variant="outline" onClick={() => set({ kind: "browse" })}>
        {t("browseChannels")}
      </Button>
    </div>
  );
  if (!d.policy.enabled)
    return (
      <div className="flex flex-col items-start gap-3 p-6">
        <h1 className="text-xl font-semibold">{t("hub")}</h1>
        <p>{t("unavailable")}</p>
        {d.canConfigure && (
          <>
            <Button onClick={() => set({ kind: "policy" })}>{t("policy")}</Button>
            {popup?.kind === "policy" && (
              <Suspense fallback={<Loading />}>
                <Settings panel={popup} close={close} choose={set} destination={destination} />
              </Suspense>
            )}
          </>
        )}
      </div>
    );
  const browsing = (listChannels || (groupFirst && !c && current === "all")) && !hasSearch;
  return (
    <div data-staff-hub="" className="flex min-h-48 min-w-0 flex-1 flex-col">
      <header
        className={cn(
          "flex min-w-0 flex-wrap items-center gap-1 border-b px-3 py-3 sm:gap-2 sm:px-5",
          expanded && "hidden lg:[@media(min-height:26rem)]:flex",
        )}
      >
        <h1 className="me-auto min-w-0 truncate text-lg font-semibold tracking-tight sm:text-xl">
          {t("hub")}
        </h1>
        {expanded && (
          <Button
            size="icon"
            variant="ghost"
            className="hidden lg:inline-flex"
            onClick={() => focusOnly(!focused)}
            aria-label={t("focusMode")}
            title={t(focused ? "showList" : "focusMode")}
            aria-pressed={focused}
          >
            {focused ? (
              <PanelLeftOpenIcon aria-hidden className="rtl:-scale-x-100" />
            ) : (
              <PanelLeftCloseIcon aria-hidden className="rtl:-scale-x-100" />
            )}
          </Button>
        )}
        <Button
          size="icon"
          variant="ghost"
          className="relative"
          title={alerts}
          aria-label={alerts}
          onClick={() => {
            find("");
            commit("");
            filterBy({});
            go({ view: "alerts" });
          }}
        >
          <BellIcon aria-hidden />
          {!!live?.alerts && (
            <span
              aria-hidden
              className="absolute end-0 top-0 rounded-full bg-primary px-1 text-xs text-primary-foreground tabular-nums"
            >
              {live.alerts}
            </span>
          )}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          title={t("settings")}
          aria-label={t("settings")}
          onClick={() => set({ kind: "preferences" })}
        >
          <SettingsIcon aria-hidden />
        </Button>
        <MessageMenu
          label={t("more")}
          actions={[
            {
              label: t("catchUp"),
              run: () => {
                find("");
                commit("");
                filterBy({ filter: "unread" });
                go({ view: "activity" });
              },
            },
            { label: t("browseChannels"), run: () => set({ kind: "browse" }) },
            d.canCreate && { label: t("newChannel"), run: () => set({ kind: "create" }) },
            { label: t("drafts"), run: () => set({ kind: "drafts" }) },
            { label: t("openOutbox"), run: () => set({ kind: "outbox" }) },
            { label: t("layoutMenu"), run: () => set({ kind: "layout" }) },
            d.canReview && { label: t("review"), run: () => set({ kind: "reports" }) },
            d.canConfigure && { label: t("policy"), run: () => set({ kind: "policy" }) },
          ]}
        />
        <Button className="min-h-9" onClick={compose}>
          <SquarePenIcon aria-hidden data-icon="inline-start" />
          {t("newMessage")}
        </Button>
      </header>
      {waiting && showPending && (
        <output className="flex items-center justify-between gap-2 border-b bg-muted px-3 py-1 text-sm">
          {t("waiting")}
          <Button size="sm" variant="outline" onClick={() => set({ kind: "outbox" })}>
            {t("outbox")} ({pending.length})
          </Button>
        </output>
      )}
      <Failure error={preferences.error} />
      {channel && !c ? (
        <div className="flex flex-col items-start gap-3 p-5">
          <p role="alert">{t("missing")}</p>
          <Button onClick={() => destination(undefined)}>{t("returnInbox")}</Button>
        </div>
      ) : (
        <Panes
          compact={feed && !browsing}
          expanded={expanded}
          focused={focused}
          list={
            <>
              {controls}
              <div
                className={cn(
                  "min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain",
                  feed && !browsing && "hidden lg:block",
                )}
              >
                {browsing ? (
                  channelList
                ) : (
                  <Topics
                    key={JSON.stringify([channel, current])}
                    filter={{ channelId: c?.id, filter: showResults ? "all" : current }}
                    current={topic}
                    open={props.open}
                  />
                )}
              </div>
            </>
          }
        >
          <div
            className={cn(
              "min-h-0 min-w-0 flex-1",
              !expanded && (!feed || browsing) && "hidden lg:block",
            )}
          >
            {expanded && (
              <Conversation
                key={message ?? topic}
                topicId={topic}
                messageId={message}
                passage={selection && selection.id === message ? selection.passage : undefined}
                {...props}
                back={back}
              />
            )}
            <section className={cn("flex h-full min-h-0 min-w-0 flex-col", expanded && "hidden")}>
              <div className="flex min-h-11 items-center justify-between gap-2 border-b px-4 lg:min-h-14 lg:px-5">
                <h2 className="truncate text-base font-semibold">
                  {phrase
                    ? t("resultsFor", { query: phrase })
                    : current !== "all"
                      ? t(current)
                      : feed
                        ? t("activity")
                        : c
                          ? channelName(c.id)
                          : t("recent")}
                </h2>
                {feed && (
                  <Button variant="ghost" size="sm" onClick={() => toggleView(false)}>
                    {t("backToTopics")}
                  </Button>
                )}
              </div>
              {!feed && !isHub && !c ? (
                <EmptyView />
              ) : (
                <section
                  aria-label={t("activity")}
                  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll area must be reachable by keyboard when its buttons are inert behind a dialog
                  tabIndex={0}
                  className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-5"
                >
                  <Activity
                    {...props}
                    key={JSON.stringify(query)}
                    filter={query}
                    active={!expanded}
                  />
                </section>
              )}
            </section>
          </div>
        </Panes>
      )}
      {person ? (
        <Modal title={t("newMessage")} close={close}>
          {recipient ? (
            <NewMessage
              key={recipient.id}
              initialPeople={[recipient.id]}
              close={close}
              onSent={(id) => go({ topic: id })}
            />
          ) : (
            <p role="alert">{t("noMatches")}</p>
          )}
        </Modal>
      ) : popup?.kind === "compose" ? (
        <Modal title={t("newMessage")} close={close}>
          <NewMessage
            initialChannel={popup.channelId}
            initialPeople={popup.people ?? []}
            close={close}
            onSent={(id, sentTo) => open(id, channel ? sentTo : undefined)}
          />
        </Modal>
      ) : popup?.kind === "drafts" ? (
        <Drafts close={close} resume={resume} />
      ) : popup?.kind === "filter" ? (
        <SearchFilters
          value={{ ...filter, filter: current }}
          close={close}
          apply={(value) => {
            filterBy(value);
            close();
            go({ channel });
          }}
        />
      ) : popup?.kind === "layout" ? (
        <Modal title={t("layoutMenu")} close={close}>
          <Choice
            label={t("layout")}
            value={d.preferences.layout}
            set={(layout) => {
              toggle(false);
              preferences.mutate(
                { ...d.preferences, layout },
                {
                  onSuccess: () => {
                    destination(undefined);
                    close();
                  },
                },
              );
            }}
            options={[
              { value: "inbox", label: t("layoutInbox") },
              { value: "channels", label: t("layoutChannels") },
              { value: "chats", label: t("layoutChats") },
            ]}
          />
          <Failure error={preferences.error} />
        </Modal>
      ) : (
        popup && (
          <Suspense fallback={<Loading />}>
            <Settings panel={popup} close={close} choose={set} destination={destination} />
          </Suspense>
        )
      )}
    </div>
  );
}

function Drafts({ resume, close }: { resume: (address: HubAddress) => void; close: () => void }) {
  const { t, channelName, title } = useHub();
  const drafts = useDraftList();
  const [deleting, confirm] = useState("");
  return (
    <Modal title={t("drafts")} description={t("draftsOnDevice")} close={close}>
      {drafts.isPending ? (
        <Loading />
      ) : drafts.error ? (
        <Failure error={drafts.error} retry={drafts.refetch} />
      ) : !drafts.data.length ? (
        <p>{t("noDrafts")}</p>
      ) : (
        <ul className="divide-y">
          {drafts.data.map((row, index) => {
            const address = row.address;
            const name =
              address.kind === "channel"
                ? channelName(address.channelId)
                : address.kind === "topic" && row.channelId
                  ? channelName(row.channelId) + " · " + title(row)
                  : title(row);
            const label = row.mergedInto ? t("mergedDraft", { n: index + 1, name }) : name;
            const key = draftKey(address);
            return (
              <li key={key} className="flex items-center gap-2 py-2">
                <Button
                  variant="ghost"
                  className="h-auto min-w-0 flex-1 justify-start text-start whitespace-normal"
                  onClick={() => resume(address)}
                >
                  <bdi className="wrap-anywhere">{label}</bdi>
                </Button>
                {deleting === key ? (
                  <>
                    <Button variant="ghost" onClick={() => confirm("")}>
                      {t("cancel")}
                    </Button>
                    <Button
                      variant="destructive"
                      onClick={() => {
                        forgetDraft(address);
                        confirm("");
                        void drafts.refetch();
                      }}
                    >
                      {t("discard")}
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={t("discardNamed", { name: label })}
                    onClick={() => confirm(key)}
                  >
                    {t("discard")}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}

function EmptyView() {
  const { t } = useHub();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <senderIcon.staff aria-hidden className="size-9 text-muted-foreground" />
      <p className="text-sm text-muted-foreground">{t("startHere")}</p>
    </div>
  );
}
