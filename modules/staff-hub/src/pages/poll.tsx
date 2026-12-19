import { useId, useState } from "react";
import { ChartNoAxesColumnIcon, CheckIcon, PlusIcon, XIcon } from "lucide-react";
import type { HubMessage, HubPoll, PersonId } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Input } from "@school-os/ui/components/input";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldSet,
  FieldLegend,
} from "@school-os/ui/components/field";
import { ErrorText } from "@school-os/ui/components/error-text";
import { cn } from "@school-os/ui/lib/utils";
import { useAct } from "../hooks.ts";
import { Check, Choice, DateTime, Failure, Modal, People, useHub } from "./parts.tsx";

export function PollEditor({
  participants,
  poll,
  save,
  close,
}: {
  participants: PersonId[];
  poll: HubPoll | null;
  save: (p: HubPoll) => void;
  close: () => void;
}) {
  const { d, t } = useHub();
  const id = useId();
  const [p, update] = useState<HubPoll>(
    poll ?? {
      question: "",
      options: ["", ""],
      anonymous: true,
      mode: "one",
      results: "closed",
      eligible: [],
      changes: true,
      suggestions: false,
      closesAt: null,
    },
  );
  const [limited, limit] = useState(!!p.eligible.length);
  const [error, fail] = useState(false);
  const amend = (fields: Partial<HubPoll>) => update({ ...p, ...fields });
  const min = d.policy.anonymousMinimum;
  const voters = limited ? p.eligible : participants;
  const tooSmall = p.anonymous && voters.length < min;
  const submit = () => {
    const options = p.options.map((s) => s.trim()).filter(Boolean);
    if (
      !p.question.trim() ||
      options.length < 2 ||
      new Set(options.map((s) => s.toLowerCase())).size !== options.length ||
      !voters.length ||
      tooSmall ||
      voters.some((person) => !participants.includes(person)) ||
      (p.closesAt && p.closesAt <= d.now)
    ) {
      fail(true);
      return;
    }
    save({ ...p, options, eligible: limited ? p.eligible : [] });
    close();
  };
  return (
    <Modal
      title={poll ? t("editPoll") : t("createPoll")}
      description={t("pollLocked")}
      close={close}
    >
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor={id}>{t("question")}</FieldLabel>
          <Input
            id={id}
            maxLength={120}
            value={p.question}
            dir="auto"
            onChange={(e) => amend({ question: e.target.value })}
          />
        </Field>
        <Choice
          label={t("pollType")}
          value={p.mode}
          options={(["one", "many", "yesNoMaybe", "availability"] as const).map((value) => ({
            value,
            label: t(value),
          }))}
          set={(mode) =>
            amend(
              mode === "yesNoMaybe"
                ? { mode, options: [t("yes"), t("no"), t("maybe")], suggestions: false }
                : { mode, options: p.mode === "yesNoMaybe" ? ["", ""] : p.options },
            )
          }
        />
        <div className="flex flex-col gap-2">
          {p.options.map((option, i) => (
            <div key={i} className="flex gap-1">
              <Input
                aria-label={t("option", { n: i + 1 })}
                placeholder={t("option", { n: i + 1 })}
                dir="auto"
                maxLength={100}
                value={option}
                disabled={p.mode === "yesNoMaybe"}
                onChange={(e) =>
                  amend({
                    options: p.options.map((value, j) => (i === j ? e.target.value : value)),
                  })
                }
              />
              {p.mode !== "yesNoMaybe" && p.options.length > 2 && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("removeFile", { name: t("option", { n: i + 1 }) })}
                  onClick={() => amend({ options: p.options.filter((_, j) => i !== j) })}
                >
                  <XIcon aria-hidden />
                </Button>
              )}
            </div>
          ))}
          {p.mode !== "yesNoMaybe" && p.options.length < 20 && (
            <Button variant="outline" onClick={() => amend({ options: [...p.options, ""] })}>
              <PlusIcon aria-hidden data-icon="inline-start" />
              {t("addOption")}
            </Button>
          )}
        </div>
        <Check
          label={t("anon")}
          checked={p.anonymous}
          set={(anonymous) =>
            amend({ anonymous, results: anonymous ? "closed" : "immediate", suggestions: false })
          }
        />
        {p.anonymous ? (
          <p className="text-muted-foreground">{t("anonymousHelp", { min })}</p>
        ) : (
          <Choice
            label={t("results")}
            value={p.results}
            options={(["immediate", "voted", "closed", "organiser"] as const).map((value) => ({
              value,
              label: t(value),
            }))}
            set={(results) => amend({ results })}
          />
        )}
        <Check label={t("changeVote")} checked={p.changes} set={(changes) => amend({ changes })} />
        {p.mode !== "yesNoMaybe" && !p.anonymous && (
          <Check
            label={t("suggestions")}
            checked={p.suggestions}
            set={(suggestions) => amend({ suggestions })}
          />
        )}
        <Check label={t("eligible")} checked={limited} set={limit} />
        {limited && (
          <People ids={participants} chosen={p.eligible} set={(eligible) => amend({ eligible })} />
        )}
        {tooSmall && <output className="text-sm">{t("tooFewVoters", { min })}</output>}
        <DateTime label={t("closes")} iso={p.closesAt} set={(closesAt) => amend({ closesAt })} />
        {error && <ErrorText>{t("invalidPoll")}</ErrorText>}
        <Button disabled={tooSmall} onClick={submit}>
          {poll ? t("save") : t("addPoll")}
        </Button>
      </FieldGroup>
    </Modal>
  );
}

