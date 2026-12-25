import { Link } from "@tanstack/react-router";
import { PencilIcon, SmartphoneIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CONFERENCE_EVENT,
  errorKind,
  groupOfEvent,
  type CalendarEvent,
  type CalendarEventDetail,
} from "@school-os/contract";
import { Badge } from "@school-os/ui/components/badge";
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
import { Skeleton } from "@school-os/ui/components/skeleton";
import { gradeName } from "@school-os/ui/lib/format";
import { cn } from "@school-os/ui/lib/utils";
import { endDay, startDay } from "../calendar-model.ts";
import { parseLocal } from "../dates.ts";
import { useTimeLabel, type Formats } from "../formats.ts";
import { useCalendarEvent, useCalendarSections, useMe } from "../hooks.ts";
import { useDownloadCalendar } from "./add-to-calendar.tsx";
import { KindTile } from "./calendar-views.tsx";
import { ChangeEventForm } from "./event-form.tsx";

/** Which event the address names, and the day it is on. */
export type EventAt = { id: string; date?: string | undefined };

export type Deleted = { id: string; title: string; shared: boolean };

/** Run by the page, so the answer still counts after this pop-up is closed. */
type Delete = {
  onDelete: (gone: Deleted) => void;
  deleting: string | undefined;
  failed: string | undefined;
};

/**
 * One event over Calendar (issue 819). Changing it swaps what is inside; nothing opens on top.
 * `finalFocus` is what was pressed to open it.
 */
export function EventPopup({
  at,
  fmt,
  staff,
  finalFocus,
  onClose,
  onSaved,
  ...remove
}: {
  at: EventAt | undefined;
  fmt: Formats;
  staff: boolean;
  finalFocus: () => HTMLElement | null;
  onClose: () => void;
  onSaved: (day: Date) => void;
} & Delete) {
  return (
    <Dialog open={at !== undefined} onOpenChange={(open) => !open && onClose()}>
      {/* A long word wraps rather than widening the pop-up. */}
      <DialogContent
        className={cn("grid-cols-[minmax(0,1fr)] wrap-anywhere sm:max-w-lg", PHONE_FULL)}
        finalFocus={finalFocus}
      >
        {at && <Opened key={at.id} at={at} fmt={fmt} staff={staff} onSaved={onSaved} {...remove} />}
      </DialogContent>
    </Dialog>
  );
}

function Opened({
  at,
  fmt,
  staff,
  onSaved,
  ...remove
}: {
  at: EventAt;
  fmt: Formats;
  staff: boolean;
  onSaved: (day: Date) => void;
} & Delete) {
  const { t } = useTranslation();
  const query = useCalendarEvent(at);
  // Names which children it is for; late, it would push the buttons down.
  const sections = useCalendarSections();
  // As it was when Change was pressed: a later refetch must not pass for what the person read.
  const [editing, setEditing] = useState<CalendarEventDetail>();
  const [changed, setChanged] = useState(false);
  // Only what was fetched for this opening: buttons never appear from an older answer.
  const gone = errorKind(query.error) === "notFound";
  const detail = query.isFetchedAfterMount && !sections.isPending && !gone ? query.data : undefined;

  // Before the rest: what was typed stays on screen even if the event is deleted meanwhile.
  if (editing) {
    const done = (day?: Date) => {
      setEditing(undefined);
      setChanged(true);
      if (day) onSaved(day);
    };
    return <ChangeEventForm detail={editing} onDone={done} />;
  }

  if (!detail) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{t("calendar.popup.title")}</DialogTitle>
        </DialogHeader>
        {query.isFetchedAfterMount && query.isError ? (
          <div role="alert" className="flex flex-col items-start gap-3">
            <p>{t(gone ? "calendar.popup.notHere" : "calendar.popup.loadFailed")}</p>
            {!gone && (
              <Button variant="outline" onClick={() => void query.refetch()}>
                {t("calendar.popup.tryAgain")}
              </Button>
            )}
          </div>
        ) : (
          <Skeleton aria-busy="true" aria-label={t("calendar.loading")} className="h-48" />
        )}
      </>
    );
  }

  return (
    <Details
      detail={detail}
      at={at}
      fmt={fmt}
      staff={staff}
      focusChange={changed}
      onChange={() => setEditing(detail)}
      {...remove}
    />
  );
}

