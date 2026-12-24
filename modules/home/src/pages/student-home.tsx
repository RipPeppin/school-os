import { errorKind } from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { WorkKindIcon } from "@school-os/ui/components/work-kind";
import { Badge } from "@school-os/ui/components/badge";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";

import { firstName, greetingKey, longDate, relativeDay } from "@school-os/ui/lib/format";
import { AnnouncementList } from "../widgets/announcement-list.tsx";
import { Attention } from "../widgets/attention.tsx";
import { calledOffToday } from "../widgets/called-off.ts";
import { LeftNote } from "../widgets/left-note.tsx";
import { TodoList } from "../widgets/todo-list.tsx";
import { UpcomingEvents } from "../widgets/upcoming-events.tsx";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";
import { useEvents, useMe, useStudentHome } from "../hooks.ts";

/**
 * Grades 6–12. Students told us they don't know what's due, so the to-do list is
 * the loudest thing; recent grades and notices come after it.
 */
export function StudentHome() {
  const { t } = useTranslation();
  const me = useMe();
  const home = useStudentHome();
  const data = home.data;
  const error = home.isError && <QueryError kind={errorKind(home.error)} onRetry={home.refetch} />;

  const overdue = data?.todo.filter((x) => x.state === "overdue").length ?? 0;
  const dueToday = data?.todo.filter((x) => x.state === "dueToday").length ?? 0;
  const left = me.students[0]?.left;
  // All of today's: "Coming up" is cut to a few, and a called-off meeting may be later than those.
  const today = useEvents(me.today, me.today);
  const off = calledOffToday(today.data, me.today, {
    title: (group) => t("home.offToday", { group }),
    open: t("home.openGroup"),
  });

  return (
    <Page>
      <PageHeader
        title={t(greetingKey(), { name: firstName(me.person) })}
        description={
          data && !left ? t("home.student.summary", { overdue, dueToday }) : longDate(me.today)
        }
      />
      {left && <LeftNote>{t("home.left.self")}</LeftNote>}
      {today.isError && <QueryError kind={errorKind(today.error)} onRetry={today.refetch} />}
      {off.length > 0 && (
        <PageSection title={t("home.needsYou")}>
          <Attention items={off} />
        </PageSection>
      )}
      <div
        className={
          left
            ? "flex flex-col gap-8"
            : "grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
        }
      >
        {!left && (
          <PageSection title={t("home.student.todo")}>
            {data ? (
              <TodoList items={data.todo} today={me.today} />
            ) : (
              error || <ListSkeleton rows={5} />
            )}
          </PageSection>
        )}
        <div className="flex flex-col gap-8">
          <PageSection title={t("home.student.recentGrades")}>
            {data ? (
              <ul className="@container flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
                {data.recentGrades.map(({ lineItem, result, counted, course, sectionId }) => (
                  <li key={result.id}>
                    <Link
                      to="/grades"
                      search={{ class: sectionId }}
                      className="flex items-center gap-3 p-3 outline-none large-text:@max-[12em]:flex-wrap hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    >
                      <WorkKindIcon kind={lineItem.kind} />
                      <span className="flex min-w-0 flex-1 flex-col large-text:break-words large-text:@max-[12em]:basis-full large-text:@max-[12em]:*:whitespace-normal">
                        <span className="truncate font-medium">{lineItem.title}</span>
                        <span className="truncate text-sm text-muted-foreground">
                          {t(`work.kind.${lineItem.kind}`)} · {course} ·{" "}
                          {result.gradedAt && relativeDay(result.gradedAt, me.today)}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {counted.score ?? "–"}/{lineItem.pointsPossible}
                      </span>
                      {counted.late && <Badge variant="warning">{t("grades.late")}</Badge>}
                      <ChevronRightIcon
                        className="size-4 shrink-0 text-muted-foreground large-text:@max-[12em]:hidden rtl:rotate-180"
                        aria-hidden
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              error || <ListSkeleton />
            )}
          </PageSection>
          <PageSection title={t("home.announcements")}>
            {data ? (
              <AnnouncementList items={data.announcements} today={me.today} />
            ) : (
              error || <ListSkeleton />
            )}
          </PageSection>
          <PageSection title={t("home.comingUp")}>
            {data ? <UpcomingEvents events={data.events} /> : error || <ListSkeleton />}
          </PageSection>
        </div>
      </div>
    </Page>
  );
}
