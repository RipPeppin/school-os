import {
  type AnnouncementAudience,
  type AnnouncementCard,
  AnnouncementInput,
  type Audience,
  canAnnounce,
  canMarkUrgent,
  errorKind,
  mayPostToStaff,
} from "@school-os/contract";
import { PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Form, useSchoolForm } from "@school-os/ui/components/form";
import { QueryError } from "@school-os/ui/components/query-error";
import {
  SaveProblem,
  savesOnTheWay,
  useVersionedSave,
} from "@school-os/ui/components/save-problem";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { toast } from "@school-os/ui/components/toast";
import { gradeName } from "@school-os/ui/lib/format";
import { deviceStorage, readDraft, useDraft } from "@school-os/ui/lib/drafts";

import {
  useAnnouncementGroups,
  useAnnouncementReach,
  useCreateAnnouncement,
  useLoadAnnouncement,
  useMe,
  useSections,
  useStaffGroups,
  useUpdateAnnouncement,
} from "../hooks.ts";

const saving = savesOnTheWay<{ urgent: boolean } & { version?: string | undefined }>();

/**
 * Write or edit an announcement. A class notice comes with its audience; otherwise the poster picks
 * from what the school lets them post to (issue 566): the whole school, one grade, a group's
 * families or staff, all staff, or a staff group. The text is kept on the device until it is posted.
 */
