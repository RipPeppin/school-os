import { useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { CalendarEvent } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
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
import type { Cal } from "../calendar-model.ts";
import { isoDate, parseLocal } from "../dates.ts";
import type { Formats } from "../formats.ts";
import { useAddPersonalEvent } from "../hooks.ts";
import { EventList } from "./calendar-views.tsx";

/** Every event on one day, opened from a month cell. */
export function DayDialog({
  day,
  events,
  calOf,
  fmt,
  onClose,
  onSelect,
  onOpenOtherTeachers,
}: {
  day: Date | null;
  events: CalendarEvent[];
  calOf: (e: CalendarEvent) => Cal;
  fmt: Formats;
  onClose: () => void;
  onSelect: (e: CalendarEvent) => void;
  onOpenOtherTeachers: (events: CalendarEvent[]) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={day !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{day ? fmt.day.format(day) : ""}</DialogTitle>
        </DialogHeader>
        {events.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("calendar.nothingOnDay")}</p>
        ) : (
          <EventList
            events={events}
            calOf={calOf}
            fmt={fmt}
            onSelect={onSelect}
            onOpenOtherTeachers={onOpenOtherTeachers}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The events represented by one compact other-teachers entry. */
export function OtherTeachersDialog({
  events,
  calOf,
  fmt,
  onClose,
  onSelect,
}: {
  events: CalendarEvent[] | null;
  calOf: (e: CalendarEvent) => Cal;
  fmt: Formats;
  onClose: () => void;
  onSelect: (e: CalendarEvent) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={events !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("calendar.calendars.otherTeachers")}</DialogTitle>
          <DialogDescription>
            {t("calendar.otherTeachersSummary", { count: events?.length ?? 0 })}
          </DialogDescription>
        </DialogHeader>
        {events && <EventList events={events} calOf={calOf} fmt={fmt} onSelect={onSelect} />}
      </DialogContent>
    </Dialog>
  );
}

/** A personal event: a title, a date and an optional time. `onClose` gets the saved day. */
export function AddEventDialog({
  open,
  defaultDay,
  onClose,
}: {
  open: boolean;
  defaultDay: Date;
  onClose: (saved?: Date) => void;
}) {
  const { t } = useTranslation();
  const add = useAddPersonalEvent();
  const [noTitle, setNoTitle] = useState(false);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (add.isPending) return;
    const form = new FormData(e.currentTarget);
    const get = (key: string) => {
      const v = form.get(key);
      return typeof v === "string" ? v : "";
    };
    // `required` lets a title of only spaces through.
    const title = get("title").trim();
    setNoTitle(!title);
    if (!title) return;
    const date = get("date");
    add.mutate(
      { title, date, time: get("time") || undefined },
      { onSuccess: () => onClose(parseLocal(date)) },
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
        add.reset();
        setNoTitle(false);
      }}
    >
      <DialogContent>
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>{t("calendar.newEvent.title")}</DialogTitle>
            <DialogDescription>{t("calendar.newEvent.description")}</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="event-title">{t("calendar.newEvent.name")}</FieldLabel>
              <Input
                id="event-title"
                name="title"
                required
                maxLength={200}
                autoComplete="off"
                aria-invalid={noTitle || undefined}
              />
              {noTitle && <ErrorText>{t("calendar.newEvent.needTitle")}</ErrorText>}
            </Field>
            <div className="grid grid-cols-2 gap-3 large-text:grid-cols-1">
              <Field>
                <FieldLabel htmlFor="event-date">{t("calendar.newEvent.date")}</FieldLabel>
                <Input
                  id="event-date"
                  name="date"
                  type="date"
                  required
                  defaultValue={isoDate(defaultDay)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="event-time">{t("calendar.newEvent.time")}</FieldLabel>
                <Input id="event-time" name="time" type="time" />
              </Field>
            </div>
            {add.isError && <ErrorText>{t("calendar.newEvent.failed")}</ErrorText>}
          </FieldGroup>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" type="button" />}>
              {t("calendar.newEvent.cancel")}
            </DialogClose>
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? t("calendar.newEvent.saving") : t("calendar.newEvent.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
