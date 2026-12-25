import { useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  type Audience,
  type CalendarEventDetail,
  errorKind,
  SchoolEventKind,
  SectionId,
} from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { Reopenable, SaveProblem, useVersionedSave } from "@school-os/ui/components/save-problem";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { gradeName } from "@school-os/ui/lib/format";
import { eventTimes, isoDate, parseLocal } from "../dates.ts";
import { useLoadEvent, useSaveSchoolEvent, useSchoolSections } from "../hooks.ts";
import { useEventDraft } from "./event-draft.ts";

const focus = (el: HTMLElement | null) => el?.focus();

/** "school", "grade-7" or "section-<id>": one Select value per audience. */
const audienceValue = (a: Audience) =>
  a.scope === "school"
    ? "school"
    : a.scope === "grade"
      ? `grade-${a.gradeLevel}`
      : `section-${a.sectionId}`;

function audienceOf(value: string): Audience {
  if (value.startsWith("grade-")) return { scope: "grade", gradeLevel: Number(value.slice(6)) };
  if (value.startsWith("section-"))
    return { scope: "section", sectionId: SectionId.parse(value.slice(8)) };
  return { scope: "school" };
}

/** Add a shared event for the school, a grade or a class (issue 360). `onClose` gets the saved day. */
export function SchoolEventDialog({
  open,
  defaultDay,
  onClose,
}: {
  open: boolean;
  defaultDay: Date;
  onClose: (saved?: Date) => void;
}) {
  // A new form on each opening, so it starts blank, with no old error.
  const [openings, setOpenings] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpenings((n) => n + 1);
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <Form key={openings} defaultDay={defaultDay} onDone={onClose} />
      </DialogContent>
    </Dialog>
  );
}

/** Changes a shared event inside its pop-up (issue 819). What was typed stays until saved or cancelled. */
export function SchoolEventForm({
  detail,
  onDone,
}: {
  detail: CalendarEventDetail;
  onDone: (saved?: Date) => void;
}) {
  return (
    <Reopenable current={detail} className="contents">
      {(opened, reopen) => (
        <Form
          detail={opened}
          reopen={reopen}
          defaultDay={parseLocal(opened.event.startsAt)}
          onDone={onDone}
        />
      )}
    </Reopenable>
  );
}

