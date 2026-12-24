import { errorKind, hasRole, periodOn, type Person } from "@school-os/contract";
import { Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AbsenceReason, toldOffice, useMyAbsence } from "@school-os/module-attendance";
import { buttonVariants } from "@school-os/ui/components/button";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";

import { AnnouncementList } from "../widgets/announcement-list.tsx";
import { TodoList } from "../widgets/todo-list.tsx";
import { AttendanceSummary } from "../widgets/attendance-summary.tsx";
import { UpcomingEvents } from "../widgets/upcoming-events.tsx";
import { Attention, type AttentionItem } from "../widgets/attention.tsx";
import { calledOffToday } from "../widgets/called-off.ts";
import { ChildSwitcher } from "../widgets/child-switcher.tsx";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";
import { GradeList } from "../widgets/grade-list.tsx";
import { LeftNote } from "../widgets/left-note.tsx";
import { cn } from "@school-os/ui/lib/utils";
import { addDays, firstName, greetingKey, longDate } from "@school-os/ui/lib/format";
import {
  useAnnouncements,
  useEvents,
  useMe,
  useStudentAttendance,
  useStudentGrades,
  useThreads,
  useTodo,
} from "../hooks.ts";

/**
 * A parent opens to one child at a time: what needs them first, then work due,
 * grades, notices and what's coming. The sibling switcher is one tap (docs/features.md).
 */
export function ParentHome({ studentId }: { studentId?: string | undefined }) {
  const { t } = useTranslation();
  const me = useMe();
  const navigate = useNavigate();
  const child = me.students.find((s) => s.id === studentId) ?? me.students[0];

  return (
    <Page>
      <PageHeader
        title={t(greetingKey(), { name: firstName(me.person) })}
        description={longDate(me.today)}
      />
      <ChildSwitcher
        students={me.students}
        value={child?.id}
        onChange={(id) => navigate({ to: "/", search: { student: id } })}
      />
      {child ? (
        <ChildOverview key={child.id} child={child} />
      ) : (
        <p>{t("home.parent.noChildren")}</p>
      )}
    </Page>
  );
}

function ChildOverview({ child }: { child: Person & { left?: true | undefined } }) {
  const { t } = useTranslation();
  const me = useMe();
  const grades = useStudentGrades(child.id);
  const todo = useTodo(child.id);
  const attendance = useStudentAttendance(child.id);
  // Nothing is asked about a child who left: past records stay, without actions.
  const absence = useMyAbsence(child.id, !child.left);
  const announcements = useAnnouncements(child.id);
  const events = useEvents(me.today, addDays(me.today, 21), child.id);
  // Every child's, not only the one shown: a meeting called off today can't wait for a switch.
  const today = useEvents(me.today, me.today);
  const threads = useThreads();
  const name = firstName(child);

  const attention: AttentionItem[] = [];
  // An emergency alert from today leads, above everything about the child (#23).
  for (const a of announcements.data ?? []) {
    if (a.urgent && a.publishedAt.startsWith(me.today))
      attention.push({
        id: a.id,
        tone: "urgent",
        title: a.title,
        detail: a.body,
      });
  }
  attention.push(
    ...calledOffToday(today.data, me.today, {
      title: (group) => t("home.offToday", { group }),
      open: t("home.openGroup"),
      who: (ids) =>
        me.students.flatMap((s) => (ids.includes(s.id) ? [firstName(s)] : [])).join(", "),
    }),
  );
  const unreadAboutChild = (threads.data ?? []).filter(
    (th) => th.studentId === child.id && th.unread && !th.archived,
  );
  // The office's message about today's absence is opened from the absence item, not listed twice.
  let absenceThreadId: string | undefined;
  const away = absence.data;
  // Nobody is asked for a reason the office has already written down.
  if (away?.status && (toldOffice(away) || !away.officeKnows)) {
    absenceThreadId = unreadAboutChild.find((th) => {
      const last = th.messages.at(-1);
      const from = th.participants.find((p) => p.id === last?.authorId);
      return last?.sentAt.startsWith(away.date) && from && hasRole(from, "admin");
    })?.id;
    attention.push({
      id: "absent-today",
      tone: toldOffice(away) ? "done" : "urgent",
      title: t(`home.parent.${away.status}Today`, { name }),
      body: (
        <AbsenceReason
          studentId={child.id}
          name={name}
          absence={away}
          message={
            absenceThreadId && (
              <Link
                to="/inbox"
                search={{ c: absenceThreadId }}
                className={cn(buttonVariants({ variant: "outline" }), "min-h-11")}
              >
                {t("home.parent.officeMessage")}
              </Link>
            )
          }
        />
      ),
    });
  }
  for (const th of unreadAboutChild) {
    if (th.id === absenceThreadId) continue;
    attention.push({
      id: th.id,
      tone: "info",
      title: t("home.parent.newMessage", { subject: th.subject }),
      detail: th.messages.at(-1)?.body,
      action: { label: t("home.parent.read"), link: { to: "/inbox", search: { c: th.id } } },
    });
  }
  const missing = grades.data?.reduce((n, g) => n + g.missingCount, 0) ?? 0;
  if (!child.left && missing > 0) {
    attention.push({
      id: "missing",
      tone: "warning",
      title: t("home.parent.missingWork", { name, count: missing }),
      detail: t("home.parent.missingWorkDetail"),
      action: {
        label: t("home.parent.seeGrades"),
        link: { to: "/grades", search: { student: child.id } },
      },
    });
  }

  // "Nothing needs you" only when every source answered: a failed one shows its error instead.
  const attentionSources = [
    grades,
    threads,
    announcements,
    today,
    ...(child.left ? [] : [absence]),
  ];
  const failed = attentionSources.find((q) => q.isLoadingError);
  const loadingAttention = attentionSources.some((q) => q.isPending);
  return (
    <>
      {child.left && <LeftNote>{t("home.left.child", { name })}</LeftNote>}
      <PageSection title={t("home.needsYou")}>
        {failed ? (
          <QueryError
            kind={errorKind(failed.error)}
            onRetry={() => attentionSources.filter((q) => q.isLoadingError).map((q) => q.refetch())}
          />
        ) : loadingAttention ? (
          <ListSkeleton rows={1} />
        ) : (
          <Attention items={attention} />
        )}
      </PageSection>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex flex-col gap-8">
          {!child.left && (
            <PageSection title={t("home.dueSoon", { name })}>
              {todo.data ? (
                <TodoList items={todo.data} today={me.today} limit={6} studentId={child.id} />
              ) : todo.isError ? (
                <QueryError kind={errorKind(todo.error)} onRetry={todo.refetch} />
              ) : (
                <ListSkeleton />
              )}
            </PageSection>
          )}
          <PageSection
            title={t("home.grades")}
            description={periodOn(me.school.gradingPeriods, me.today)?.name}
          >
            {grades.data ? (
              <GradeList grades={grades.data} studentId={child.id} />
            ) : grades.isError ? (
              <QueryError kind={errorKind(grades.error)} onRetry={grades.refetch} />
            ) : (
              <ListSkeleton rows={5} />
            )}
          </PageSection>
        </div>
        <div className="flex flex-col gap-8">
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
          <PageSection title={t("home.attendance")} description={t("home.thisQuarter")}>
            {attendance.data ? (
              <AttendanceSummary summary={attendance.data.summary} />
            ) : attendance.isError ? (
              <QueryError kind={errorKind(attendance.error)} onRetry={attendance.refetch} />
            ) : (
              <ListSkeleton rows={1} />
            )}
          </PageSection>
        </div>
      </div>
    </>
  );
}
