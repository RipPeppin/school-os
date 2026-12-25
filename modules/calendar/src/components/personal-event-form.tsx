import type { FormEvent } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { errorKind, type CalendarEventDetail } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { Reopenable, SaveProblem, useVersionedSave } from "@school-os/ui/components/save-problem";
import { useLoadEvent, useUpdatePersonalEvent } from "../hooks.ts";
import { parseLocal } from "../dates.ts";
import { useEventDraft } from "./event-draft.ts";

const focus = (el: HTMLElement | null) => el?.focus();

/** Changes the person's own event inside the pop-up. What was typed stays until saved or cancelled. */
export function PersonalEventForm({
  detail,
  onDone,
}: {
  detail: CalendarEventDetail;
  onDone: (saved?: Date) => void;
}) {
  return (
    <Reopenable current={detail} className="contents">
      {(opened, reopen) => <Fields detail={opened} reopen={reopen} onDone={onDone} />}
    </Reopenable>
  );
}

function Fields({
  detail,
  reopen,
  onDone,
}: {
  detail: CalendarEventDetail;
  reopen: (theirs: CalendarEventDetail) => void;
  onDone: (saved?: Date) => void;
}) {
  const { t } = useTranslation();
  const { event } = detail;
  const update = useUpdatePersonalEvent();
  const load = useLoadEvent();
  const [draft, keep] = useEventDraft(event.id);
  const [noTitle, setNoTitle] = useState(false);
  const start = {
    title: draft?.title ?? event.title,
    date: draft?.startDate ?? event.startsAt.slice(0, 10),
    time: draft?.startTime ?? (event.allDay ? "" : event.startsAt.slice(11, 16)),
  };
  const [form, setForm] = useState(start);
  const type = (change: Partial<typeof form>) => {
    const next = { ...form, ...change };
    setForm(next);
    keep({
      title: next.title,
      startDate: next.date,
      startTime: next.time,
      version: draft?.version ?? detail.version,
    });
  };
  const versioned = useVersionedSave({
    opened: detail.version,
    ...(draft && { kept: [draft.version, (version: string) => keep({ ...draft, version })] }),
    error: update.error,
    saving: update.isPending,
    load: () => load({ id: event.id }),
    reopen: (theirs) => {
      keep(undefined);
      update.reset();
      reopen(theirs);
    },
    send: (version) =>
      update.mutate(
        {
          id: event.id,
          title: form.title.trim(),
          date: form.date,
          time: form.time || undefined,
          version,
        },
        {
          onSuccess: () => {
            keep(undefined);
            onDone(parseLocal(form.date));
          },
        },
      ),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    // `required` lets a title of only spaces through.
    setNoTitle(!form.title.trim());
    if (form.title.trim() && form.date) versioned.save();
  }

  return (
    <form onSubmit={submit} className="contents">
      <DialogHeader>
        <DialogTitle>{t("calendar.popup.changeTitle")}</DialogTitle>
        <DialogDescription>{t("calendar.newEvent.description")}</DialogDescription>
      </DialogHeader>
      <FieldGroup inert={versioned.loading}>
        <Field>
          <FieldLabel htmlFor="own-event-title">{t("calendar.newEvent.name")}</FieldLabel>
          <Input
            id="own-event-title"
            ref={focus}
            required
            maxLength={200}
            autoComplete="off"
            value={form.title}
            onChange={(e) => type({ title: e.target.value })}
            aria-invalid={noTitle || undefined}
          />
          {noTitle && <ErrorText>{t("calendar.newEvent.needTitle")}</ErrorText>}
        </Field>
        <div className="grid grid-cols-2 gap-3 large-text:grid-cols-1">
          <Field>
            <FieldLabel htmlFor="own-event-date">{t("calendar.newEvent.date")}</FieldLabel>
            <Input
              id="own-event-date"
              type="date"
              required
              value={form.date}
              onChange={(e) => type({ date: e.target.value })}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="own-event-time">{t("calendar.newEvent.time")}</FieldLabel>
            <Input
              id="own-event-time"
              type="time"
              value={form.time}
              onChange={(e) => type({ time: e.target.value })}
            />
          </Field>
        </div>
      </FieldGroup>
      <SaveProblem of={versioned} refused={t(`errors.${errorKind(update.error)}`)} />
      <DialogFooter className="max-sm:[&>button]:min-h-11">
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            keep(undefined);
            onDone();
          }}
        >
          {t("calendar.newEvent.cancel")}
        </Button>
        <Button type="submit" disabled={update.isPending || versioned.blocked}>
          {update.isPending ? t("calendar.newEvent.saving") : t("calendar.popup.save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
