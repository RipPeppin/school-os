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
import * as z from "zod";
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
import { SaveProblem, useVersionedSave } from "@school-os/ui/components/save-problem";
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
import { addDays, gradeName, longDate } from "@school-os/ui/lib/format";
import { saveWithDraft, useDraft, useDraftReceipt, useKept } from "@school-os/ui/lib/drafts";

import {
  useAnnouncementReach,
  useCreateAnnouncement,
  useLoadAnnouncement,
  useMe,
  useSections,
  useStaffGroups,
  useUpdateAnnouncement,
} from "../hooks.ts";
import { chosenGroup, useGroupChoices } from "./group-choices.ts";

/** An edit on the device: what the form holds, and the version it was typed over. */
const EditDraft = z.object({
  title: z.string(),
  body: z.string(),
  urgent: z.boolean(),
  /** Left out by a draft from before issue 771. */
  lastDay: z.string().optional(),
  version: z.string(),
});
type Text = { title: string; body: string; urgent: boolean; lastDay?: string | null | undefined };
/** The day a date box holds, or "" for none. */
const dayOf = (lastDay: string | null | undefined) => lastDay?.slice(0, 10) ?? "";
/** Whether the draft says what `saved` does, as the server trims it. */
const holds = (draft: Text, saved: Text) =>
  draft.title.trim() === saved.title &&
  draft.body.trim() === saved.body &&
  draft.urgent === saved.urgent &&
  (draft.lastDay === undefined || dayOf(draft.lastDay) === dayOf(saved.lastDay));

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
  // A new post's text. For an edit, only one left from before its draft was one object.
  const [title, setTitle] = useDraft(`${draft}:title`);
  const [body, setBody] = useDraft(`${draft}:body`);
  const [kept, keep] = useKept(`${draft}:edit`, EditDraft);
  // The notice as last loaded, when the person chose to see the other version.
  const [theirs, setTheirs] = useState<AnnouncementCard>();
  const shown = theirs ?? editing;
  // An older draft doesn't say which text it was typed over. Over a notice never edited it can only
  // be the first one; otherwise the empty version asks the person before it replaces anything.
  const held =
    kept ??
    (editing && (title || body)
      ? {
          title: title || editing.title,
          body: body || editing.body,
          urgent: editing.urgent,
          version: editing.editedAt ? "" : (editing.version ?? ""),
        }
      : undefined);
  // A draft that says what is stored is over it: the person's own save, whose answer was lost.
  const version = held && shown && !holds(held, shown) ? held.version : shown?.version;
  const dropOld = () => {
    if (!title && !body) return;
    setTitle("");
    setBody("");
  };
  const forget = () => {
    keep(undefined);
    dropOld();
  };
  const load = useLoadAnnouncement();
  const fields = useRef<HTMLDivElement>(null);
  // Everything chosen is in the form, so it can tell whether it still holds what was sent.
  const form = useSchoolForm({
    values: {
      title: editing ? (held?.title ?? editing.title) : title,
      body: editing ? (held?.body ?? editing.body) : body,
      urgent: held?.urgent ?? editing?.urgent ?? false,
      lastDay: held?.lastDay ?? editing?.lastDay ?? "",
      picked: "",
    },
    schema: AnnouncementInput,
    toInput: (typed) => ({ ...typed, lastDay: dayOf(typed.lastDay) || null }),
    check: (typed) => ({
      title: typed.title.trim() ? undefined : t("announcements.errors.title"),
      body: typed.body.trim() ? undefined : t("announcements.errors.message"),
      // One already saved may stay, so an old notice's text can still be corrected.
      lastDay:
        typed.lastDay &&
        dayOf(typed.lastDay) < me.today &&
        dayOf(typed.lastDay) !== dayOf(shown?.lastDay)
          ? t("announcements.errors.lastDay")
          : undefined,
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
          form.reset({ title: "", body: "", urgent: false, lastDay: "", picked: "" });
        }
        onOpenChange(false);
      };
      if (!editing) {
        let mounted = false;
        return saveWithDraft({ [`${draft}:title`]: title, [`${draft}:body`]: body }, () =>
          create.mutateAsync(
            { audience, ...text },
            {
              onSuccess: () => {
                mounted = true;
              },
            },
          ),
        ).then(({ draftUnchanged }) => {
          if (mounted && draftUnchanged) done(t("announcements.posted"))();
          else if (mounted) toast.add({ title: t("announcements.posted"), type: "success" });
        });
      }
      // Written here too, so that a save which lands after the dialog closed has a draft to drop.
      keepEdit({ version: over ?? "" });
      return (
        update
          .mutateAsync(
            { id: editing.id, ...text, version: over },
            { onSuccess: done(t("announcements.saved")) },
          )
          // Also for a closed dialog or newer typing: what is stored now is this person's own.
          .then((saved) =>
            keep(
              (now) =>
                now &&
                (holds(now, text) ? undefined : { ...now, version: saved.version ?? now.version }),
            ),
          )
      );
    },
  });
  useDraftReceipt(`${draft}:title`, () => {
    if (editing) return;
    setTitle("");
    setBody("");
    form.set("title", "");
    form.set("body", "");
  });
  /** The whole draft at once: a version never stands beside text it wasn't read with. */
  const keepEdit = (patch: Partial<z.infer<typeof EditDraft>>) => {
    const { picked: _, ...typed } = form.values;
    keep({ ...typed, version: version ?? "", ...patch });
    dropOld();
  };
  const versioned = useVersionedSave({
    opened: editing?.version,
    kept: [version, (now) => keepEdit({ version: now })],
    isNew: !editing,
    error: save.error,
    saving: save.isPending,
    load: async () => (editing ? load(editing.id) : null),
    reopen: (now) => {
      forget();
      form.reset({
        title: now.title,
        body: now.body,
        urgent: now.urgent,
        lastDay: now.lastDay ?? "",
        picked: "",
      });
      setTheirs(now);
      update.reset();
      // The button that was pressed is gone.
      fields.current?.focus();
    },
    send: (over) => form.submit(over),
  });
  const { urgent, picked } = form.values;
  // Without a day of its own, a notice follows the school's number of days, today's included.
  const lastDay =
    dayOf(form.values.lastDay) ||
    addDays((editing?.publishedAt ?? me.today).slice(0, 10), me.school.newsDays - 1);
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
  const others = useGroupChoices(toFamilies, toStaff);
  const otherGroups = others.items;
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
              {others.query.isError && (
                <QueryError kind={errorKind(others.query.error)} onRetry={others.query.refetch} />
              )}
            </div>
          )}

          {/* Inert while the other version loads: what is typed then would be lost. */}
          <div ref={fields} tabIndex={-1} className="outline-none">
            <div inert={versioned.loading} className="flex flex-col gap-4">
              <form.Text
                name="title"
                label={t("announcements.title")}
                inputProps={{ dir: "auto" }}
                onChange={(v) => (editing ? keepEdit({ title: v }) : setTitle(v))}
              />
              <form.LongText
                name="body"
                label={t("announcements.message")}
                dir="auto"
                rows={5}
                onChange={(v) => (editing ? keepEdit({ body: v }) : setBody(v))}
              />

              <form.DateTime
                type="date"
                name="lastDay"
                label={t("announcements.lastDay")}
                help={t(
                  lastDay < me.today ? "announcements.leftHome" : "announcements.leavesHome",
                  { date: longDate(lastDay) },
                )}
                inputProps={{ min: me.today }}
                onChange={(v) => editing && keepEdit({ lastDay: v })}
              />

              {mayUrgent && (
                <label htmlFor="announcement-urgent" className="flex cursor-pointer gap-2">
                  <Checkbox
                    id="announcement-urgent"
                    className="mt-0.5"
                    checked={urgent}
                    onCheckedChange={(on) => {
                      form.set("urgent", on);
                      if (editing) keepEdit({ urgent: on });
                    }}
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
  const group = chosenGroup(choice);
  if (group) return group;
  if (choice === "staff") return { scope: "staff" };
  if (choice.startsWith("group-"))
    return { scope: "staffGroup", groupId: choice.slice("group-".length) };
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
