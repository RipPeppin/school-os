import { Link } from "@tanstack/react-router";
import { errorKind, hasRole, type ClassPage } from "@school-os/contract";
import { BookOpenIcon, ChevronRightIcon, MessagesSquareIcon } from "lucide-react";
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
import { Card, CardContent } from "@school-os/ui/components/card";
import { IconTile } from "@school-os/ui/components/icon-tile";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { WorkKindIcon } from "@school-os/ui/components/work-kind";
import { firstName, longDate, percent, shortDate } from "@school-os/ui/lib/format";

import { useClassPage, useMe } from "../hooks.ts";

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
  const back = { student: studentId };
  // Units and discussions are closed to a student who left (issue 925).
  const gone = me.students.find((s) => s.id === studentId)?.left;
  const data = query.data;
  if (!data) {
    if (!query.isError) return <ListSkeleton rows={6} />;
    const kind = errorKind(query.error);
    return kind === "notFound" || kind === "forbidden" ? (
      <Page width="narrow">
        <PageHeader title={t("classes.notFound.title")} />
        <p role="alert">{t("classes.notFound.detail")}</p>
        <Link to="/grades" className="underline underline-offset-4">
          {t("classes.notFound.back")}
        </Link>
      </Page>
    ) : (
      <QueryError kind={kind} onRetry={query.refetch} />
    );
  }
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
            {/* shortcut: Classes is today's Grades page for families; point at /classes with issue 800. */}
            <BreadcrumbLink
              className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
              render={
                staff ? (
                  <Link to="/classes/$sectionId/people" params={{ sectionId: section.id }} />
                ) : (
                  <Link to="/grades" search={{ ...back, class: section.id }} />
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
      <Grade data={data} />
      {data.missing.length > 0 && (
        <PageSection title={t(left ? "classes.family.missing" : "classes.family.stillToTurnIn")}>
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

/** The answer the person came for: the letter and percent, and a move of 5 points or more. */
function Grade({ data }: { data: ClassPage }) {
  const { t } = useTranslation();
  const { percent: value, letter, change } = data;
  return (
    <Card>
      <CardContent>
        <section aria-label={t("classes.family.gradeLabel")} className="flex flex-col gap-2">
          {value === null ? (
            <p className="text-3xl font-semibold">{t("classes.family.notGraded")}</p>
          ) : (
            <p className="flex items-baseline gap-4 large-text:flex-wrap">
              <span className="text-6xl font-semibold">{letter}</span>
              <span className="text-3xl tabular-nums">{percent(value)}</span>
            </p>
          )}
          {value !== null && change !== null && Math.abs(change) >= 5 && (
            <p className="text-muted-foreground">
              {t(change > 0 ? "classes.family.up" : "classes.family.down", {
                count: Math.round(Math.abs(change)),
              })}
            </p>
          )}
        </section>
      </CardContent>
    </Card>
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
