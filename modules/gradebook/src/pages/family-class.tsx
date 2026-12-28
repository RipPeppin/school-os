import { Link } from "@tanstack/react-router";
import { errorKind, hasRole, type ClassPage } from "@school-os/contract";
import { BookOpenIcon, CalculatorIcon, ChevronRightIcon, MessagesSquareIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@school-os/ui/components/breadcrumb";
import { TodoList } from "@school-os/module-home";
import { IconTile } from "@school-os/ui/components/icon-tile";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { WorkKindIcon } from "@school-os/ui/components/work-kind";
import { firstName, longDate, shortDate } from "@school-os/ui/lib/format";
import { cn } from "@school-os/ui/lib/utils";

import { GradeTrendChart } from "../charts.tsx";
import { ClassPageWait, Grade } from "../class-grade.tsx";
import { useClassPage, useGradeTrend, useMe, useTodo } from "../hooks.ts";

const rowClass =
  "flex min-h-11 items-center gap-3 p-3 large-text:flex-wrap outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const rowsClass = "flex flex-col divide-y overflow-hidden rounded-xl border bg-card";

/**
 * One class for a student, or a parent's child (issue 799): the grade first, then what can still be
 * turned in, then the scores. The server gives only that student's own results.
 */
export function FamilyClassPage({
  sectionId,
  studentId,
}: {
  sectionId: string;
  studentId: string;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const query = useClassPage(studentId, sectionId);
  const own = hasRole(me.person, "student") && studentId === me.person.id;
  const child = own ? undefined : me.students.find((s) => s.id === studentId);
  // Units and discussions are closed to a student who left (issue 925).
  const gone = me.students.find((s) => s.id === studentId)?.left;
  const data = query.data;
  if (!data) return <ClassPageWait query={query} />;
  const { section } = data;
  const teacher = data.teacherNames.join(", ");
  // Staff reading one student's record: nothing here asks them to act for the student (issue 947).
  const staff = data.student;
  const left = gone ?? staff !== undefined;
  return (
    <Page width="narrow">
      <Breadcrumb aria-label={t("classes.breadcrumb")}>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink
              className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
              render={
                staff ? (
                  <Link to="/classes/$sectionId/people" params={{ sectionId: section.id }} />
                ) : (
                  <Link to="/classes" search={{ student: own ? undefined : studentId }} />
                )
              }
            >
              {staff ? section.courseName : t("nav.classes")}
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="rtl:[&>svg]:rotate-180" />
          <BreadcrumbItem>
            <BreadcrumbPage>{staff?.name ?? section.courseName}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <PageHeader
        title={staff?.name ?? section.courseName}
        description={
          staff
            ? [
                section.courseName,
                staff.lastDay && t("classes.people.lastDay", { date: longDate(staff.lastDay) }),
              ]
                .filter(Boolean)
                .join(" · ")
            : child
              ? t("classes.family.childTaughtBy", { child: firstName(child), teacher })
              : t("classes.family.taughtBy", { teacher })
        }
      />
      <div className="flex flex-col gap-3">
        <Grade data={data} />
        <Link
          to="/classes/$sectionId/student/$studentId/grade"
          params={{ sectionId: section.id, studentId }}
          className={cn(rowClass, "rounded-xl border bg-card")}
        >
          <IconTile icon={CalculatorIcon} tone="quiet" />
          <RowText name={t("classes.workings.title")} meta={t("classes.workings.detail")} />
          <Arrow />
        </Link>
      </div>
      {data.missing.length > 0 && (
        <PageSection
          title={t(left ? "classes.family.missing" : "classes.family.stillToTurnIn")}
          description={left ? undefined : t("classes.family.raiseFirst")}
        >
          <ul className={rowsClass}>
            {data.missing.map(({ lineItem, turnIn, comment }) => (
              <WorkRow
                key={lineItem.id}
                lineItem={lineItem}
                studentId={studentId}
                meta={`${t(`work.kind.${lineItem.kind}`)} · ${t("classes.family.wasDue", {
                  date: shortDate(lineItem.dueAt),
                })}`}
                note={
                  turnIn === "handedIn"
                    ? t("classes.family.cameInLate")
                    : left
                      ? undefined
                      : t(
                          turnIn === "online"
                            ? own
                              ? "classes.family.canTurnInSelf"
                              : "classes.family.canTurnIn"
                            : own
                              ? "classes.family.askSelf"
                              : "classes.family.ask",
                        )
                }
                end={<Badge variant="destructive">{t("classes.family.missing")}</Badge>}
                comment={comment}
              />
            ))}
          </ul>
        </PageSection>
      )}
      {!left && (
        <DueNext
          sectionId={section.id}
          studentId={studentId}
          childId={own ? undefined : studentId}
        />
      )}
      {data.percent !== null && (
        <Trend sectionId={section.id} studentId={studentId} course={section.courseName} />
      )}
      <PageSection title={t("classes.family.scores")}>
        {data.scores.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("classes.family.noScores")}</p>
        ) : (
          <ul className={rowsClass}>
            {data.scores.map(({ lineItem, score, beforePenalty, late, comment }) => (
              <WorkRow
                key={lineItem.id}
                lineItem={lineItem}
                studentId={studentId}
                meta={[
                  t(`work.kind.${lineItem.kind}`),
                  shortDate(lineItem.dueAt),
                  late && t("classes.family.turnedInLate"),
                  beforePenalty !== null &&
                    t("classes.grades.latePenalty", { score: beforePenalty }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                end={
                  <span className="font-semibold tabular-nums">
                    {score === null ? (
                      t("classes.family.excused")
                    ) : (
                      <bdi dir="ltr">
                        {score} / {lineItem.pointsPossible}
                      </bdi>
                    )}
                  </span>
                }
                comment={comment}
              />
            ))}
          </ul>
        )}
      </PageSection>
      {!left && (
        <PageSection title={t("classes.family.about")}>
          <ul className={rowsClass}>
            <li>
              <Link
                to="/units"
                search={{ student: own ? undefined : studentId, class: section.id }}
                className={rowClass}
              >
                <IconTile icon={BookOpenIcon} tone="quiet" />
                <RowText name={t("classes.family.units")} meta={t("classes.family.unitsDetail")} />
                <Arrow />
              </Link>
            </li>
            {own && (
              <li>
                <Link to="/discussions" search={{ class: section.id }} className={rowClass}>
                  <IconTile icon={MessagesSquareIcon} tone="quiet" />
                  <RowText
                    name={t("classes.family.discussions")}
                    meta={t("classes.family.discussionsDetail")}
                  />
                  <Arrow />
                </Link>
              </li>
            )}
          </ul>
        </PageSection>
      )}
    </Page>
  );
}

/** What is due next in this class. Missing work has its own section above. */
function DueNext({
  sectionId,
  studentId,
  childId,
}: {
  sectionId: string;
  studentId: string;
  /** Set for a parent, so links keep the child. */
  childId: string | undefined;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const todo = useTodo(studentId);
  const next = todo.data?.filter(
    (x) => x.section.id === sectionId && x.result?.status !== "missing",
  );
  return (
    <PageSection
      title={t("classes.family.dueNext")}
      description={next?.length ? t("classes.family.dueNextDetail") : undefined}
    >
      {!next ? (
        todo.isError ? (
          <QueryError kind={errorKind(todo.error)} onRetry={todo.refetch} />
        ) : (
          <ListSkeleton rows={2} />
        )
      ) : next.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("classes.family.nothingDue")}</p>
      ) : (
        <TodoList items={next} today={me.today} studentId={childId} />
      )}
    </PageSection>
  );
}

/** How the grade moved over the quarter. */
function Trend({
  sectionId,
  studentId,
  course,
}: {
  sectionId: string;
  studentId: string;
  course: string;
}) {
  const { t } = useTranslation();
  const trend = useGradeTrend(studentId);
  const points = trend.data?.find((x) => x.sectionId === sectionId)?.points;
  return (
    <PageSection title={t("classes.family.trend")}>
      {!trend.data ? (
        trend.isError ? (
          <QueryError kind={errorKind(trend.error)} onRetry={trend.refetch} />
        ) : (
          <ListSkeleton rows={2} />
        )
      ) : points && points.length > 1 ? (
        <GradeTrendChart points={points} label={t("classes.grades.trendLabel", { course })} />
      ) : (
        <p className="text-sm text-muted-foreground">{t("classes.grades.trendSoon")}</p>
      )}
    </PageSection>
  );
}

/** A piece of work that opens its page, with the teacher's comment under it. */
function WorkRow({
  lineItem,
  studentId,
  meta,
  note,
  end,
  comment,
}: {
  lineItem: ClassPage["scores"][number]["lineItem"];
  studentId: string;
  meta: string;
  note?: string | undefined;
  end: ReactNode;
  comment: ClassPage["scores"][number]["comment"];
}) {
  const { t } = useTranslation();
  return (
    <li>
      <Link
        to="/work/$assignmentId"
        params={{ assignmentId: lineItem.id }}
        search={{ student: studentId }}
        className={rowClass}
      >
        <WorkKindIcon kind={lineItem.kind} />
        <RowText name={<span dir="auto">{lineItem.title}</span>} meta={meta}>
          {note && <span className="text-sm">{note}</span>}
        </RowText>
        {end}
        <Arrow />
      </Link>
      {comment && (
        <p className="px-3 pb-3 text-sm">
          <span className="font-medium">
            <bdi>{comment.by ?? t("classes.family.teachersComment")}</bdi>:{" "}
          </span>
          <span className="whitespace-pre-wrap" dir="auto">
            {comment.text}
          </span>
        </p>
      )}
    </li>
  );
}

function RowText({
  name,
  meta,
  children,
}: {
  name: ReactNode;
  meta: string;
  children?: ReactNode;
}) {
  return (
    <span className="flex min-w-0 flex-1 flex-col large-text:min-w-24">
      <span className="font-medium break-words">{name}</span>
      <span className="text-sm text-muted-foreground">{meta}</span>
      {children}
    </span>
  );
}

function Arrow() {
  return (
    <ChevronRightIcon
      className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"
      aria-hidden
    />
  );
}
