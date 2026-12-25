import { useState } from "react";
import { HashIcon, PlusIcon } from "lucide-react";
import { widensHistory } from "@school-os/contract";
import type { HubChannel, HubChannelSettings, PersonId } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldGroup, FieldLabel, FieldDescription } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";
import { useChannel, usePreferences } from "../hooks.ts";
import { Check, Choice, Failure, HistoryNote, Modal, People, matches, useHub } from "./parts.tsx";

type ChannelNav = {
  close: () => void;
  show: (id: string) => void;
  create: () => void;
  destination: (id: string | undefined) => void;
};
export function Browse({ show, create, close }: ChannelNav) {
  const { d, t, channelName } = useHub();
  const [text, search] = useState("");
  const results = d.channels.filter((c) => matches(channelName(c.id) + " " + c.purpose, text));
  return (
    <Modal title={t("browseChannels")} close={close}>
      <div className="flex gap-2">
        <Input
          type="search"
          placeholder={t("findChannel")}
          aria-label={t("findChannel")}
          value={text}
          onChange={(e) => search(e.target.value)}
        />
        {d.canCreate && (
          <Button onClick={create}>
            <PlusIcon aria-hidden />
            {t("newChannel")}
          </Button>
        )}
      </div>
      <div className="flex flex-col divide-y">
        {results.map((c) => (
          <Button
            key={c.id}
            className="h-auto min-h-14 w-full justify-start gap-2 px-2 text-start"
            variant="ghost"
            onClick={() => show(c.id)}
          >
            <HashIcon aria-hidden />
            <span className="min-w-0 flex-1">
              <bdi className="block truncate">{channelName(c.id)}</bdi>
              <span className="block truncate text-xs text-muted-foreground">
                {c.joined ? t("channelMembers", { n: c.members.length }) : t("openChannel")}{" "}
                {c.archived && t("archived")}
              </span>
            </span>
          </Button>
        ))}
        {results.length === 0 && <p>{t("noMatches")}</p>}
      </div>
    </Modal>
  );
}

