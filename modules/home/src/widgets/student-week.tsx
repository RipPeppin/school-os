import { errorKind } from "@school-os/contract";
import { Link, type LinkProps } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { IconTile } from "@school-os/ui/components/icon-tile";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { WorkKindIcon } from "@school-os/ui/components/work-kind";
import { longDate, relativeDay, time } from "@school-os/ui/lib/format";
import { eventKindIcon } from "@school-os/ui/lib/icons";

import { useMe, useStudentHome } from "../hooks.ts";

type Item = {
  id: string;
  /** School-local wall time, for its place in the week. */
  at: string;
  icon: ReactNode;
  title: ReactNode;
  detail: ReactNode;
  link: LinkProps;
};

/** A student's "Coming up": work and events of the next week, by day. Work due today is in "Needs you". */
export default function StudentWeek() {
  const { t } = useTranslation();
  const me = useMe();
  const { data, isError, error, refetch } = useStudentHome();
  if (!data)
    return (
      <PageSection title={t("home.comingUp")}>
        {isError ? (
          <QueryError kind={errorKind(error)} onRetry={refetch} />
        ) : (
          <ListSkeleton rows={5} />
        )}
      </PageSection>
    );

  const items: Item[] = data.events.map((e) => ({
    id: e.id,
    // One that began earlier is still on today.
    at: e.startsAt < me.today ? me.today : e.allDay ? e.startsAt.slice(0, 10) : e.startsAt,
    icon: <IconTile icon={eventKindIcon[e.kind]} />,
    title: <bdi className={e.calledOff && "line-through"}>{e.title}</bdi>,
    detail: (
      <>
        <span className="sr-only">{t(`calendar.kind.${e.kind}`)}: </span>
        {e.calledOff && `${t("calendar.calledOff")} · `}
        {e.allDay ? t("calendar.allDay") : time(e.startsAt)}
      </>
    ),
    link: { to: "/calendar", search: { event: e.id, date: e.startsAt.slice(0, 10) } },
  }));
  // Nothing is asked of a student who left (issue 925).
  for (const { lineItem, section, state } of me.students[0]?.left ? [] : data.todo)
    if (state === "upcoming")
      items.push({
        id: lineItem.id,
        at: lineItem.dueAt,
        icon: <WorkKindIcon kind={lineItem.kind} />,
        title: <bdi>{lineItem.title}</bdi>,
        detail: (
          <>
            {t(`work.kind.${lineItem.kind}`)} · <bdi>{section.courseName}</bdi>
          </>
        ),
        link: { to: "/work/$assignmentId", params: { assignmentId: lineItem.id } },
      });
  items.sort((a, b) => a.at.localeCompare(b.at));
  const days = [...new Set(items.map((i) => i.at.slice(0, 10)))];

  return (
    <PageSection title={t("home.comingUp")}>
      {items.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("home.student.quietWeek")}</p>
      )}
      {days.map((day) => (
        <div key={day} className="flex flex-col gap-2">
          <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-medium">{longDate(day)}</span>
            <span className="text-muted-foreground">{relativeDay(day, me.today)}</span>
          </h3>
          <ul className="@container flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
            {items
              .filter((i) => i.at.startsWith(day))
              .map((i) => (
                <li key={i.id}>
                  <Link
                    {...i.link}
                    className="flex min-h-11 items-center gap-3 p-3 outline-none large-text:@max-[12em]:flex-wrap hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    {i.icon}
                    <span className="flex min-w-0 flex-1 flex-col wrap-anywhere large-text:@max-[12em]:basis-full">
                      <span className="font-medium">{i.title}</span>
                      <span className="text-sm text-muted-foreground">{i.detail}</span>
                    </span>
                    <ChevronRightIcon
                      className="size-4 shrink-0 text-muted-foreground large-text:@max-[12em]:hidden rtl:rotate-180"
                      aria-hidden
                    />
                  </Link>
                </li>
              ))}
          </ul>
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        className="self-start max-sm:min-h-11"
        render={<Link to="/calendar" />}
      >
        {t("home.student.calendar")}
      </Button>
    </PageSection>
  );
}
