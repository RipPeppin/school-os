import { errorKind } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { IconTile } from "@school-os/ui/components/icon-tile";
import { subjectIconFor } from "@school-os/ui/lib/icons";
import { workKindEmphasis } from "@school-os/ui/components/work-kind";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";

import { firstName, relativeDay } from "@school-os/ui/lib/format";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";
import { useAnnouncements, useEvents, useMe, useTodo } from "../hooks.ts";
import { AllNewsLink } from "../widgets/announcement-list.tsx";
import { Attention } from "../widgets/attention.tsx";
import { calledOffToday } from "../widgets/called-off.ts";
import { LeftNote } from "../widgets/left-note.tsx";

// The tile shows the subject; its contrast follows the work kind, as WorkKindIcon does.

/**
 * Kindergarten to 5th grade: few words, big touch targets, an icon for each
 * subject, and only today's and tomorrow's work. Parents see the details.
 */
export function K5Home() {
  const { t } = useTranslation();
  const me = useMe();
  const todo = useTodo(me.person.id);
  const announcements = useAnnouncements(me.person.id);
  const events = useEvents(me.today, me.today);
  const off = calledOffToday(events.data, me.today, {
    title: (group) => t("home.offToday", { group }),
    open: t("home.openGroup"),
  });
  const soon = (todo.data ?? []).filter((x) => x.state !== "done").slice(0, 4);
  const fromTeacher = announcements.data?.find((a) => a.audience.scope !== "school");

  return (
    <Page width="narrow">
      <PageHeader title={t("home.k5.hello", { name: firstName(me.person) })} />
      {events.isError && <QueryError kind={errorKind(events.error)} onRetry={events.refetch} />}
      {off.length > 0 && <Attention items={off} />}
      {me.students[0]?.left ? (
        <LeftNote>{t("home.left.self")}</LeftNote>
      ) : (
        <PageSection title={t("home.k5.work")}>
          {!todo.data ? (
            todo.isError ? (
              <QueryError kind={errorKind(todo.error)} onRetry={todo.refetch} />
            ) : (
              <ListSkeleton rows={2} />
            )
          ) : soon.length === 0 ? (
            <p className="rounded-2xl border bg-card p-6 text-center text-lg">
              {t("home.k5.nothing")}
            </p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {soon.map((item) => {
                const Icon = subjectIconFor(item.section.subject);
                return (
                  <li
                    key={item.lineItem.id}
                    className="flex items-center gap-4 rounded-2xl border bg-card p-5 large-text:flex-wrap large-text:gap-2 large-text:p-3"
                  >
                    <IconTile icon={Icon} size="lg" tone={workKindEmphasis[item.lineItem.kind]} />
                    <span className="flex min-w-0 flex-col large-text:min-w-[min(10rem,100%)] large-text:break-words">
                      <span className="text-lg font-semibold">{item.lineItem.title}</span>
                      <span className="text-muted-foreground">
                        {t(`work.kind.${item.lineItem.kind}`)} ·{" "}
                        {item.state === "upcoming"
                          ? relativeDay(item.lineItem.dueAt, me.today)
                          : t(`todo.state.${item.state}`)}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </PageSection>
      )}
      {announcements.isLoadingError && (
        <QueryError kind={errorKind(announcements.error)} onRetry={announcements.refetch} />
      )}
      {fromTeacher && (
        <PageSection title={t("home.k5.fromTeacher")}>
          <div className="rounded-2xl border bg-card p-5">
            <p dir="auto" className="text-lg font-semibold">
              {fromTeacher.title}
            </p>
            <p dir="auto" className="text-muted-foreground">
              {fromTeacher.body}
            </p>
          </div>
        </PageSection>
      )}
      <AllNewsLink />
    </Page>
  );
}