const defaults: HubChannelSettings = {
  purpose: "",
  history: "joining",
  since: null,
  start: "members",
  reply: "members",
  archived: false,
  idleDays: 0,
};
export function Channel({ current: c, close, destination }: ChannelNav & { current?: HubChannel }) {
  const { d, t, channelName } = useHub();
  const action = useChannel(),
    prefs = usePreferences();
  const [page, view] = useState<"settings" | "members" | "overview">(c ? "overview" : "settings");
  const [settings, set] = useState<HubChannelSettings>(c ?? defaults);
  const [mode, select] = useState<"managed" | "open">("managed");
  const [name, rename] = useState("");
  const [members, change] = useState<PersonId[]>(
    () => c?.members.filter((p) => p !== d.viewerId) ?? [],
  );
  const [confirm, allow] = useState(false);
  const [version] = useState(c?.audience);
  const options = [
    { value: "members" as const, label: t("membersOnly") },
    { value: "publishers" as const, label: t("publishers") },
  ];
  const update = (changes: Partial<HubChannelSettings>) => {
    allow(false);
    set({ ...settings, ...changes });
  };
  const saved = ({ id }: { id: string }) => {
    toast.add({ title: c ? t("done") : t("added"), type: "success" });
    close();
    destination(id);
  };
  const ids = d.people.filter((p) => p.id !== d.viewerId).map((p) => p.id);
  const membership = (
    <People
      ids={ids}
      chosen={members}
      set={(values) => {
        change(values);
        allow(false);
      }}
      label={t("members")}
      limit={999}
    />
  );
  if (c && page === "overview") {
    const muted = d.preferences.mutedChannels.includes(c.id);
    const join = (subscribe: boolean) =>
      action.mutate(
        { kind: "join", channelId: c.id, join: subscribe },
        {
          onSuccess: () => {
            close();
            destination(subscribe ? c.id : undefined);
          },
        },
      );
    return (
      <Modal title={channelName(c.id)} description={c.purpose || t("manageChannel")} close={close}>
        <HistoryNote channel={c} />
        {c.joined && (
          <>
            <People ids={c.members} label={t("channelMembers", { n: c.members.length })} />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={prefs.isPending}
                onClick={() =>
                  prefs.mutate({
                    ...d.preferences,
                    mutedChannels: muted
                      ? d.preferences.mutedChannels.filter((id) => id !== c.id)
                      : [...d.preferences.mutedChannels, c.id],
                  })
                }
              >
                {muted ? t("unmuteChannel") : t("muteChannel")}
              </Button>
              {c.canManage && (
                <Button variant="outline" onClick={() => view("settings")}>
                  {t("editChannel")}
                </Button>
              )}
              {c.canManage && (c.kind === "managed" || c.kind === "open") && (
                <Button variant="outline" onClick={() => view("members")}>
                  {t("editMembers")}
                </Button>
              )}
              {c.canLeave && (
                <Button
                  variant="destructive"
                  disabled={action.isPending}
                  onClick={() => join(false)}
                >
                  {t("leave")}
                </Button>
              )}
            </div>
          </>
        )}
        <Failure error={action.error ?? prefs.error} />
        {c.joined ? (
          <Button
            onClick={() => {
              close();
              destination(c.id);
            }}
          >
            {t("viewChannel")}
          </Button>
        ) : (
          !c.archived && (
            <Button disabled={action.isPending} onClick={() => join(true)}>
              {t("join")}
            </Button>
          )
        )}
      </Modal>
    );
  }
  if (c && page === "members") {
    const history = c.history !== "joining" && members.some((id) => !c.members.includes(id));
    return (
      <Modal title={t("editMembers")} description={channelName(c.id)} close={close}>
        <HistoryNote channel={c} />
        {membership}
        {history && (
          <>
            <p>{t("willNotify")}</p>
            <Check label={t("allowHistory")} checked={confirm} set={allow} />
          </>
        )}
        <Failure error={action.error} />
        <Button
          disabled={action.isPending || (history && !confirm)}
          onClick={() =>
            action.mutate(
              {
                kind: "members",
                channelId: c.id,
                members: [d.viewerId, ...members],
                audience: version ?? "",
                discloseHistory: confirm,
              },
              { onSuccess: saved },
            )
          }
        >
          {t("save")}
        </Button>
      </Modal>
    );
  }
  const wider = !!c && widensHistory(c, settings);
  const future = settings.history === "date" && !!settings.since && settings.since > d.today;
  const submit = () => {
    const normalized = { ...settings, since: settings.history === "date" ? settings.since : null };
    action.mutate(
      c
        ? {
            kind: "configure",
            channelId: c.id,
            settings: normalized,
            audience: version ?? "",
            discloseHistory: confirm,
          }
        : { kind: "create", name, mode, members, settings: normalized },
      { onSuccess: saved },
    );
  };
  return (
    <Modal title={c ? channelName(c.id) : t("newChannel")} close={close}>
      <FieldGroup className="gap-4">
        {!c && (
          <>
            <Field>
              <FieldLabel htmlFor="channel-name">{t("channelName")}</FieldLabel>
              <Input
                id="channel-name"
                maxLength={120}
                dir="auto"
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
            </Field>
            <Choice
              label={t("whoCanJoin")}
              value={mode}
              set={select}
              options={[
                { value: "managed", label: t("managed") },
                { value: "open", label: t("open") },
              ]}
            />
            {membership}
            <p className="text-xs text-muted-foreground">{t("youIncluded")}</p>
          </>
        )}
        <Field>
          <FieldLabel htmlFor="channel-purpose">{t("purpose")}</FieldLabel>
          <Textarea
            id="channel-purpose"
            dir="auto"
            value={settings.purpose}
            onChange={(e) => update({ purpose: e.target.value })}
            maxLength={280}
          />
        </Field>
        <Choice
          label={t("historyAllowed")}
          value={settings.history}
          set={(history) => update({ history })}
          options={[
            { value: "joining", label: t("historyJoining") },
            { value: "year", label: t("historyYear") },
            { value: "date", label: t("historyDate") },
            { value: "all", label: t("historyAll") },
          ]}
        />
        {settings.history === "date" && (
          <Field>
            <FieldLabel htmlFor="history-since">{t("from")}</FieldLabel>
            <Input
              id="history-since"
              type="date"
              max={d.today}
              aria-invalid={future}
              aria-describedby={future ? "history-error" : undefined}
              value={settings.since ?? ""}
              onChange={(e) => update({ since: e.target.value || null })}
            />
            {future && <ErrorText id="history-error">{t("historyFuture")}</ErrorText>}
          </Field>
        )}
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Choice
            label={t("startRights")}
            value={settings.start}
            set={(start) => update({ start })}
            options={options}
          />
          <Choice
            label={t("replyRights")}
            value={settings.reply}
            set={(reply) => update({ reply })}
            options={options}
          />
        </div>
        <Field>
          <FieldLabel htmlFor="idle-days">{t("autoDays")}</FieldLabel>
          <Input
            id="idle-days"
            type="number"
            min="0"
            max="3650"
            value={String(settings.idleDays)}
            onChange={(e) => update({ idleDays: Number(e.target.value) })}
          />
          <FieldDescription>{t("neverClose")}</FieldDescription>
        </Field>
        {wider && (
          <>
            <p className="text-sm">{t("changingHistory")}</p>
            <Check label={t("allowHistory")} checked={confirm} set={allow} />
          </>
        )}
        {c && (
          <Check
            label={t("archive")}
            checked={settings.archived}
            set={(archived) => update({ archived })}
          />
        )}
        <Failure error={action.error} />
        <Button
          disabled={
            (wider && !confirm) ||
            (!c && !name.trim()) ||
            (settings.history === "date" && (!settings.since || future)) ||
            action.isPending
          }
          onClick={submit}
        >
          {t("save")}
        </Button>
      </FieldGroup>
    </Modal>
  );
}
