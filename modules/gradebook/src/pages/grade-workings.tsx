import { Link } from "@tanstack/react-router";
import { type GradeWorkings, hasRole } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@school-os/ui/components/breadcrumb";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { firstName, percent } from "@school-os/ui/lib/format";

import { ClassPageWait, Grade } from "../class-grade.tsx";
import { useClassPage, useMe } from "../hooks.ts";

const crumbClass = "inline-flex min-h-11 items-center underline-offset-4 hover:underline";

/**
 * How one student's grade in one class is worked out (issue 801), for the student, their parents and
 * the class's staff. It reads the class page's own answer, so the two can't show different grades.
 */
export function GradeWorkingsPage({
  sectionId,
  studentId,
}: {
  sectionId: string;
  studentId: string;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const query = useClassPage(studentId, sectionId);
  const data = query.data;
  if (!data) return <ClassPageWait query={query} />;
  const { section, student: staff, workings } = data;
  const own = hasRole(me.person, "student") && studentId === me.person.id;
  const child = own ? undefined : me.students.find((s) => s.id === studentId);
  const who = staff?.name ?? (child && firstName(child));
  return (
    <Page width="narrow">
      <Breadcrumb aria-label={t("classes.breadcrumb")}>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink
              className={crumbClass}
              render={
                staff ? (
                  <Link to="/classes/$sectionId/grades" params={{ sectionId: section.id }} />
                ) : (
                  <Link to="/classes" search={{ student: own ? undefined : studentId }} />
                )
              }
            >
              {staff ? t("classes.tabs.grades") : t("nav.classes")}
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="rtl:[&>svg]:rotate-180" />
          <BreadcrumbItem>
            <BreadcrumbLink
              className={crumbClass}
              render={
                <Link
                  to="/classes/$sectionId/student/$studentId"
                  params={{ sectionId: section.id, studentId }}
                />
              }
            >
              {staff?.name ?? section.courseName}
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="rtl:[&>svg]:rotate-180" />
          <BreadcrumbItem>
            <BreadcrumbPage>{t("classes.workings.title")}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <PageHeader
        title={t("classes.workings.title")}
        description={[who, section.courseName].filter(Boolean).join(" · ")}
      />
      <Grade data={data} />
      {workings ? (
        <>
          {/* Only staff get both numbers. */}
          {workings.percent !== data.percent && (
            <p>
              {t("classes.workings.finalGrade")}{" "}
              {workings.percent !== null &&
                t("classes.workings.scoresCome", { average: percent(workings.percent) })}
            </p>
          )}
          {!!staff?.heldScores && <p>{t("classes.workings.held", { count: staff.heldScores })}</p>}
          <WhatCounts workings={workings} />
        </>
      ) : (
        <p>{t("classes.workings.teacherGives")}</p>
      )}
    </Page>
  );
}

function WhatCounts({ workings: { percent: total, parts } }: { workings: GradeWorkings }) {
  const { t } = useTranslation();
  return (
    <PageSection
      title={t("classes.workings.whatCounts")}
      description={t(
        parts.length > 1 ? "classes.workings.weighted" : "classes.workings.pointsOnly",
      )}
    >
      <ul className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
        {parts.map(({ id, name, share, shareNow, points, reasons }) => {
          const all = percent(share * 100);
          const now = percent(shareNow * 100);
          return (
            <li key={id} className="flex flex-col gap-2 p-3">
              <div className="flex items-start gap-3 large-text:flex-wrap">
                <div className="flex min-w-0 flex-1 flex-col large-text:min-w-24">
                  <span className="font-medium break-words">
                    <bdi>{name}</bdi>
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {share === 0
                      ? t("classes.workings.noShare")
                      : points && now !== all
                        ? t("classes.workings.shareNow", { now, all })
                        : t("classes.workings.share", { all })}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {points
                      ? t("classes.workings.points", points)
                      : t(
                          total === null
                            ? "classes.workings.noScores"
                            : "classes.workings.noScoresYet",
                        )}
                  </span>
                </div>
                {points && (
                  <span className="font-semibold tabular-nums">{percent(points.percent)}</span>
                )}
              </div>
              {reasons.length > 0 && (
                <ul className="flex flex-col gap-1 text-sm">
                  {reasons.map((reason) => (
                    <li key={`${reason.lineItemId}-${reason.kind}`}>
                      {t(`classes.workings.reason.${reason.kind}`, { ...reason })}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </PageSection>
  );
}