/** How far off a school day is, in words: "tomorrow", "in 5 days", "3 weeks ago". */
function useHowFar() {
  const { i18n } = useTranslation();
  const today = useMe().today;
  return (e: CalendarEvent) => {
    // A long event that has begun is today's until it ends.
    const day = startDay(e) > today ? startDay(e) : endDay(e) < today ? endDay(e) : today;
    const days = Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
    const words = new Intl.RelativeTimeFormat(i18n.language === "ar" ? "ar-u-nu-latn" : "en-US", {
      numeric: "auto",
    });
    return Math.abs(days) < 14
      ? words.format(days, "day")
      : words.format(Math.round(days / 7), "week");
  };
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

/** Stable, so it runs once, when the button appears. */
const focus = (el: HTMLElement | null) => el?.focus();

const link = "inline-flex min-h-6 items-center font-medium underline underline-offset-4";

function Details({
  detail,
  at,
  fmt,
  staff,
  focusChange,
  onChange,
  onDelete,
  deleting,
  failed,
}: {
  detail: CalendarEventDetail;
  at: EventAt;
  fmt: Formats;
  staff: boolean;
  focusChange: boolean;
  onChange: () => void;
} & Delete) {
  const { t } = useTranslation();
  const { event, section, sameDay, mayChange } = detail;
  const timeLabel = useTimeLabel(fmt);
  const howFar = useHowFar();
  const students = useMe().students;
  const mine = useCalendarSections().data;
  const file = useDownloadCalendar();
  const shared = !event.ownerId;
  const group = groupOfEvent(event.id);
  const conference = event.id.startsWith(CONFERENCE_EVENT);
  const audience = event.audience;

  const time = (wallTime: string) => fmt.time.format(parseLocal(wallTime));
  const moment = (wallTime: string) => `${fmt.day.format(parseLocal(wallTime))}, ${time(wallTime)}`;
  const when =
    startDay(event) !== endDay(event)
      ? event.allDay
        ? fmt.range.formatRange(parseLocal(event.startsAt), parseLocal(event.endsAt))
        : `${moment(event.startsAt)} – ${moment(event.endsAt)}`
      : `${fmt.day.format(parseLocal(event.startsAt))}, ${
          event.allDay || event.startsAt === event.endsAt
            ? timeLabel(event)
            : fmt.time.formatRange(parseLocal(event.startsAt), parseLocal(event.endsAt))
        }`;
  const who = !shared
    ? t("calendar.popup.onlyYou")
    : group !== undefined
      ? t("calendar.popup.inGroup")
      : conference
        ? t("calendar.popup.inMeeting")
        : event.kind === "project"
          ? t("calendar.popup.staffOnly")
          : audience.scope === "school"
            ? t("calendar.form.school")
            : audience.scope === "grade"
              ? gradeName(audience.gradeLevel)
              : (section?.courseName ?? t("calendar.detail.class"));
  // Which of a parent's children it is for: their own dates, or else who is in the class.
  const ids =
    event.studentIds ??
    (audience.scope === "section"
      ? (mine?.find((s) => s.id === audience.sectionId)?.studentIds ?? [])
      : []);
  const children = students.filter((s) => ids.includes(s.id)).map((s) => s.givenName);

  return (
    <>
      {/* Room for the close button on the dialog's own side, whatever the title's language. */}
      <DialogHeader className="pe-8">
        <DialogTitle dir="auto" className="leading-snug">
          {event.title}
        </DialogTitle>
        <DialogDescription className="flex flex-wrap items-center gap-2">
          <KindTile event={event} size="sm" />
          {t(`calendar.kind.${event.kind}`)}
          {event.calledOff && <Badge variant="warning">{t("calendar.calledOff")}</Badge>}
        </DialogDescription>
      </DialogHeader>
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 large-text:grid-cols-1">
        <Row label={t("calendar.detail.when")}>
          <time dateTime={event.startsAt}>{when}</time>
          <span className="block text-muted-foreground">{howFar(event)}</span>
        </Row>
        {event.place && (
          <Row label={t("calendar.popup.where")}>
            <bdi>{event.place}</bdi>
          </Row>
        )}
        <Row label={t("calendar.popup.who")}>
          <bdi>{who}</bdi>
        </Row>
        {event.note && (
          <Row label={t("calendar.popup.note")}>
            <span dir="auto" className="block whitespace-pre-wrap">
              {event.note}
            </span>
          </Row>
        )}
        {children.length > 0 && (
          <Row label={t("calendar.popup.child")}>
            {children.map((name, i) => (
              <span key={name}>
                {i > 0 && " · "}
                <bdi>{name}</bdi>
              </span>
            ))}
          </Row>
        )}
        {event.calledOff?.reason && (
          <Row label={t("calendar.detail.why")}>
            <span dir="auto">{event.calledOff.reason}</span>
          </Row>
        )}
      </dl>
      {/* Where this kind of event is changed, or the class it belongs to. */}
      {group !== undefined ? (
        <Link to="/groups/$groupId" params={{ groupId: group }} className={link}>
          {t("calendar.detail.openGroup")}
        </Link>
      ) : conference ? (
        <Link to="/conferences" className={link}>
          {t("calendar.popup.openConferences")}
        </Link>
      ) : event.kind === "project" ? (
        <Link to="/projects" className={link}>
          {t("calendar.popup.openProjects")}
        </Link>
      ) : (
        audience.scope === "section" &&
        (staff ? (
          section?.open && (
            <Link
              to="/classes/$sectionId"
              params={{ sectionId: audience.sectionId }}
              className={link}
            >
              {t("calendar.detail.openClass")}
            </Link>
          )
        ) : (
          <Link to="/grades" className={link}>
            {t("calendar.detail.seeGrades")}
          </Link>
        ))
      )}
      {sameDay && (
        <section aria-labelledby="same-day" className="flex flex-col gap-2">
          <h3 id="same-day" className="font-semibold">
            {t(sameDay.tests.length ? "calendar.popup.sameDay" : "calendar.popup.noneSameDay", {
              grade: gradeName(sameDay.gradeLevel),
            })}
          </h3>
          {sameDay.tests.length > 0 && (
            <ul className="flex flex-col divide-y rounded-lg border">
              {sameDay.tests.map((test) => (
                <li key={test.id} className="flex flex-col px-3 py-2">
                  <bdi className="font-medium">{test.title}</bdi>
                  <span className="text-muted-foreground">
                    {test.courseName && (
                      <>
                        <bdi>{test.courseName}</bdi>
                        {" · "}
                      </>
                    )}
                    {test.allDay ? t("calendar.allDay") : time(test.startsAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {file.isError && <ErrorText>{t("calendar.add.failed")}</ErrorText>}
      {failed === event.id && (
        <ErrorText>{t("calendar.popup.deleteFailed", { title: event.title })}</ErrorText>
      )}
      {/* Buttons wrap, and their words too: three don't fit one line in every language or size. */}
      <DialogFooter className="sm:flex-wrap max-sm:[&>button]:min-h-11 [&>button]:h-auto [&>button]:min-h-8 [&>button]:py-1 [&>button]:whitespace-normal">
        {mayChange && (
          <Button
            variant="destructive"
            className="sm:me-auto"
            disabled={deleting === event.id}
            onClick={() => onDelete({ id: event.id, title: event.title, shared })}
          >
            <Trash2Icon data-icon="inline-start" aria-hidden="true" />
            {t(shared ? "calendar.popup.deleteAll" : "calendar.popup.delete")}
          </Button>
        )}
        <Button
          variant="outline"
          disabled={file.isPending}
          onClick={() => file.download({ scope: "event", eventId: event.id, date: at.date })}
        >
          <SmartphoneIcon data-icon="inline-start" aria-hidden="true" />
          {t("calendar.popup.savePhone")}
        </Button>
        {mayChange && (
          <Button ref={focusChange ? focus : null} onClick={onChange}>
            <PencilIcon data-icon="inline-start" aria-hidden="true" />
            {t("calendar.popup.change")}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
