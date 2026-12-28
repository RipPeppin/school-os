import {
  errorKind,
  hasRole,
  mayInClass,
  type ClassColor,
  type Section,
  type SectionId,
} from "@school-os/contract";
import { ChildSwitcher } from "@school-os/module-home";
import { Link, useNavigate } from "@tanstack/react-router";
import { createElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { Button, buttonVariants } from "@school-os/ui/components/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@school-os/ui/components/hover-card";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageHeader } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@school-os/ui/components/tooltip";
import { clock, gradeName, longDate } from "@school-os/ui/lib/format";
import { classToolIcon, statusIcon, subjectIconFor } from "@school-os/ui/lib/icons";
import { tint } from "@school-os/ui/lib/tint";
import { cn } from "@school-os/ui/lib/utils";

import { useClassGlance, useMe, useSections, useSectionsAttendance } from "../hooks.ts";

// shortcut: a class's colour comes from its place in the list, as on the calendar; switch to the
// class's saved colour once ADR 0013's theme seeds land.
const TINTS: ClassColor[] = ["blue", "teal", "green", "amber", "rose", "violet"];

/**
 * A teacher's classes as a timetable: today's in time order with Now and Next marked, then the
 * rest. Each row opens the class; its gradebook and attendance are small icon links, and only the
 * first class still waiting for attendance gets a loud button, as on the teacher's home.
 */
export function ClassesPage() {
  const { t } = useTranslation();
  const me = useMe();
  const navigate = useNavigate();
  const sections = useSections();
  const weekday = new Date(`${me.today}T00:00:00`).getDay() || 7;
  const all = [...(sections.data ?? [])].sort((a, b) => a.startsAt - b.startsAt);
  const colour = new Map(all.map((s, i) => [s.id, TINTS[i % TINTS.length] ?? "blue"]));
  const today = all.filter((s) => s.days.includes(weekday));
  const other = all.filter((s) => !s.days.includes(weekday));
  const attendance = useSectionsAttendance(today.map((s) => s.id));
  const takenById = new Map(today.map((s, i) => [s.id, attendance[i]?.data?.taken]));
  // Nobody is asked on a no-school day, even over a register half taken (issue 820).
  const noSchool = attendance.some((a) => a.data?.noSchool);
  const nextToTake = noSchool
    ? undefined
    : today.find(
        (s) => takenById.get(s.id) === false && mayInClass(me.person, s, "takeAttendance"),
      );
  // Now and Next come from the wall clock, in minutes after midnight like Section.startsAt.
  // Read once on opening: a teacher reloads between periods, so a live clock isn't worth a timer.
  const [minutes] = useState(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });
  const current = today.find((s) => s.startsAt <= minutes && minutes < s.endsAt);
  const next = today.find((s) => s.startsAt > minutes);

  const row = (s: Section, isToday: boolean) => (
    <ClassRow
      key={s.id}
      section={s}
      colour={colour.get(s.id) ?? "blue"}
      marker={!isToday ? undefined : s === current ? "now" : s === next ? "next" : undefined}
      taken={isToday ? takenById.get(s.id) : undefined}
      takeNow={s === nextToTake}
      cover={!!s.covering}
      grades={mayInClass(me.person, s, "viewWork")}
      register={mayInClass(me.person, s, "takeAttendance")}
    />
  );

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("classes.title")} description={longDate(me.today)} />
      {/* Staff who are also parents reach their children's classes from here (issue 800). */}
      {hasRole(me.person, "parent") && (
        <ChildSwitcher
          students={me.students}
          own={t("classes.title")}
          value="own"
          onChange={(id) =>
            id !== "own" && void navigate({ to: "/classes", search: { student: id } })
          }
        />
      )}
      {!sections.data ? (
        sections.isError ? (
          <QueryError kind={errorKind(sections.error)} onRetry={sections.refetch} />
        ) : (
          <ListSkeleton rows={5} />
        )
      ) : all.length === 0 ? (
        <p className="text-muted-foreground">{t("classes.none")}</p>
      ) : (
        <div className="flex flex-col gap-8">
          {[
            { key: "today", title: t("classes.today"), items: today, isToday: true },
            { key: "other", title: t("classes.otherDays"), items: other, isToday: false },
          ]
            .filter((g) => g.items.length > 0)
            .map((g) => (
              <section
                key={g.key}
                aria-labelledby={`classes-${g.key}`}
                className="flex flex-col gap-3"
              >
                <h2
                  id={`classes-${g.key}`}
                  className="font-heading text-sm font-bold text-muted-foreground"
                >
                  {g.title}
                </h2>
                <ul className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
                  {g.items.map((s) => row(s, g.isToday))}
                </ul>
              </section>
            ))}
        </div>
      )}
    </div>
  );
}

