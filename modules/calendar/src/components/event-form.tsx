import type { FormEvent, RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type Audience,
  type CalendarEventDetail,
  errorKind,
  EVENT_NOTE_MAX,
  EVENT_PLACE_MAX,
  SchoolEventKind,
  SectionId,
} from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  PHONE_FULL,
} from "@school-os/ui/components/dialog";
import { ErrorText } from "@school-os/ui/components/error-text";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { Reopenable, SaveProblem, useVersionedSave } from "@school-os/ui/components/save-problem";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";
import { gradeName } from "@school-os/ui/lib/format";
import { deviceStorage, readDraft, saveWithDraft, useDraftReceipt } from "@school-os/ui/lib/drafts";
import { cn } from "@school-os/ui/lib/utils";
import { addDays, eventTimes, isoDate, parseLocal } from "../dates.ts";
import { useFormats } from "../formats.ts";
import {
  useAddPersonalEvent,
  useCalendarEvents,
  useEventAudience,
  useLoadEvent,
  useSaveSchoolEvent,
  useSchoolSections,
  useUpdatePersonalEvent,
} from "../hooks.ts";
import { eventDraftKey, useEventDraft } from "./event-draft.ts";

/** In the order they are offered. */
const KINDS = ["event", "holiday", "trip", "meeting", "exam"] as const;
const WHO = ["school", "grade", "class", "me"] as const;
type Who = (typeof WHO)[number];
type Problem = "title" | "date" | "start" | "order" | "grade" | "class";

/** An ID this browser makes, so a save sent again is known. crypto.randomUUID needs HTTPS. */
const newEventId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

/** Choices that wrap, and are tall enough to press on a phone. */
const choices = "w-full flex-wrap";
const choice = "h-auto min-h-9 max-w-full py-1 whitespace-normal max-sm:min-h-11";

/**
 * The one "Add event" pop-up (issue 820). `day` is the day it was opened for, if it was opened for
 * one; `shared` whether the person may add events for others. `onClose` gets the saved day.
 */
export function AddEventDialog({
  open,
  day,
  defaultDay,
  shared,
  teacher,
  finalFocus,
  onClose,
}: {
  open: boolean;
  day?: Date | undefined;
  defaultDay: Date;
  shared: boolean;
  teacher: boolean;
  finalFocus: () => HTMLElement | null;
  onClose: (saved?: Date) => void;
}) {
  // A new form on each opening, from the draft as it is now, with no old error.
  const [openings, setOpenings] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpenings((n) => n + 1);
  }
  const title = useRef<HTMLInputElement>(null);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className={cn("flex flex-col wrap-anywhere *:shrink-0 sm:max-w-lg", PHONE_FULL)}
        initialFocus={() => title.current}
        finalFocus={finalFocus}
      >
        <EventForm
          key={openings}
          day={day}
          defaultDay={defaultDay}
          shared={shared}
          teacher={teacher}
          titleRef={title}
          onDone={onClose}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Changes an event inside its pop-up (issue 819). What was typed stays until saved or cancelled. */
export function ChangeEventForm({
  detail,
  onDone,
}: {
  detail: CalendarEventDetail;
  onDone: (saved?: Date) => void;
}) {
  return (
    <Reopenable current={detail} className="contents">
      {(opened, reopen) => (
        <EventForm
          detail={opened}
          reopen={reopen}
          defaultDay={parseLocal(opened.event.startsAt)}
          shared={!opened.event.ownerId}
          onDone={onDone}
        />
      )}
    </Reopenable>
  );
}

const focus = (el: HTMLElement | null) => el?.focus();

