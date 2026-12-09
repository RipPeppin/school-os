import { Link } from "@tanstack/react-router";
import {
  BookOpenIcon,
  CalendarCheckIcon,
  ClipboardCheckIcon,
  ClipboardListIcon,
  MegaphoneIcon,
  UsersIcon,
} from "lucide-react";
import { useState } from "react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Class } from "@school-os/contract";
import { Badge } from "@school-os/ui/components/badge";
import { buttonVariants } from "@school-os/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@school-os/ui/components/empty";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { cn } from "@school-os/ui/lib/utils";
import { tint } from "@school-os/ui/lib/tint";
import { useAgenda, useMe, useMyClasses } from "../hooks.ts";

const when = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function DashboardPage() {
  const classes = useMyClasses();
  const me = useMe();
  const teacher = me.data ? `${me.data.givenName} ${me.data.familyName}` : undefined;
  const byId = new Map(classes.data?.map((c) => [c.id, c]));

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <section aria-labelledby="dashboard" className="flex min-w-0 flex-col gap-4">
        <h1 id="dashboard" className="text-2xl font-semibold">
          Dashboard
        </h1>
        {classes.isPending ? (
          <div
            aria-busy="true"
            aria-label="Loading classes"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          >
            {[1, 2, 3, 4].map((n) => (
              <Skeleton key={n} className="h-56" />
            ))}
          </div>
        ) : classes.isError ? (
          <p role="alert">Your classes could not load. Refresh the page to try again.</p>
        ) : classes.data.length === 0 ? (
          <Empty className="rounded-xl border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <BookOpenIcon aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>No classes yet</EmptyTitle>
              <EmptyDescription>
                Classes you teach appear here once the school office adds you to them.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {classes.data.map((c) => (
              <li key={c.id}>
                <ClassCard cls={c} teacher={teacher} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <Agenda byId={byId} />
    </div>
  );
}

function ClassCard({ cls, teacher }: { cls: Class; teacher: string | undefined }) {
  const params = { classId: cls.id };
  const links = [
    { to: "/classes/$classId/announcements", label: "Announcements", Icon: MegaphoneIcon },
    { to: "/classes/$classId/assignments", label: "Assignments", Icon: ClipboardListIcon },
    { to: "/classes/$classId/people", label: "People", Icon: UsersIcon },
  ] as const;

  return (
    <article className="relative flex h-full flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs transition-shadow hover:shadow-md">
      <div aria-hidden="true" className={cn("h-16 sm:h-24", tint[cls.color].bg)} />
      <div className="flex flex-1 flex-col gap-1 p-4">
        <h2 className="font-semibold">
          {/* The title link covers the whole card; the icon links sit above it. */}
          <Link
            to="/classes/$classId"
            params={params}
            className={cn(
              "outline-none after:absolute after:inset-0 after:rounded-xl hover:underline focus-visible:after:ring-3 focus-visible:after:ring-ring/50",
              tint[cls.color].text,
            )}
          >
            {cls.name}
          </Link>
        </h2>
        <p className="text-sm text-muted-foreground">
          {cls.period} · {cls.room}
        </p>
        {teacher && <p className="text-sm text-muted-foreground">{teacher}</p>}
      </div>
      <ul className="relative flex gap-1 px-2 pb-2">
        {links.map(({ to, label, Icon }) => (
          <li key={to}>
            <Link
              to={to}
              params={params}
              aria-label={`${label}, ${cls.name}`}
              title={label}
              className={buttonVariants({ variant: "ghost", size: "icon-lg" })}
            >
              <Icon aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </article>
  );
}

function Agenda({ byId }: { byId: Map<string, Class> }) {
  const agenda = useAgenda();
  // Read once per visit, so "Overdue" stays stable while the page is open.
  const [now] = useState(() => new Date().toISOString());

  if (agenda.isPending) {
    return (
      <div aria-busy="true" aria-label="Loading to-do list" className="flex flex-col gap-3">
        {[1, 2, 3, 4].map((n) => (
          <Skeleton key={n} className="h-14" />
        ))}
      </div>
    );
  }
  if (agenda.isError) {
    return (
      <p role="alert" className="text-sm">
        Your to-do list could not load. Refresh the page to try again.
      </p>
    );
  }

  return (
    <aside aria-label="To do and coming up" className="flex flex-col gap-8">
      <AgendaList title="To do" empty="Nothing to grade right now." EmptyIcon={ClipboardCheckIcon}>
        {agenda.data.todo.map((t) => {
          const cls = byId.get(t.classId);
          const overdue = t.dueAt < now;
          return (
            <AgendaItem
              key={t.id}
              cls={cls}
              title={t.title}
              to="/classes/$classId/assignments"
              classId={t.classId}
              meta={
                <>
                  {t.detail} ·{" "}
                  {overdue && (
                    <Badge size="sm" variant="error" className="me-1">
                      Overdue
                    </Badge>
                  )}
                  {overdue ? "was due " : "Due "}
                  <time dateTime={t.dueAt}>{when.format(new Date(t.dueAt))}</time>
                </>
              }
            />
          );
        })}
      </AgendaList>
      <AgendaList
        title="Coming up"
        empty="Nothing in the next week."
        EmptyIcon={CalendarCheckIcon}
        more
      >
        {agenda.data.upcoming.map((e) => (
          <AgendaItem
            key={e.id}
            cls={byId.get(e.classId)}
            title={e.title}
            to="/classes/$classId"
            classId={e.classId}
            meta={<time dateTime={e.startsAt}>{when.format(new Date(e.startsAt))}</time>}
          />
        ))}
      </AgendaList>
    </aside>
  );
}

function AgendaList({
  title,
  empty,
  EmptyIcon,
  more = false,
  children,
}: {
  title: string;
  empty: string;
  EmptyIcon: LucideIcon;
  more?: boolean;
  children: ReactNode[];
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2 border-b pb-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {more && (
          <Link
            to="/calendar"
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            View calendar
          </Link>
        )}
      </div>
      {children.length === 0 ? (
        <Empty className="gap-2 px-2 py-6 md:py-6">
          <EmptyMedia variant="icon" className="mb-2">
            <EmptyIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyDescription>{empty}</EmptyDescription>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-3">{children}</ul>
      )}
    </section>
  );
}

function AgendaItem({
  cls,
  title,
  to,
  classId,
  meta,
}: {
  cls: Class | undefined;
  title: string;
  to: "/classes/$classId" | "/classes/$classId/assignments";
  classId: string;
  meta: ReactNode;
}) {
  return (
    <li className={cn("border-s-4 ps-3", cls ? tint[cls.color].border : "border-border")}>
      <Link
        to={to}
        params={{ classId }}
        className="text-sm font-medium underline-offset-4 hover:underline"
      >
        {title}
      </Link>
      {cls && <p className={cn("text-xs font-medium", tint[cls.color].text)}>{cls.name}</p>}
      <p className="text-xs text-muted-foreground">{meta}</p>
    </li>
  );
}