export function AnnouncementDialog({
  open,
  onOpenChange,
  audience: fixed,
  editing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A class notice's audience. Left out, the office chooses. */
  audience?: Audience;
  editing?: AnnouncementCard;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const create = useCreateAnnouncement();
  const update = useUpdateAnnouncement();
  const save = editing ? update : create;
  const draft = `announcement:${editing?.id ?? (fixed?.scope === "section" ? fixed.sectionId : "new")}`;
  const [title, setTitle, forgetTitle] = useDraft(`${draft}:title`, editing?.title);
  const [body, setBody, forgetBody] = useDraft(`${draft}:body`, editing?.body);
  // Kept with the text: a draft from last week is no newer than what it was typed over.
  const [version, setVersion, forgetVersion] = useDraft(`${draft}:version`, editing?.version);
  const keepVersion = (seen: string) => {
    setVersion(seen);
    // Without text it would outlive what it belongs to, and refuse the next edit for nothing.
    const kept = ["title", "body"].some((f) => readDraft(deviceStorage(), `${draft}:${f}`));
    if (!kept) forgetVersion();
  };
  const forget = () => {
    forgetTitle();
    forgetBody();
    forgetVersion();
  };
  const keeping = (set: (text: string) => void) => (text: string) => {
    set(text);
    if (version) keepVersion(version);
  };
  // The notice as last loaded, when the person chose to see the other version.
  const [theirs, setTheirs] = useState<AnnouncementCard>();
  // Closed and opened again while its own save is on the way.
  const [earlier] = useState(() => saving.over(editing?.id, version));
  const shown = theirs ?? editing;
  const load = useLoadAnnouncement();
  const fields = useRef<HTMLDivElement>(null);
  // Everything chosen is in the form, so it can tell whether it still holds what was sent.
  const form = useSchoolForm({
    values: {
      title,
      body,
      urgent: earlier?.sent.urgent ?? editing?.urgent ?? false,
      picked: "",
    },
    schema: AnnouncementInput,
    toInput: (typed) => typed,
    check: (typed) => ({
      title: typed.title.trim() ? undefined : t("announcements.errors.title"),
      body: typed.body.trim() ? undefined : t("announcements.errors.message"),
    }),
    onSubmit: (text, over: string | undefined, unchanged): Promise<unknown> | undefined => {
      if (!audience) return undefined;
      const done = (message: string) => () => {
        toast.add({ title: message, type: "success" });
        // The dialog stays mounted when closed: a late answer leaves what was typed since.
        if (!unchanged()) return;
        if (editing) {
          forget();
        } else {
          setTitle("");
          setBody("");
          form.reset({ title: "", body: "", urgent: false, picked: "" });
        }
        onOpenChange(false);
      };
      if (!editing)
        return create.mutateAsync(
          { audience, ...text },
          { onSuccess: done(t("announcements.posted")) },
        );
      return (
        saving
          .send(editing.id, { ...text, version: over }, earlier, (onto) =>
            update.mutateAsync(
              { id: editing.id, ...text, version: onto },
              { onSuccess: done(t("announcements.saved")) },
            ),
          )
          // Also for a closed dialog or newer typing: what is stored now is this person's own.
          .then((saved) => saved.version && keepVersion(saved.version))
      );
    },
  });
  const versioned = useVersionedSave({
    opened: editing?.version,
    kept: [version, keepVersion],
    isNew: !editing,
    error: save.error,
    saving: save.isPending,
    load: async () => (editing ? load(editing.id) : null),
    reopen: (now) => {
      forget();
      form.reset({ title: now.title, body: now.body, urgent: now.urgent, picked: "" });
      setTheirs(now);
      keepVersion(now.version ?? "");
      update.reset();
      // The button that was pressed is gone.
      fields.current?.focus();
    },
    send: (over) => form.submit(over),
  });
  const { urgent, picked } = form.values;
  const choosing = !fixed && !editing;
  const toFamilies = choosing && canAnnounce(me.person, { scope: "school" });
  const toStaff = choosing && canAnnounce(me.person, { scope: "staff" });
  const grades = useGradeLevels(toFamilies) ?? [];
  const groups = useStaffGroups(choosing && mayPostToStaff(me.person));
  // A failed load shows an error under the picker, so leaving the groups out is not silent.
  const loaded = groups.isSuccess ? groups.data : [];
  const mine = loaded.filter((g) => g.member).map((g) => g.id);
  const staffGroups = loaded.filter((g) =>
    canAnnounce(me.person, { scope: "staffGroup", groupId: g.id }, undefined, mine),
  );
  const others = useAnnouncementGroups(toFamilies || toStaff);
  const halves = [
    ...(toFamilies ? ["families" as const] : []),
    ...(toStaff ? ["staff" as const] : []),
  ];
  const otherGroups = (others.isSuccess ? others.data : []).flatMap((g) =>
    halves.map((to) => ({
      value: `${to}-${g.id}`,
      label: t(to === "staff" ? "announcements.groupStaff" : "announcements.groupFamilies", {
        group: g.name,
      }),
    })),
  );
  const staffItems = [
    ...(toStaff ? [{ value: "staff", label: t("announcements.allStaff") }] : []),
    ...staffGroups.map((g) => ({ value: `group-${g.id}`, label: g.name })),
  ];
  const items = [
    ...(toFamilies
      ? [
          { value: "school", label: t("announcements.wholeSchool") },
          ...grades.map((g) => ({ value: `grade-${g}`, label: gradeName(g) })),
        ]
      : []),
    ...otherGroups,
    ...staffItems,
  ];
  // Groups load independently. Neither a late response nor a changed grant can choose recipients.
  const choice = items.find((item) => item.value === picked)?.value;
  const audience: AnnouncementAudience | undefined =
    editing?.audience ?? fixed ?? (choice === undefined ? undefined : chosenAudience(choice));
  const forStaff =
    audience?.scope === "staff" ||
    audience?.scope === "staffGroup" ||
    (audience?.scope === "group" && audience.to === "staff");
  const reach = useAnnouncementReach(editing || !audience ? null : audience);
  const mayUrgent = canMarkUrgent(me.person) || shown?.urgent;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <Form of={form} onSubmit={versioned.save} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? t("announcements.edit") : t("announcements.new")}</DialogTitle>
          </DialogHeader>

          {choosing && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="announcement-audience" className="text-sm font-medium">
                {t("announcements.sendTo")}
              </label>
              <Select
                items={items}
                value={choice ?? null}
                onValueChange={(v) => v && form.set("picked", v)}
                disabled={items.length === 0}
              >
                <SelectTrigger id="announcement-audience" className="w-full">
                  <SelectValue placeholder={t("announcements.pickAudience")} />
                </SelectTrigger>
                <SelectContent>
                  {toFamilies && (
                    <SelectGroup>
                      {staffItems.length > 0 && (
                        <SelectLabel>{t("announcements.families")}</SelectLabel>
                      )}
                      <SelectItem value="school">{t("announcements.wholeSchool")}</SelectItem>
                      {grades.map((g) => (
                        <SelectItem key={g} value={`grade-${g}`}>
                          {gradeName(g)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                  {otherGroups.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>{t("announcements.groups")}</SelectLabel>
                      {otherGroups.map((g) => (
                        <SelectItem key={g.value} value={g.value}>
                          {g.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                  {staffItems.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>{t("announcements.staff")}</SelectLabel>
                      {staffItems.map((g) => (
                        <SelectItem key={g.value} value={g.value}>
                          {g.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                </SelectContent>
              </Select>
              {groups.isSuccess && items.length === 0 && (
                <p className="text-sm text-muted-foreground">{t("announcements.noAudience")}</p>
              )}
              {groups.isError && (
                <QueryError kind={errorKind(groups.error)} onRetry={groups.refetch} />
              )}
              {others.isError && (
                <QueryError kind={errorKind(others.error)} onRetry={others.refetch} />
              )}
            </div>
          )}

          {/* Inert while the other version loads: what is typed then would be lost. */}
          <div
            ref={fields}
            tabIndex={-1}
            inert={versioned.loading}
            className="flex flex-col gap-4 outline-none"
          >
            <form.Text
              name="title"
              label={t("announcements.title")}
              inputProps={{ dir: "auto" }}
              onChange={keeping(setTitle)}
            />
            <form.LongText
              name="body"
              label={t("announcements.message")}
              dir="auto"
              rows={5}
              onChange={keeping(setBody)}
            />

            {mayUrgent && (
              <label htmlFor="announcement-urgent" className="flex cursor-pointer gap-2">
                <Checkbox
                  id="announcement-urgent"
                  className="mt-0.5"
                  checked={urgent}
                  onCheckedChange={(on) => form.set("urgent", on)}
                  aria-describedby="announcement-urgent-hint"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium">{t("announcements.urgent")}</span>
                  <span id="announcement-urgent-hint" className="text-sm text-muted-foreground">
                    {t("announcements.urgentHint")}
                  </span>
                </span>
              </label>
            )}
          </div>

          {/* The doubt at the moment of posting is "who will see this?", so answer it beside Post. */}
          <p className="text-sm font-medium" aria-live="polite">
            {editing
              ? t("announcements.editNote")
              : audience &&
                reach.data &&
                (forStaff
                  ? t("announcements.reachStaff", { count: reach.data.staff })
                  : t("announcements.reach", { count: reach.data.families }))}
          </p>

          {editing && <SaveProblem of={versioned} refused={t("announcements.notPosted")} />}

          <DialogFooter className="flex-wrap items-center">
            {!editing && save.isError && (
              <ErrorText className="me-auto">{t("announcements.notPosted")}</ErrorText>
            )}
            <Button variant="ghost" type="button" onClick={() => onOpenChange(false)}>
              {t("announcements.cancel")}
            </Button>
            <Button type="submit" disabled={save.isPending || !audience || versioned.blocked}>
              {editing
                ? save.isPending
                  ? t("announcements.saving")
                  : t("announcements.save")
                : save.isPending
                  ? t("announcements.posting")
                  : t("announcements.post")}
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** The "New announcement" button with its dialog. A draft stays while the page is open. */
export function NewAnnouncementButton({ audience }: { audience?: Audience }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <PlusIcon data-icon="inline-start" aria-hidden />
        {t("announcements.new")}
      </Button>
      {/* The form holds its first text: each class gets its own, with its own draft. */}
      <AnnouncementDialog
        key={audience?.scope === "section" ? audience.sectionId : "new"}
        open={open}
        onOpenChange={setOpen}
        {...(audience ? { audience } : {})}
      />
    </>
  );
}

/** The audience a choice in the "Send to" list stands for. */
function chosenAudience(choice: string): AnnouncementAudience {
  if (choice === "staff") return { scope: "staff" };
  if (choice.startsWith("group-"))
    return { scope: "staffGroup", groupId: choice.slice("group-".length) };
  for (const to of ["families", "staff"] as const)
    if (choice.startsWith(`${to}-`))
      return { scope: "group", groupId: choice.slice(`${to}-`.length), to };
  if (choice.startsWith("grade-"))
    return { scope: "grade", gradeLevel: Number(choice.slice("grade-".length)) };
  return { scope: "school" };
}

/** Grade levels the school teaches, for the families audience choice. Null when not choosing. */
function useGradeLevels(choosing: boolean) {
  const sections = useSections();
  if (!choosing) return null;
  return [...new Set(sections.data?.map((s) => s.gradeLevel))].sort((a, b) => a - b);
}