function Form({
  detail,
  reopen = () => {},
  defaultDay,
  onDone,
}: {
  /** The event being changed; absent adds one. */
  detail?: CalendarEventDetail;
  reopen?: (theirs: CalendarEventDetail) => void;
  defaultDay: Date;
  onDone: (saved?: Date) => void;
}) {
  const { t } = useTranslation();
  const save = useSaveSchoolEvent();
  const load = useLoadEvent();
  const sections = useSchoolSections(true);
  const event = detail?.event;
  const [draft, keep] = useEventDraft(event?.id ?? "new");
  const day = isoDate(defaultDay);
  const time = (at: string | undefined) => (at && !event?.allDay ? at.slice(11, 16) : "");
  const [form, setForm] = useState(() => {
    // Only a change is kept: a new event's form starts blank.
    const kept = event ? draft : undefined;
    return {
      title: kept?.title ?? event?.title ?? "",
      kind: SchoolEventKind.catch("event").parse(kept?.kind ?? event?.kind),
      audience: kept?.audience ?? (event ? audienceValue(event.audience) : "school"),
      allDay: kept?.allDay ?? event?.allDay ?? false,
      startDate: kept?.startDate ?? event?.startsAt.slice(0, 10) ?? day,
      endDate: kept?.endDate ?? event?.endsAt.slice(0, 10) ?? day,
      startTime: kept?.startTime ?? time(event?.startsAt),
      endTime: kept?.endTime ?? time(event?.endsAt),
    };
  });
  const type = (change: Partial<typeof form>) => {
    const next = { ...form, ...change };
    setForm(next);
    if (event) keep({ ...next, version: draft?.version ?? detail?.version });
  };
  const [error, setError] = useState<"title" | "order" | null>(null);

  const grades = [...new Set(sections.data?.map((s) => s.gradeLevel))].sort((a, b) => a - b);
  const classes = (sections.data ?? []).toSorted(
    (a, b) => a.gradeLevel - b.gradeLevel || a.courseName.localeCompare(b.courseName),
  );
  const kinds = SchoolEventKind.options.map((k) => ({ value: k, label: t(`calendar.kind.${k}`) }));
  const audiences = [
    { value: "school", label: t("calendar.schoolEvent.wholeSchool") },
    ...grades.map((g) => ({ value: `grade-${g}`, label: gradeName(g) })),
    ...classes.map((s) => ({ value: `section-${s.id}`, label: s.courseName })),
  ];
  // The edited event's own audience, named even while the classes load or if they fail.
  const own = event?.audience;
  if (own && !audiences.some((a) => a.value === audienceValue(own)))
    audiences.push({
      value: audienceValue(own),
      label:
        own.scope === "grade"
          ? gradeName(own.gradeLevel)
          : (detail?.section?.courseName ?? t("calendar.detail.class")),
    });

  const times = () => eventTimes(form);
  const versioned = useVersionedSave({
    opened: detail?.version,
    ...(event &&
      draft && { kept: [draft.version, (version: string) => keep({ ...draft, version })] }),
    isNew: !event,
    error: save.error,
    saving: save.isPending,
    load: async () => (event ? load({ id: event.id }) : null),
    reopen: (theirs) => {
      keep(undefined);
      save.reset();
      reopen(theirs);
    },
    send: (version) => {
      const at = times();
      if (!at) return;
      save.mutate(
        {
          ...(event && { id: event.id, version }),
          title: form.title.trim(),
          kind: form.kind,
          ...at,
          audience: audienceOf(form.audience),
        },
        {
          onSuccess: () => {
            if (event) keep(undefined);
            onDone(parseLocal(at.startsAt));
          },
        },
      );
    },
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const problem = !form.title.trim() ? "title" : !times() ? "order" : null;
    setError(problem);
    if (!problem) versioned.save();
  }

  return (
    <form onSubmit={submit} noValidate className="contents">
      <DialogHeader>
        <DialogTitle>
          {event ? t("calendar.popup.changeTitle") : t("calendar.schoolEvent.addTitle")}
        </DialogTitle>
        <DialogDescription>{t("calendar.schoolEvent.description")}</DialogDescription>
      </DialogHeader>
      <FieldGroup inert={versioned.loading}>
        <Field>
          <FieldLabel htmlFor="school-event-title">{t("calendar.newEvent.name")}</FieldLabel>
          <Input
            id="school-event-title"
            ref={event ? focus : null}
            required
            maxLength={200}
            autoComplete="off"
            value={form.title}
            onChange={(e) => type({ title: e.target.value })}
            aria-invalid={error === "title" || undefined}
          />
          {error === "title" && <ErrorText>{t("calendar.newEvent.needTitle")}</ErrorText>}
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="school-event-kind">{t("calendar.schoolEvent.kind")}</FieldLabel>
            <Select
              items={kinds}
              value={form.kind}
              onValueChange={(v) => type({ kind: SchoolEventKind.catch("event").parse(v) })}
            >
              <SelectTrigger id="school-event-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {kinds.map((k) => (
                  <SelectItem key={k.value} value={k.value}>
                    {k.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="school-event-audience">
              {t("calendar.schoolEvent.audience")}
            </FieldLabel>
            <Select
              items={audiences}
              value={form.audience}
              onValueChange={(v) => type({ audience: typeof v === "string" ? v : "school" })}
            >
              <SelectTrigger
                id="school-event-audience"
                className="w-full"
                disabled={sections.isPending}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {audiences.map((a) => (
                  <SelectItem key={a.value} value={a.value}>
                    <bdi>{a.label}</bdi>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={form.allDay} onCheckedChange={(allDay) => type({ allDay })} />
          {t("calendar.allDay")}
        </label>
        <div className="grid grid-cols-2 gap-3 large-text:grid-cols-1">
          <Field>
            <FieldLabel htmlFor="school-event-start">{t("calendar.schoolEvent.starts")}</FieldLabel>
            <Input
              id="school-event-start"
              type="date"
              required
              value={form.startDate}
              onChange={(e) => type({ startDate: e.target.value })}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="school-event-end">{t("calendar.schoolEvent.ends")}</FieldLabel>
            <Input
              id="school-event-end"
              type="date"
              value={form.endDate}
              onChange={(e) => type({ endDate: e.target.value })}
              aria-invalid={error === "order" || undefined}
            />
          </Field>
          {!form.allDay && (
            <>
              <Field>
                <FieldLabel htmlFor="school-event-start-time">
                  {t("calendar.schoolEvent.startTime")}
                </FieldLabel>
                <Input
                  id="school-event-start-time"
                  type="time"
                  value={form.startTime}
                  onChange={(e) => type({ startTime: e.target.value })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="school-event-end-time">
                  {t("calendar.schoolEvent.endTime")}
                </FieldLabel>
                <Input
                  id="school-event-end-time"
                  type="time"
                  value={form.endTime}
                  onChange={(e) => type({ endTime: e.target.value })}
                  aria-invalid={error === "order" || undefined}
                />
              </Field>
            </>
          )}
        </div>
        {error === "order" && <ErrorText>{t("calendar.schoolEvent.endBeforeStart")}</ErrorText>}
        {sections.isError && <ErrorText>{t("calendar.schoolEvent.classesFailed")}</ErrorText>}
      </FieldGroup>
      <SaveProblem
        of={versioned}
        refused={event ? t(`errors.${errorKind(save.error)}`) : t("calendar.newEvent.failed")}
      />
      <DialogFooter className="max-sm:[&>button]:min-h-11">
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            if (event) keep(undefined);
            onDone();
          }}
        >
          {t("calendar.newEvent.cancel")}
        </Button>
        <Button type="submit" disabled={save.isPending || versioned.blocked}>
          {save.isPending
            ? t("calendar.newEvent.saving")
            : t(event ? "calendar.popup.save" : "calendar.newEvent.save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
