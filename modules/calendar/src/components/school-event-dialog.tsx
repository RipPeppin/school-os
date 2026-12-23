import { useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { type Audience, type CalendarEvent, SchoolEventKind, SectionId } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { gradeName } from "@school-os/ui/lib/format";
import { eventTimes, isoDate, parseLocal } from "../dates.ts";
import { useSchoolEventChange, useSchoolSections } from "../hooks.ts";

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

/**
 * Add or change a shared event for the school, a grade or a class (issue 360). `event` set edits it
 * and offers delete; `onClose` gets the saved day.
 */
export function SchoolEventDialog({
  open,
  event,
  defaultDay,
  onClose,
}: {
  open: boolean;
  event: CalendarEvent | null;
  defaultDay: Date;
  onClose: (saved?: Date) => void;
}) {
  // A new form on each opening, so it starts from the event, or blank, with no old error.
  const [openings, setOpenings] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpenings((n) => n + 1);
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <SchoolEventForm key={openings} event={event} defaultDay={defaultDay} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function SchoolEventForm({
  event,
  defaultDay,
  onClose,
}: {
  event: CalendarEvent | null;
  defaultDay: Date;
  onClose: (saved?: Date) => void;
}) {
  const { t } = useTranslation();
  const { save, remove } = useSchoolEventChange();
  const sections = useSchoolSections(true);
  const [kind, setKind] = useState(() => SchoolEventKind.catch("event").parse(event?.kind));
  const [audience, setAudience] = useState(() =>
    event ? audienceValue(event.audience) : "school",
  );
  const [allDay, setAllDay] = useState(event?.allDay ?? false);
  const [error, setError] = useState<"title" | "order" | null>(null);
  const [confirming, setConfirming] = useState(false);

  const day = isoDate(defaultDay);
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
      label: own.scope === "grade" ? gradeName(own.gradeLevel) : t("calendar.detail.class"),
    });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (save.isPending) return;
    const form = new FormData(e.currentTarget);
    const get = (key: string) => {
      const v = form.get(key);
      return typeof v === "string" ? v : "";
    };
    const title = get("title").trim();
    const times = eventTimes({
      allDay,
      startDate: get("startDate"),
      startTime: get("startTime"),
      endDate: get("endDate"),
      endTime: get("endTime"),
    });
    const problem = !title ? "title" : !times ? "order" : null;
    setError(problem);
    if (problem || !times) return;
    save.mutate(
      {
        ...(event && { id: event.id }),
        title,
        kind,
        ...times,
        audience: audienceOf(audience),
      },
      { onSuccess: () => onClose(parseLocal(times.startsAt)) },
    );
  }

  const time = (at: string | undefined) => (at && !event?.allDay ? at.slice(11, 16) : "");
  return (
    <form onSubmit={submit} noValidate className="contents">
      <DialogHeader>
        <DialogTitle>
          {event ? t("calendar.schoolEvent.editTitle") : t("calendar.schoolEvent.addTitle")}
        </DialogTitle>
        <DialogDescription>{t("calendar.schoolEvent.description")}</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="school-event-title">{t("calendar.newEvent.name")}</FieldLabel>
          <Input
            id="school-event-title"
            name="title"
            required
            maxLength={200}
            autoComplete="off"
            defaultValue={event?.title ?? ""}
            aria-invalid={error === "title" || undefined}
          />
          {error === "title" && <ErrorText>{t("calendar.newEvent.needTitle")}</ErrorText>}
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="school-event-kind">{t("calendar.schoolEvent.kind")}</FieldLabel>
            <Select
              items={kinds}
              value={kind}
              onValueChange={(v) => setKind(SchoolEventKind.catch("event").parse(v))}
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
              value={audience}
              onValueChange={(v) => setAudience(typeof v === "string" ? v : "school")}
            >
              <SelectTrigger id="school-event-audience" className="w-full">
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
          <Checkbox checked={allDay} onCheckedChange={(on) => setAllDay(on)} />
          {t("calendar.allDay")}
        </label>
        <div className="grid grid-cols-2 gap-3 large-text:grid-cols-1">
          <Field>
            <FieldLabel htmlFor="school-event-start">{t("calendar.schoolEvent.starts")}</FieldLabel>
            <Input
              id="school-event-start"
              name="startDate"
              type="date"
              required
              defaultValue={event?.startsAt.slice(0, 10) ?? day}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="school-event-end">{t("calendar.schoolEvent.ends")}</FieldLabel>
            <Input
              id="school-event-end"
              name="endDate"
              type="date"
              defaultValue={event?.endsAt.slice(0, 10) ?? day}
              aria-invalid={error === "order" || undefined}
            />
          </Field>
          {!allDay && (
            <>
              <Field>
                <FieldLabel htmlFor="school-event-start-time">
                  {t("calendar.schoolEvent.startTime")}
                </FieldLabel>
                <Input
                  id="school-event-start-time"
                  name="startTime"
                  type="time"
                  defaultValue={time(event?.startsAt)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="school-event-end-time">
                  {t("calendar.schoolEvent.endTime")}
                </FieldLabel>
                <Input
                  id="school-event-end-time"
                  name="endTime"
                  type="time"
                  defaultValue={time(event?.endsAt)}
                  aria-invalid={error === "order" || undefined}
                />
              </Field>
            </>
          )}
        </div>
        {error === "order" && <ErrorText>{t("calendar.schoolEvent.endBeforeStart")}</ErrorText>}
        {save.isError && <ErrorText>{t("calendar.newEvent.failed")}</ErrorText>}
        {remove.isError && <ErrorText>{t("calendar.schoolEvent.deleteFailed")}</ErrorText>}
        {sections.isError && <ErrorText>{t("calendar.schoolEvent.classesFailed")}</ErrorText>}
      </FieldGroup>
      {event && confirming && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          <span className="me-auto">{t("calendar.schoolEvent.confirmDelete")}</span>
          <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
            {t("calendar.newEvent.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate({ id: event.id }, { onSuccess: () => onClose() })}
          >
            {t("calendar.schoolEvent.deleteYes")}
          </Button>
        </div>
      )}
      <DialogFooter>
        {event && !confirming && (
          <Button
            type="button"
            variant="ghost"
            className="sm:me-auto"
            onClick={() => setConfirming(true)}
          >
            {t("calendar.schoolEvent.delete")}
          </Button>
        )}
        <DialogClose render={<Button variant="ghost" type="button" />}>
          {t("calendar.newEvent.cancel")}
        </DialogClose>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? t("calendar.newEvent.saving") : t("calendar.newEvent.save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