const nameLink =
  "truncate font-medium outline-none after:absolute after:inset-0 hover:underline focus-visible:underline";

function ClassRow({
  section: s,
  colour,
  marker,
  taken,
  takeNow,
  cover,
  grades,
  register,
}: {
  section: Section;
  colour: ClassColor;
  marker?: "now" | "next" | undefined;
  /** Today's attendance: undefined for a class that doesn't meet today or is still loading. */
  taken?: boolean | undefined;
  takeNow: boolean;
  /** Covering for another teacher: roster and register only, no grades (issue 121). */
  cover: boolean;
  grades: boolean;
  register: boolean;
}) {
  const { t } = useTranslation();
  const params = { sectionId: s.id };
  return (
    <li
      className={cn(
        "group/row relative flex items-center gap-3 p-3 transition-colors hover:bg-muted/50 sm:gap-4 sm:px-4 large-text:flex-wrap",
        marker === "now" && "bg-muted/40",
      )}
    >
      {/* Which class: its colour runs down the row's starting edge. */}
      <span aria-hidden="true" className={cn("absolute inset-y-0 start-0 w-1", tint[colour].bg)} />
      <div className="flex w-16 shrink-0 flex-col text-sm tabular-nums sm:w-20">
        <span className="font-medium">{clock(s.startsAt)}</span>
        <span className="text-muted-foreground">{clock(s.endsAt)}</span>
      </div>
      <span
        aria-hidden="true"
        className="hidden size-9 shrink-0 place-items-center rounded-lg bg-muted sm:grid"
      >
        {createElement(subjectIconFor(s.subject), {
          className: cn("size-4.5", tint[colour].text),
        })}
      </span>
      <div className="flex min-w-0 flex-1 flex-col large-text:min-w-24">
        <div className="flex min-w-0 items-center gap-2 large-text:flex-wrap">
          {!grades ? (
            <Link to="/classes/$sectionId" params={params} className={nameLink}>
              {s.courseName}
            </Link>
          ) : (
            <HoverCard delay={400} closeDelay={150}>
              <HoverCardTrigger
                render={<Link to="/classes/$sectionId" params={params} className={nameLink} />}
              >
                {s.courseName}
              </HoverCardTrigger>
              <HoverCardContent align="start" className="w-80 p-0">
                <ClassPreview section={s} colour={colour} />
              </HoverCardContent>
            </HoverCard>
          )}
          {cover && <Badge variant="outline">{t("classes.cover")}</Badge>}
          {marker && (
            <Badge variant={marker === "now" ? "default" : "secondary"}>
              {t(`classes.${marker}`)}
            </Badge>
          )}
        </div>
        <span className="truncate text-sm text-muted-foreground large-text:whitespace-normal">
          {gradeName(s.gradeLevel)} · {s.room} ·{" "}
          {t("classes.students", { count: s.studentIds.length })}
        </span>
      </div>
      {/* `relative` lifts the actions above the row's stretched link so they stay clickable. */}
      <div className="relative flex shrink-0 items-center gap-1 large-text:ms-auto">
        {register && takeNow ? (
          <Button size="sm" render={<Link to="/classes/$sectionId/attendance" params={params} />}>
            <classToolIcon.attendance data-icon="inline-start" aria-hidden="true" />
            {/* On a phone the icon alone keeps the class name readable; the label stays for screen readers. */}
            <span className="max-sm:sr-only">{t("classes.takeAttendance")}</span>
          </Button>
        ) : (
          taken && (
            <span className="me-1 hidden items-center gap-1 text-xs text-muted-foreground md:flex">
              <statusIcon.done aria-hidden="true" className="size-3.5 text-muted-foreground" />
              {t("classes.attendanceTaken")}
            </span>
          )
        )}
        {grades && (
          <ToolLink
            to="/classes/$sectionId/grades"
            sectionId={s.id}
            label={t("classes.tabs.grades")}
            icon={classToolIcon.grades}
          />
        )}
        {register && !takeNow && (
          <ToolLink
            to="/classes/$sectionId/attendance"
            sectionId={s.id}
            label={t("classes.tabs.attendance")}
            icon={classToolIcon.attendance}
          />
        )}
      </div>
    </li>
  );
}

