import { errorKind, mayInClass, type HomeMeeting, groupOfEvent } from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { Button } from "@school-os/ui/components/button";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";
import { clock } from "@school-os/ui/lib/format";
import { statusIcon } from "@school-os/ui/lib/icons";
import { useSchoolClock } from "@school-os/ui/lib/school-clock";
import { cn } from "@school-os/ui/lib/utils";

import { useMe, useTeacherDay } from "../hooks.ts";

const startsAt = (m: HomeMeeting) => (m.kind === "class" ? m.section.startsAt : m.startsAt);
const endsAt = (m: HomeMeeting) => (m.kind === "class" ? m.section.endsAt : m.endsAt);
const HIDDEN = "countdown-hidden";

/** "24:10", or "1:05:00" from an hour up. */
function duration(seconds: number) {
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  return `${h ? `${h}:${two(m)}` : m}:${two(seconds % 60)}`;
}

/** The countdown on teacher Home. */
export default function CountdownWidget() {
  const day = useTeacherDay();
  if (day.data)
    return <Countdown meetings={day.data.meetings} now={day.data.now} readAt={day.dataUpdatedAt} />;
  return day.isError ? (
    <QueryError kind={errorKind(day.error)} onRetry={day.refetch} />
  ) : (
    <ListSkeleton rows={1} />
  );
}

/**
 * How long is left in this class, or until the next one, with attendance for the class that is on
 * now. Shared with a class's Today tab (issue 787).
 *
 * @public
 */
export function Countdown({
  meetings,
  now,
  readAt,
}: {
  meetings: HomeMeeting[];
  now: string;
  readAt: number;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const at = useSchoolClock(now, readAt);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDDEN) === "1";
    } catch {
      return false;
    }
  });
  const toggle = () => {
    setHidden(!hidden);
    try {
      localStorage.setItem(HIDDEN, hidden ? "" : "1");
    } catch {
      // Not saved; the choice lasts until reload.
    }
  };

  const current = meetings.find((m) => startsAt(m) * 60 <= at && at < endsAt(m) * 60);
  const meeting = current ?? meetings.find((m) => startsAt(m) * 60 > at);
  if (!meeting)
    return (
      <p className="text-sm text-muted-foreground">
        {t(meetings.length ? "classes.countdown.done" : "classes.countdown.none")}
      </p>
    );

  const left = (current ? endsAt(meeting) : startsAt(meeting)) * 60 - at;
  const name = meeting.kind === "class" ? meeting.section.courseName : meeting.title;
  const register =
    current?.kind === "class" && mayInClass(me.person, current.section, "takeAttendance")
      ? current
      : undefined;
  const link = "font-heading text-xl font-bold outline-none hover:underline focus-visible:ring-2";
  return (
    <section
      aria-labelledby="countdown-title"
      className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* Happening now is a near-black fill, not a status or the school's colour. */}
        <Badge variant="secondary" className={cn(current && "bg-foreground text-background")}>
          {current ? t("classes.now") : t("classes.next")}
        </Badge>
        <h2 id="countdown-title" className="min-w-0 flex-1 large-text:min-w-24">
          {meeting.kind === "class" ? (
            <Link
              to="/classes/$sectionId"
              params={{ sectionId: meeting.section.id }}
              className={link}
            >
              {name}
            </Link>
          ) : (
            <Link
              to="/groups/$groupId"
              params={{ groupId: groupOfEvent(meeting.id) ?? "" }}
              className={link}
            >
              <bdi>{name}</bdi>
            </Link>
          )}
        </h2>
        <Button variant="ghost" size="sm" className="max-sm:min-h-11" onClick={toggle}>
          {hidden ? t("classes.countdown.show") : t("classes.countdown.hide")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {meeting.kind === "class" && meeting.section.room && (
          <>
            <bdi>{meeting.section.room}</bdi> ·{" "}
          </>
        )}
        <bdi>
          {clock(startsAt(meeting))} – {clock(endsAt(meeting))}
        </bdi>
      </p>
      {!hidden && (
        <p>
          {/* The ticking digits stay quiet; a screen reader reads the minutes when it gets here. */}
          <span aria-hidden className="text-3xl font-semibold tabular-nums">
            <bdi dir="ltr">{duration(left)}</bdi>
          </span>{" "}
          <span aria-hidden className="text-muted-foreground">
            {current ? t("classes.countdown.left") : t("classes.countdown.toStart")}
          </span>
          <span className="sr-only">
            {t(current ? "classes.countdown.minutesLeft" : "classes.countdown.startsIn", {
              count: Math.ceil(left / 60),
            })}
          </span>
        </p>
      )}
      {register?.register === "taken" && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <statusIcon.done className="size-4" aria-hidden />
          {t("classes.attendanceTaken")}
          <Link
            to="/classes/$sectionId/attendance"
            params={{ sectionId: register.section.id }}
            className="inline-flex items-center font-medium text-primary max-sm:min-h-11"
            aria-label={`${t("classes.countdown.change")}: ${name}`}
          >
            {t("classes.countdown.change")}
          </Link>
        </p>
      )}
      {register?.register === "missing" && (
        // On a phone the page's one main button stays at the bottom of the screen.
        <div data-dock className="self-start">
          <Button
            className="max-md:h-12 max-md:w-full"
            aria-label={`${t("classes.takeAttendance")}: ${name}`}
            render={
              <Link
                to="/classes/$sectionId/attendance"
                params={{ sectionId: register.section.id }}
              />
            }
          >
            {t("classes.takeAttendance")}
          </Button>
        </div>
      )}
    </section>
  );
}
