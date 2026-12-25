import { errorKind } from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { WorkKindIcon } from "@school-os/ui/components/work-kind";
import { Badge } from "@school-os/ui/components/badge";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";

import { addDays, firstName, greetingKey, longDate, relativeDay } from "@school-os/ui/lib/format";
import { AnnouncementList } from "../widgets/announcement-list.tsx";
import { TodoList } from "../widgets/todo-list.tsx";
import { UpcomingEvents } from "../widgets/upcoming-events.tsx";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";
import { useAnnouncements, useEvents, useMe, useStudentGrades, useTodo } from "../hooks.ts";

/**
 * Grades 6–12. Students told us they don't know what's due, so the to-do list is
 * the loudest thing; recent grades and notices come after it.
 */
export function StudentHome() {
  const { t } = useTranslation();
  const me = useMe();
  const id = me.person.id;
  const todo = useTodo(id);
  const grades = useStudentGrades(id);
  const announcements = useAnnouncements(id);
  const events = useEvents(me.today, addDays(me.today, 21), id);

  const overdue = todo.data?.filter((x) => x.state === "overdue").length ?? 0;
  const dueToday = todo.data?.filter((x) => x.state === "dueToday").length ?? 0;
  const recent = (grades.data ?? [])
    .flatMap((g) =>
      g.recent.map((r) => ({ ...r, course: g.section.courseName, sectionId: g.section.id })),
    )
    .sort((a, b) => (b.result.gradedAt ?? "").localeCompare(a.result.gradedAt ?? ""))
    .slice(0, 5);

  return (
    <Page>
      <PageHeader
        title={t(greetingKey(), { name: firstName(me.person) })}
        description={
          todo.data ? t("home.student.summary", { overdue, dueToday }) : longDate(me.today)
        }
      />
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <PageSection title={t("home.student.todo")}>
          {todo.data ? (
            <TodoList items={todo.data} today={me.today} />
          ) : todo.isError ? (
            <QueryError kind={errorKind(todo.error)} onRetry={todo.refetch} />
          ) : (
            <ListSkeleton rows={5} />
          )}
        </PageSection>
        <div className="flex flex-col gap-8">
          <PageSection title={t("home.student.recentGrades")}>
            {grades.data ? (
              <ul className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
                {recent.map(({ lineItem, result, course, sectionId }) => (
                  <li key={result.id}>
                    <Link
                      to="/grades"
                      search={{ class: sectionId }}
                      className="flex items-center gap-3 p-3 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    >
                      <WorkKindIcon kind={lineItem.kind} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium">{lineItem.title}</span>
                        <span className="truncate text-sm text-muted-foreground">
                          {t(`work.kind.${lineItem.kind}`)} · {course} ·{" "}
                          {result.gradedAt && relativeDay(result.gradedAt, me.today)}
                        </span>
                      </span>
                      <span className="shrink-0 font-heading font-semibold tabular-nums">
                        {result.score}/{lineItem.pointsPossible}
                      </span>
                      {result.status === "late" && (
                        <Badge variant="warning">{t("grades.late")}</Badge>
                      )}
                      <ChevronRightIcon
                        className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"
                        aria-hidden
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : grades.isError ? (
              <QueryError kind={errorKind(grades.error)} onRetry={grades.refetch} />
            ) : (
              <ListSkeleton />
            )}
          </PageSection>
          <PageSection title={t("home.announcements")}>
            {announcements.data ? (
              <AnnouncementList items={announcements.data} today={me.today} />
            ) : announcements.isError ? (
              <QueryError kind={errorKind(announcements.error)} onRetry={announcements.refetch} />
            ) : (
              <ListSkeleton />
            )}
          </PageSection>
          <PageSection title={t("home.comingUp")}>
            {events.data ? (
              <UpcomingEvents events={events.data} />
            ) : events.isError ? (
              <QueryError kind={errorKind(events.error)} onRetry={events.refetch} />
            ) : (
              <ListSkeleton />
            )}
          </PageSection>
        </div>
      </div>
    </Page>
  );
}