/** An icon-only link to one of a class's tools, named on hover and focus and for screen readers. */
function ToolLink({
  to,
  sectionId,
  label,
  icon: Icon,
}: {
  to: "/classes/$sectionId/grades" | "/classes/$sectionId/attendance";
  sectionId: SectionId;
  label: string;
  icon: typeof classToolIcon.grades;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            to={to}
            params={{ sectionId }}
            aria-label={label}
            className={buttonVariants({
              variant: "ghost",
              size: "icon",
              className: "text-muted-foreground hover:text-foreground",
            })}
          />
        }
      >
        <Icon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * What a teacher would open the class to check: the grade spread, who is falling behind and the
 * most-missed work. Mounted only while the card is open, so hovering a row is what loads it.
 */
function ClassPreview({ section: s, colour }: { section: Section; colour: ClassColor }) {
  const { t } = useTranslation();
  const glance = useClassGlance(s.id);
  const g = glance.data;
  const total = g?.distribution.reduce((n, d) => n + d.count, 0) ?? 0;
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-3 border-b p-3">
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted"
        >
          {createElement(subjectIconFor(s.subject), {
            className: cn("size-4.5", tint[colour].text),
          })}
        </span>
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{s.courseName}</span>
          <span className="text-xs text-muted-foreground">
            {gradeName(s.gradeLevel)} · {s.room} · {clock(s.startsAt)}
          </span>
        </div>
      </div>
      {!g ? (
        <div className="flex flex-col gap-2 p-3">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ) : (
        <div className="flex flex-col gap-3 p-3 text-sm">
          {total > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                {t("classes.preview.spread")}
              </span>
              {/* Neutral shades, not hues: a letter grade is not a status (docs/design-system.md). */}
              <div className="flex h-2 overflow-hidden rounded-full bg-muted">
                {g.distribution
                  .filter((d) => d.count > 0)
                  .map((d, i) => (
                    <span
                      key={d.letter}
                      className={cn(
                        "h-full",
                        [
                          "bg-muted-foreground",
                          "bg-muted-foreground/70",
                          "bg-muted-foreground/45",
                          "bg-muted-foreground/25",
                          "bg-muted-foreground/15",
                        ][i] ?? "bg-muted-foreground/10",
                      )}
                      style={{ width: `${(d.count / total) * 100}%` }}
                    />
                  ))}
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">
                {g.distribution
                  .filter((d) => d.count > 0)
                  .map((d) => `${d.letter} ${d.count}`)
                  .join(" · ")}
              </span>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              {t("classes.preview.behind")}
            </span>
            {g.struggling.length === 0 ? (
              <span className="text-muted-foreground">{t("classes.preview.noneBehind")}</span>
            ) : (
              <ul className="flex flex-col gap-0.5">
                {g.struggling.slice(0, 3).map((x) => (
                  <li key={x.student.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      {x.student.givenName} {x.student.familyName}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {x.missing > 0 && (
                        <span className="text-destructive">
                          {t("classes.preview.missing", { count: x.missing })}
                        </span>
                      )}
                      {x.missing > 0 && x.percent !== null && " · "}
                      {x.percent !== null && `${Math.round(x.percent)}%`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {g.missingByItem[0] && g.missingByItem[0].missing > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground">
                {t("classes.preview.mostMissed")}
              </span>
              <span className="flex items-center justify-between gap-2">
                <span className="truncate">{g.missingByItem[0].lineItem.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {t("classes.preview.missing", { count: g.missingByItem[0].missing })}
                </span>
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
