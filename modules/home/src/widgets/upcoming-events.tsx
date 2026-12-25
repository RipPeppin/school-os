import type { CalendarEvent } from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { IconTile } from "@school-os/ui/components/icon-tile";
import { shortDate, time } from "@school-os/ui/lib/format";
import { eventKindIcon } from "@school-os/ui/lib/icons";

/**
 * The next few events, each with its date in a fixed-width column so rows line up.
 * Tests, quizzes and homework are left out: the to-do and grading lists already show them.
 */
export function UpcomingEvents({
  events: all,
  limit = 4,
}: {
  events: CalendarEvent[];
  limit?: number;
}) {
  const { t } = useTranslation();
  const events = all.filter((e) => !e.workKind);
  if (events.length === 0)
    return <p className="text-sm text-muted-foreground">{t("calendar.nothingSoon")}</p>;
  return (
    <ul className="@container flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
      {events.slice(0, limit).map((e) => (
        <li key={e.id}>
          <Link
            to="/calendar"
            search={{ event: e.id, date: e.startsAt.slice(0, 10) }}
            className="flex items-center gap-3 p-3 outline-none large-text:@max-[17em]:flex-wrap hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <span className="flex w-24 shrink-0 flex-col text-sm">
              <span className="font-medium">{shortDate(e.startsAt)}</span>
              <span className="text-muted-foreground">
                {e.allDay ? t("calendar.allDay") : time(e.startsAt)}
              </span>
            </span>
            {/* The icon shows the kind; screen readers get it as words. */}
            <IconTile icon={eventKindIcon[e.kind]} />
            <span className="line-clamp-2 min-w-0 flex-1 font-medium large-text:break-words large-text:@max-[17em]:line-clamp-none large-text:@max-[17em]:basis-full">
              <span className="sr-only">{t(`calendar.kind.${e.kind}`)}: </span>
              <span className={e.calledOff && "line-through"}>{e.title}</span>
              {e.calledOff && (
                <span className="block text-sm font-normal">{t("calendar.calledOff")}</span>
              )}
            </span>
            <ChevronRightIcon
              className="size-4 shrink-0 text-muted-foreground large-text:@max-[17em]:hidden rtl:rotate-180"
              aria-hidden
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
