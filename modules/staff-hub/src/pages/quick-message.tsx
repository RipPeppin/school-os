import { useState } from "react";
import { useInbox, useSettledPhrase } from "../hooks.ts";
import { ArrowLeftIcon, CheckIcon, HashIcon, UsersIcon } from "lucide-react";
import type { PersonId } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Input } from "@school-os/ui/components/input";
import { Field, FieldLabel } from "@school-os/ui/components/field";
import { draftKey } from "../draft.ts";
import { Composer, type Destination } from "./composer.tsx";
import {
  HistoryNote,
  Modal,
  People,
  PersonLine,
  StaffOnly,
  Loading,
  Failure,
  matches,
  useHub,
  useText,
} from "./parts.tsx";

export function NewMessage({
  initialChannel,
  initialPeople = [],
  close,
  onSent,
  sectionId,
}: {
  sectionId?: string | undefined;
  initialChannel?: string | undefined;
  initialPeople?: PersonId[];
  close: () => void;
  onSent?: (topicId: string, channelId: string | null) => void;
}) {
  const { d, t, channelName, channels, name, reach, matchPerson } = useHub();
  const [topicId, continueIn] = useState<string>();
  const [channelId, choose] = useState(initialChannel);
  const [picked, pick] = useState(initialPeople);
  const [ready, begin] = useState(!!initialPeople.length);
  const [query, search] = useState("");
  const [limit, show] = useState(12);
  const phrase = useSettledPhrase(query.trim().slice(0, 150));
  const topics = useInbox(
    topicId ? { topicId, filter: "recent" } : { phrase },
    !!topicId || (!channelId && !picked.length && phrase === query.trim()),
  );
  const topic = topics.data?.topics.find((row) => row.id === topicId);
  const address = topic?.channelId ?? channelId;
  const channel = address ? channels.get(address) : undefined;
  const suggesting = !picked.length && phrase === query.trim();
  const suggestions =
    suggesting && topics.isSuccess
      ? topics.data.topics.filter((row) => row.channelId && row.canReply).slice(0, 5)
      : null;
  const failed = <Failure error={topics.error} retry={topics.refetch} />;
  const reset = () => {
    continueIn(undefined);
    choose(undefined);
    begin(false);
    search("");
  };
  const reply = (id: string) => {
    reset();
    continueIn(id);
  };
  const matching = matchPerson(query);
  const individuals = d.people.filter((p) => p.id !== d.viewerId && matching(p));
  const groups = d.channels.filter(
    (c) => c.joined && matches(channelName(c.id) + " " + c.purpose, query),
  );
  const toggle = (id: PersonId) =>
    pick(picked.includes(id) ? picked.filter((v) => v !== id) : [...picked, id]);
  const permitted =
    d.preferences.acceptDirect &&
    picked.length > 0 &&
    picked.every((id) => d.people.some((p) => p.id === id && p.acceptDirect));
  const destination: Destination | undefined = topicId
    ? topic?.canReply && channel
      ? {
          channel,
          target: { kind: "topic", topicId: topic.id, audience: topic.audience },
          label: channelName(channel.id) + " · " + topic.title,
          participants: topic.participants.length ? topic.participants : channel.members,
        }
      : undefined
    : channel?.canStart
      ? {
          channel,
          target: { kind: "channel", channelId: channel.id, audience: channel.audience, title: "" },
          label: channelName(channel.id),
          participants: channel.members,
        }
      : ready && permitted
        ? {
            target: { kind: "direct", recipients: picked },
            label: picked.map(name).join(" · "),
            participants: [d.viewerId, ...picked],
            channel: undefined,
          }
        : undefined;
  if (!d.policy.enabled) return <p>{t("unavailable")}</p>;
  if (topicId && topics.isPending) return <Loading />;
  if (topicId && topics.error)
    return (
      <>
        {failed}
        <Button onClick={reset}>{t("editAudience")}</Button>
      </>
    );
  if (destination)
    return (
      <>
        <div className="flex min-w-0 items-start gap-2">
          <Button size="icon" variant="ghost" aria-label={t("editAudience")} onClick={reset}>
            <ArrowLeftIcon className="rtl:rotate-180" aria-hidden />
          </Button>
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold wrap-anywhere">
              <bdi>{destination.label}</bdi>
            </p>
            <details className="text-sm">
              <summary className="cursor-pointer py-1 text-muted-foreground hover:underline">
                {reach(destination.participants.length)}
              </summary>
              {channel ? <HistoryNote channel={channel} /> : <p>{t("privateNote")}</p>}
              <People ids={destination.participants} />
            </details>
          </div>
        </div>
        <Composer
          {...destination}
          sectionId={sectionId}
          confirmSent={!onSent}
          key={draftKey(destination.target)}
          onSent={(id) => {
            close();
            if (id) onSent?.(id, destination.channel?.id ?? null);
          }}
          onOpen={reply}
        />
      </>
    );
  if (channelId || topicId || ready)
    return (
      <>
        <p role="alert">{t("missing")}</p>
        <Button
          onClick={() => {
            reset();
            pick([]);
          }}
        >
          {t("editAudience")}
        </Button>
      </>
    );
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Field>
        <FieldLabel htmlFor="hub-audience">{t("to")}</FieldLabel>
        <Input
          id="hub-audience"
          type="search"
          dir="auto"
          value={query}
          placeholder={t("findAudience")}
          onChange={(e) => {
            search(e.target.value);
            show(12);
          }}
        />
        <span className="text-sm text-muted-foreground">{t("pickChannel")}</span>
      </Field>
      {picked.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {picked.map((person) => (
            <Button key={person} variant="secondary" size="sm" onClick={() => toggle(person)}>
              <bdi>{name(person)}</bdi>
              <CheckIcon aria-label={t("remove")} />
            </Button>
          ))}
        </div>
      )}
      <div className="flex max-h-[48dvh] flex-col gap-1 overflow-y-auto overscroll-contain">
        {!picked.length && groups.length > 0 && (
          <>
            <h3 className="py-1 text-sm font-medium text-muted-foreground">{t("channels")}</h3>
            {groups.slice(0, limit).map((c) => (
              <Button
                className="h-auto min-h-12 w-full justify-start gap-3 px-2 py-2"
                variant="ghost"
                key={c.id}
                onClick={() => choose(c.id)}
                disabled={!c.canStart}
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted">
                  <HashIcon aria-hidden />
                </span>
                <span className="min-w-0 flex-1 text-start">
                  <bdi className="block truncate">{channelName(c.id)}</bdi>
                  <span className="block truncate text-xs font-normal text-muted-foreground">
                    {c.canStart ? reach(c.members.length) : t("publishersOnly")}
                  </span>
                </span>
              </Button>
            ))}
          </>
        )}
        {suggesting && topics.isPending && <Loading />}
        {suggesting && topics.isError && failed}
        {suggestions && suggestions.length > 0 && (
          <>
            <h3 className="mt-2 py-1 text-sm font-medium text-muted-foreground">
              {t("resumeTopic")}
            </h3>
            {suggestions.map(
              (row) =>
                row.channelId && (
                  <Button
                    key={row.id}
                    variant="ghost"
                    className="h-auto w-full min-w-0 justify-start px-2 py-2"
                    onClick={() => reply(row.id)}
                  >
                    <bdi className="truncate">
                      {t("recentTopic", { topic: row.title, channel: channelName(row.channelId) })}
                    </bdi>
                  </Button>
                ),
            )}
          </>
        )}
        {individuals.length > 0 && (
          <h3 className="mt-2 py-1 text-sm font-medium text-muted-foreground">{t("people")}</h3>
        )}
        {individuals.slice(0, limit).map((p) => (
          <Button
            key={p.id}
            variant="ghost"
            className="h-auto min-h-12 w-full justify-start gap-3 px-2 py-1.5"
            aria-pressed={picked.includes(p.id)}
            disabled={
              !d.preferences.acceptDirect ||
              !p.acceptDirect ||
              (picked.length >= 30 && !picked.includes(p.id))
            }
            onClick={() => {
              toggle(p.id);
              search("");
            }}
          >
            <PersonLine person={p} />
            {picked.includes(p.id) && <CheckIcon aria-hidden />}
          </Button>
        ))}
        {((!groups.length && suggestions?.length === 0) || !!picked.length) &&
          !individuals.length && (
            <output className="p-2 text-muted-foreground">{t("noMatches")}</output>
          )}
        {(individuals.length > limit || (!picked.length && groups.length > limit)) && (
          <Button variant="ghost" onClick={() => show(limit + 24)}>
            {t("showMore")}
          </Button>
        )}
      </div>
      {!d.preferences.acceptDirect && <p>{t("directOff")}</p>}
      {picked.length > 0 && (
        <Button onClick={() => begin(true)} disabled={!permitted}>
          <UsersIcon aria-hidden data-icon="inline-start" />
          {t("selectDirect")}
        </Button>
      )}
    </div>
  );
}

/** Opening from grade entry leaves the route and all the teacher's work in place. */
export default function QuickMessage({ context, close }: { context: string; close: () => void }) {
  const t = useText();
  return (
    <Modal title={t("newStaff")} close={close}>
      <StaffOnly>
        <NewMessage sectionId={context.match(/^\/classes\/([\w-]+)(?:\/|$)/u)?.[1]} close={close} />
      </StaffOnly>
    </Modal>
  );
}