export function Ballot({
  message: m,
  moderate = false,
}: {
  message: HubMessage;
  moderate?: boolean;
}) {
  const { t, d, name, dateOf, time } = useHub();
  const act = useAct();
  const [choice, select] = useState<number[] | undefined>();
  const [option, suggest] = useState("");
  const [manage, open] = useState<"close" | "deadline" | "suggest" | null>(null);
  const [at, extend] = useState<string | null>(null);
  const p = m.poll;
  if (!p) return null;
  const selected = choice ?? p.mine;
  const multiple = p.mode === "many" || p.mode === "availability";
  const canManage = m.canReact && (m.authorId === d.viewerId || moderate);
  const options = p.mode === "yesNoMaybe" ? [t("yes"), t("no"), t("maybe")] : p.options;
  const vote = (choices: number[]) =>
    act.mutate(
      { messageId: m.id, action: { kind: "vote", choices } },
      { onSuccess: () => select(undefined) },
    );
  const change = () => {
    act.mutate(
      {
        messageId: m.id,
        action:
          manage === "suggest"
            ? { kind: "suggest", option }
            : { kind: "closePoll", closed: manage === "close", closesAt: at },
      },
      {
        onSuccess: () => {
          open(null);
          suggest("");
        },
      },
    );
  };
  return (
    <FieldSet className="mt-2 max-w-lg gap-2 rounded-xl border bg-background p-3 text-sm">
      <FieldLegend className="m-0 flex max-w-full items-center gap-2">
        <ChartNoAxesColumnIcon aria-hidden className="size-4 shrink-0" />
        <bdi className="wrap-anywhere">{p.question}</bdi>
      </FieldLegend>
      <p className="text-xs text-muted-foreground">
        {t(p.mode)} · {p.anonymous ? t("voteNoName") : t("named")}{" "}
        {p.closed
          ? " · " + t("pollClosed")
          : p.closesAt
            ? " · " + t("until", { date: dateOf(p.closesAt) + " " + time(p.closesAt) })
            : ""}
      </p>
      {options.map((o, i) => {
        const count = p.tallies?.[i];
        const active = selected.includes(i);
        const total = count?.total ?? 0;
        return (
          // Options keep their order; a suggested one is added at the end.
          <div key={i}>
            <Button
              variant={active ? "secondary" : "outline"}
              className={cn(
                "h-auto min-h-10 w-full justify-start gap-2 py-2 text-start whitespace-normal",
                !p.mayVote && "disabled:opacity-100",
              )}
              aria-pressed={active}
              disabled={!p.mayVote || act.isPending}
              onClick={() =>
                select(
                  !multiple ? [i] : active ? selected.filter((x) => x !== i) : [...selected, i],
                )
              }
            >
              <span
                aria-hidden
                className={cn(
                  "grid size-4 shrink-0 place-items-center border border-current",
                  multiple ? "rounded" : "rounded-full",
                )}
              >
                {active && <CheckIcon className="size-3" />}
              </span>
              <bdi className="min-w-0 flex-1 wrap-anywhere">{o}</bdi>
              {count && (
                <span
                  className="shrink-0 rounded-md bg-muted px-2 py-0.5 tabular-nums"
                  aria-label={t("totalVotes", { count: total })}
                >
                  {total}
                </span>
              )}
            </Button>
            {count && count.voters.length > 0 && (
              <details className="ms-2 mt-1 text-xs text-muted-foreground">
                <summary className="cursor-pointer">{t("voters")}</summary>
                {count.voters.map(name).join(" · ")}
              </details>
            )}
          </div>
        );
      })}
      <output className="text-xs text-muted-foreground">
        {p.mine.length ? t("voteSaved") : !p.mayVote && !p.closed ? t("noVote") : null}{" "}
        {!p.tallies &&
          (p.anonymous
            ? t("anonymousHelp", { min: p.minimum })
            : t("results") + " · " + t(p.results))}
      </output>
      <div className="flex flex-wrap gap-1">
        {p.mayVote && (
          <Button
            size="sm"
            disabled={act.isPending || !selected.length || selected.join() === p.mine.join()}
            onClick={() => vote(selected)}
          >
            {p.mine.length ? t("change") : t("vote")}
          </Button>
        )}
        {p.mayVote && p.mine.length > 0 && (
          <Button variant="ghost" size="sm" disabled={act.isPending} onClick={() => vote([])}>
            {t("withdraw")}
          </Button>
        )}
        {p.mayVote && p.suggestions && p.options.length < 20 && (
          <Button size="sm" variant="ghost" onClick={() => open("suggest")}>
            {t("suggest")}
          </Button>
        )}
        {canManage && !p.closed && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              extend(p.closesAt);
              open("close");
            }}
          >
            {t("closePoll")}
          </Button>
        )}
        {canManage && !(p.anonymous && p.closed) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              extend(p.closed ? null : p.closesAt);
              open("deadline");
            }}
          >
            {p.closed ? t("reopenPoll") : t("extension")}
          </Button>
        )}
      </div>
      {!manage && <Failure error={act.error} />}
      {manage && (
        <Modal
          title={
            manage === "suggest"
              ? t("suggest")
              : manage === "close"
                ? t("confirmClose")
                : p.closed
                  ? t("reopenPoll")
                  : t("extension")
          }
          close={() => open(null)}
        >
          {manage === "suggest" ? (
            <Input
              aria-label={t("newOption")}
              dir="auto"
              maxLength={100}
              value={option}
              onChange={(e) => suggest(e.target.value)}
            />
          ) : manage === "deadline" ? (
            <DateTime label={t("closes")} iso={at} set={extend} />
          ) : (
            <p dir="auto">{p.question}</p>
          )}
          <Failure error={act.error} />
          <Button
            disabled={act.isPending || (manage === "suggest" && !option.trim())}
            onClick={change}
          >
            {manage === "close" ? t("closePoll") : t("save")}
          </Button>
        </Modal>
      )}
    </FieldSet>
  );
}