/** Keeps a focused field from hiding behind the footer while the footer stays in view. */
function clearOfFooter(footer: HTMLElement | null) {
  const box = footer?.closest<HTMLElement>('[data-slot="dialog-content"]');
  if (!footer || !box) return undefined;
  const fit = () => {
    const stays = getComputedStyle(footer).position === "sticky";
    box.style.scrollPaddingBottom = stays ? `${footer.offsetHeight}px` : "";
  };
  const watch = new ResizeObserver(fit);
  watch.observe(footer);
  watch.observe(box);
  // Focus alone leaves a field that is partly in view where it is, behind the footer.
  const show = ({ target }: FocusEvent) => {
    if (
      target instanceof HTMLElement &&
      !footer.contains(target) &&
      target.matches(":focus-visible")
    )
      target.scrollIntoView({ block: "nearest" });
  };
  box.addEventListener("focusin", show);
  return () => {
    box.removeEventListener("focusin", show);
    watch.disconnect();
    box.style.scrollPaddingBottom = "";
  };
}

/**
 * The footer stays while the fields scroll, but not at large text or in a short window, where it
 * would cover them.
 */
const stays =
  "-bottom-4 z-10 bg-muted [@media(min-height:32rem)]:[html:not([data-large-text])_&]:sticky";

function EventForm({
  detail,
  reopen = () => {},
  day,
  defaultDay,
  shared,
  teacher = false,
  titleRef,
  onDone,
}: {
  /** The event being changed; absent adds one. */
  detail?: CalendarEventDetail;
  reopen?: (theirs: CalendarEventDetail) => void;
  day?: Date | undefined;
  defaultDay: Date;
  shared: boolean;
  teacher?: boolean;
  titleRef?: RefObject<HTMLInputElement | null>;
  onDone: (saved?: Date) => void;
}) {
  const { t, i18n } = useTranslation();
  const fmt = useFormats();
  const event = detail?.event;
  const [draft, keep] = useEventDraft(event?.id);
  const start = (kept: ReturnType<typeof useEventDraft>[0]) => {
    const audience = event?.audience;
    const stored = event && !event.allDay ? event : undefined;
    const first = event?.startsAt.slice(0, 10);
    const last = event?.endsAt.slice(0, 10);
    // Opened for a day: the draft keeps its words, and moves there.
    const moved = day && kept && kept.startDate !== isoDate(day);
    const who: Who = !shared
      ? "me"
      : (kept?.who ?? (audience?.scope === "section" ? "class" : (audience?.scope ?? "school")));
    return {
      who,
      grade: kept?.grade ?? (audience?.scope === "grade" ? String(audience.gradeLevel) : ""),
      sectionId: kept?.sectionId ?? (audience?.scope === "section" ? audience.sectionId : ""),
      kind: SchoolEventKind.catch("event").parse(kept?.kind ?? event?.kind),
      title: kept?.title ?? event?.title ?? "",
      startDate: day ? isoDate(day) : (kept?.startDate ?? first ?? isoDate(defaultDay)),
      multiDay: !moved && (kept?.multiDay ?? first !== last),
      endDate: moved ? "" : (kept?.endDate ?? last ?? ""),
      startTime: kept?.startTime ?? stored?.startsAt.slice(11, 16) ?? "",
      endTime:
        kept?.endTime ??
        (stored && stored.endsAt !== stored.startsAt ? stored.endsAt.slice(11, 16) : ""),
      place: kept?.place ?? event?.place ?? "",
      note: kept?.note ?? event?.note ?? "",
      newId: kept?.newId ?? newEventId(),
    };
  };
  const [form, setForm] = useState(() => start(draft));
  const kept = (next: typeof form) => ({
    ...next,
    ...(event && { version: draft?.version ?? detail.version }),
  });
  const type = (change: Partial<typeof form>) => {
    const next = { ...form, ...change };
    setForm(next);
    keep(kept(next));
  };

  const personal = form.who === "me";
  const holiday = !personal && form.kind === "holiday";
  const audience: Audience | undefined =
    form.who === "school"
      ? { scope: "school" }
      : form.who === "grade" && form.grade !== ""
        ? { scope: "grade", gradeLevel: Number(form.grade) }
        : form.who === "class" && form.sectionId !== ""
          ? { scope: "section", sectionId: SectionId.parse(form.sectionId) }
          : undefined;
  const times = () =>
    eventTimes({
      allDay: holiday,
      startDate: form.startDate,
      startTime: form.startTime,
      endDate: form.multiDay ? form.endDate : "",
      endTime: form.endTime,
    });

  const sections = useSchoolSections(shared);
  const reaches = useEventAudience(shared ? audience : undefined);
  const validDay = /^\d{4}-\d{2}-\d{2}$/.test(form.startDate);
  const several = form.multiDay && form.endDate > form.startDate;
  // The server answers at most 100 days at once.
  const longest = validDay ? isoDate(addDays(parseLocal(form.startDate), 100)) : "";
  const lastDay = several ? (form.endDate < longest ? form.endDate : longest) : form.startDate;
  const sameDay = useCalendarEvents(form.startDate, lastDay, false, undefined, validDay);

  const grades = [...new Set(sections.data?.map((s) => s.gradeLevel))]
    .sort((a, b) => a - b)
    .map((g) => ({ value: String(g), label: gradeName(g) }));
  const classes = (sections.data ?? [])
    .toSorted((a, b) => a.gradeLevel - b.gradeLevel || a.courseName.localeCompare(b.courseName))
    .map((s) => ({ value: String(s.id), label: s.courseName }));
  // The edited event's own grade or class, named even while the classes load or if they fail.
  const own = event?.audience;
  if (own?.scope === "grade" && !grades.some((g) => g.value === String(own.gradeLevel)))
    grades.push({ value: String(own.gradeLevel), label: gradeName(own.gradeLevel) });
  if (own?.scope === "section" && !classes.some((c) => c.value === own.sectionId))
    classes.push({
      value: own.sectionId,
      label: detail?.section?.courseName ?? t("calendar.detail.class"),
    });

  const add = useAddPersonalEvent();
  const update = useUpdatePersonalEvent();
  const save = useSaveSchoolEvent();
  const load = useLoadEvent();
  const saving = add.isPending || update.isPending || save.isPending;
  const error = (personal ? (event ? update : add) : save).error;
  // A closed pop-up isn't closed again, or moved, by a late answer.
  const alive = useRef(true);
  const draftKey = eventDraftKey(event?.id);
  // Reopened while this was being saved, and left as it was: it is saved now, so it goes.
  useDraftReceipt(draftKey, () => (event ? onDone() : setForm(start(undefined))));
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const send = (version: string | undefined) => {
    const at = times();
    if (!at) return;
    const title = form.title.trim();
    const mine = {
      title,
      date: form.startDate,
      time: form.startTime || undefined,
      endDate: form.multiDay ? form.endDate : form.startDate,
      // Without one of its own, it ends when it starts.
      endTime: (form.startTime && (form.endTime || form.startTime)) || undefined,
    };
    const request = personal
      ? event
        ? () => update.mutateAsync({ ...mine, id: event.id, version })
        : () => add.mutateAsync({ ...mine, newId: form.newId })
      : audience &&
        (() =>
          save.mutateAsync({
            ...(event ? { id: event.id, version } : { newId: form.newId }),
            title,
            kind: form.kind,
            ...at,
            audience,
            // No school has no place.
            place: holiday ? "" : form.place.trim(),
            note: form.note.trim(),
          }));
    if (!request) return;
    // Drops the draft only if nothing was typed since it was sent, even after the pop-up closed.
    void saveWithDraft({ [draftKey]: readDraft(deviceStorage(), draftKey) }, request).then(
      () => {
        if (alive.current) onDone(parseLocal(at.startsAt));
        else toast.add({ title: t("calendar.form.savedLate", { title }), type: "success" });
      },
      (failure: unknown) => {
        // Saved once and deleted since: saving again is then a new event.
        if (errorKind(failure) === "deletedSince") {
          const newId = newEventId();
          keep((saved) => saved && { ...saved, newId });
          setForm((now) => ({ ...now, newId }));
        }
        if (!alive.current)
          toast.add({ title: t("calendar.form.failedLate", { title }), type: "error" });
      },
    );
  };

  const versioned = useVersionedSave({
    opened: detail?.version,
    ...(event &&
      draft && { kept: [draft.version, (version: string) => keep({ ...draft, version })] }),
    isNew: !event,
    error,
    saving,
    load: async () => (event ? load({ id: event.id }) : null),
    reopen: (theirs) => {
      keep(undefined);
      save.reset();
      update.reset();
      reopen(theirs);
    },
    send,
  });

  const [problem, setProblem] = useState<{ field: Problem }>();
  const formElement = useRef<HTMLFormElement>(null);
  // The Save button is below what's wrong, so the person is taken there.
  useEffect(() => {
    if (problem) formElement.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [problem]);
  const wrong = (field: Problem) => (problem?.field === field ? true : undefined);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const field: Problem | undefined =
      form.who === "grade" && !audience
        ? "grade"
        : form.who === "class" && !audience
          ? "class"
          : !form.title.trim()
            ? "title"
            : !form.startDate || (form.multiDay && !form.endDate)
              ? "date"
              : !holiday && form.endTime && !form.startTime
                ? "start"
                : !times()
                  ? "order"
                  : undefined;
    setProblem(field && { field });
    if (field) return;
    // Kept before it is sent, so sending it again after a lost answer sends the same ID.
    keep(kept(form));
    versioned.save();
  }

  // What is already on that day, as this person sees it. A hint: it never stops a save.
  // Not loaded, or failed: no hint, never an "empty day".
  const also = sameDay.isPlaceholderData
    ? undefined
    : sameDay.data?.filter((e) => e.id !== event?.id && e.kind !== "due");
  // A meeting that repeats is named once.
  const names = [...new Set(also?.map((e) => e.title))];
  const shown = names.slice(0, 3);
  // Each name keeps its own direction inside the sentence.
  const isolated = (name: string) => `\u2068${name}\u2069`;
  const count = reaches.data?.students;
  const counted = count === undefined ? "NoCount" : "";
  const values = count === undefined ? {} : { count };
  const sees = personal
    ? t("calendar.form.sees.me")
    : form.who === "grade"
      ? audience
        ? t(`calendar.form.sees.grade${counted}`, {
            ...values,
            grade: isolated(gradeName(Number(form.grade))),
          })
        : t("calendar.form.sees.chooseGrade")
      : form.who === "class"
        ? audience
          ? t(`calendar.form.sees.class${counted}`, {
              ...values,
              name: isolated(classes.find((c) => c.value === form.sectionId)?.label ?? ""),
            })
          : t("calendar.form.sees.chooseClass")
        : [
            t(`calendar.form.sees.school${counted}`, values),
            reaches.data
              ? reaches.data.public && t("calendar.form.sees.public")
              : t("calendar.form.sees.publicUnknown"),
          ]
            .filter(Boolean)
            .join(" ");

  const dateProblem = wrong("date");
  return (
    <form ref={formElement} onSubmit={submit} noValidate className="contents">
      <DialogHeader className="pe-8">
        <DialogTitle>
          {t(event ? "calendar.popup.changeTitle" : "calendar.form.addTitle")}
        </DialogTitle>
        <DialogDescription>
          {t(
            !shared
              ? teacher && !event
                ? "calendar.form.introTeacher"
                : "calendar.form.introOwn"
              : "calendar.form.introShared",
          )}
        </DialogDescription>
      </DialogHeader>
      <FieldGroup inert={versioned.loading}>
        {shared && (
          <FieldSet className="gap-2">
            <FieldLegend variant="label">{t("calendar.form.who")}</FieldLegend>
            <ToggleGroup
              aria-label={t("calendar.form.who")}
              variant="outline"
              className={choices}
              value={[form.who]}
              onValueChange={(v: unknown[]) => {
                const next = WHO.find((w) => w === v[0]);
                if (next) type({ who: next });
              }}
            >
              {/* A shared event stays shared: "Only me" would hide it from everyone. */}
              {WHO.filter((w) => !event || w !== "me").map((w) => (
                <ToggleGroupItem key={w} value={w} className={choice}>
                  {t(`calendar.form.${w}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {form.who === "grade" && (
              <Field>
                <FieldLabel htmlFor="event-grade">{t("calendar.form.whichGrade")}</FieldLabel>
                <Select
                  items={grades}
                  value={form.grade || null}
                  onValueChange={(v) => type({ grade: typeof v === "string" ? v : "" })}
                >
                  <SelectTrigger
                    id="event-grade"
                    className="w-full"
                    aria-invalid={wrong("grade")}
                    disabled={sections.isPending}
                  >
                    <SelectValue placeholder={t("calendar.form.chooseGrade")} />
                  </SelectTrigger>
                  <SelectContent>
                    {grades.map((g) => (
                      <SelectItem key={g.value} value={g.value}>
                        {g.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {wrong("grade") && <ErrorText>{t("calendar.form.needGrade")}</ErrorText>}
              </Field>
            )}
            {form.who === "class" && (
              <Field>
                <FieldLabel htmlFor="event-class">{t("calendar.form.whichClass")}</FieldLabel>
                <Select
                  items={classes}
                  value={form.sectionId || null}
                  onValueChange={(v) => type({ sectionId: typeof v === "string" ? v : "" })}
                >
                  <SelectTrigger
                    id="event-class"
                    className="w-full"
                    aria-invalid={wrong("class")}
                    disabled={sections.isPending}
                  >
                    <SelectValue placeholder={t("calendar.form.chooseClass")} />
                  </SelectTrigger>
                  <SelectContent>
                    {classes.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        <bdi>{c.label}</bdi>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {wrong("class") && <ErrorText>{t("calendar.form.needClass")}</ErrorText>}
              </Field>
            )}
            {sections.isError && <ErrorText>{t("calendar.form.classesFailed")}</ErrorText>}
          </FieldSet>
        )}
        {!personal && (
          <FieldSet className="gap-2">
            <FieldLegend variant="label">{t("calendar.form.what")}</FieldLegend>
            <ToggleGroup
              aria-label={t("calendar.form.what")}
              variant="outline"
              className={choices}
              value={[form.kind]}
              onValueChange={(v: unknown[]) => {
                const next = KINDS.find((k) => k === v[0]);
                if (next) type({ kind: next });
              }}
            >
              {KINDS.map((k) => (
                <ToggleGroupItem key={k} value={k} className={choice}>
                  {t(`calendar.kind.${k}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </FieldSet>
        )}
        <Field>
          <FieldLabel htmlFor="event-title">{t("calendar.form.name")}</FieldLabel>
          <Input
            id="event-title"
            ref={event ? focus : titleRef}
            required
            dir="auto"
            maxLength={200}
            autoComplete="off"
            value={form.title}
            onChange={(e) => type({ title: e.target.value })}
            aria-invalid={wrong("title")}
          />
          {wrong("title") && <ErrorText>{t("calendar.form.needTitle")}</ErrorText>}
        </Field>
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-3 large-text:grid-cols-1">
            <Field>
              <FieldLabel htmlFor="event-date">
                {t(form.multiDay ? "calendar.form.firstDay" : "calendar.form.day")}
              </FieldLabel>
              <Input
                id="event-date"
                type="date"
                required
                value={form.startDate}
                onChange={(e) => type({ startDate: e.target.value })}
                aria-invalid={(dateProblem && !form.startDate) || undefined}
              />
            </Field>
            {form.multiDay && (
              <Field>
                <FieldLabel htmlFor="event-last-day">{t("calendar.form.lastDay")}</FieldLabel>
                <Input
                  id="event-last-day"
                  type="date"
                  required
                  min={form.startDate}
                  value={form.endDate}
                  onChange={(e) => type({ endDate: e.target.value })}
                  aria-invalid={(dateProblem && !form.endDate) || wrong("order")}
                />
              </Field>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            className="h-auto min-h-8 self-start px-1 whitespace-normal text-primary max-sm:min-h-11"
            onClick={() => type({ multiDay: !form.multiDay, endDate: "" })}
          >
            {t(form.multiDay ? "calendar.form.oneDay" : "calendar.form.moreDays")}
          </Button>
          {!holiday && (
            <div className="grid grid-cols-2 gap-3 large-text:grid-cols-1">
              <Field>
                <FieldLabel htmlFor="event-time">{t("calendar.form.startTime")}</FieldLabel>
                <Input
                  id="event-time"
                  type="time"
                  value={form.startTime}
                  onChange={(e) => type({ startTime: e.target.value })}
                  aria-invalid={wrong("start")}
                />
                {wrong("start") && <ErrorText>{t("calendar.form.needStartTime")}</ErrorText>}
              </Field>
              <Field>
                <FieldLabel htmlFor="event-end-time">{t("calendar.form.endTime")}</FieldLabel>
                <Input
                  id="event-end-time"
                  type="time"
                  value={form.endTime}
                  onChange={(e) => type({ endTime: e.target.value })}
                  aria-invalid={wrong("order")}
                />
              </Field>
            </div>
          )}
          {dateProblem && <ErrorText>{t("calendar.form.needDate")}</ErrorText>}
          {wrong("order") && <ErrorText>{t("calendar.form.endBeforeStart")}</ErrorText>}
        </div>
        {!personal && !holiday && (
          <Field>
            <FieldLabel htmlFor="event-place">{t("calendar.form.place")}</FieldLabel>
            <Input
              id="event-place"
              dir="auto"
              maxLength={EVENT_PLACE_MAX}
              autoComplete="off"
              value={form.place}
              onChange={(e) => type({ place: e.target.value })}
            />
          </Field>
        )}
        {!personal && (
          <Field>
            <FieldLabel htmlFor="event-note">{t("calendar.form.note")}</FieldLabel>
            <Textarea
              id="event-note"
              dir="auto"
              maxLength={EVENT_NOTE_MAX}
              value={form.note}
              onChange={(e) => type({ note: e.target.value })}
            />
          </Field>
        )}
        {holiday && (
          <p className="font-medium">
            {t(
              form.who === "school"
                ? "calendar.form.attendanceOff"
                : "calendar.form.attendanceStays",
            )}
          </p>
        )}
        {/* Two lines are held for it, so a short one moves nothing when it arrives. */}
        <p className="min-h-[2lh] text-muted-foreground">
          {names.length > 0 &&
            t(several ? "calendar.form.alsoDays" : "calendar.form.also", {
              day: validDay ? fmt.day.format(parseLocal(form.startDate)) : "",
              names: new Intl.ListFormat(i18n.language).format([
                ...shown.map(isolated),
                ...(names.length > shown.length
                  ? [t("calendar.form.alsoMore", { count: names.length - shown.length })]
                  : []),
              ]),
            })}
        </p>
      </FieldGroup>
      <SaveProblem of={versioned} refused={t(`errors.${errorKind(error)}`)} resendSafe />
      {/* Buttons wrap, and their words too: they don't fit one line in every language or size. */}
      <DialogFooter
        ref={clearOfFooter}
        className={cn(
          stays,
          "flex-row flex-wrap justify-end max-sm:[&>button]:min-h-11 max-sm:[&>button]:flex-1 [&>button]:h-auto [&>button]:min-h-8 [&>button]:py-1 [&>button]:whitespace-normal",
        )}
      >
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            keep(undefined);
            onDone();
          }}
        >
          {t("calendar.form.cancel")}
        </Button>
        <Button type="submit" aria-describedby="event-sees" disabled={saving || versioned.blocked}>
          {saving
            ? t("calendar.form.saving")
            : t(event ? "calendar.popup.save" : "calendar.form.add")}
        </Button>
        {/* Read after the button that names it, shown above the buttons. */}
        <output id="event-sees" className="order-first min-h-[2lh] basis-full font-medium">
          {sees}
        </output>
      </DialogFooter>
    </form>
  );
}
