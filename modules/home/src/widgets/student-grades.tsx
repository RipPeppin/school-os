import { errorKind } from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { WorkKindIcon } from "@school-os/ui/components/work-kind";
import { relativeDay } from "@school-os/ui/lib/format";

import { useMe, useStudentHome } from "../hooks.ts";

/** A student's newest scores, in a quieter style than what needs them. */
export default function StudentGrades() {
  const { t } = useTranslation();
  const me = useMe();
  const { data, isError, error, refetch } = useStudentHome();
  return (
    <PageSection title={t("home.student.recentGrades")}>
      {!data ? (
        isError ? (
          <QueryError kind={errorKind(error)} onRetry={refetch} />
        ) : (
          <ListSkeleton />
        )
      ) : data.recentGrades.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("grades.noneYet")}</p>
      ) : (
        <ul className="@container flex flex-col divide-y border-y">
          {data.recentGrades.map(({ lineItem, result, counted, course, sectionId }) => (
            <li key={result.id}>
              <Link
                to="/classes/$sectionId/student/$studentId"
                params={{ sectionId, studentId: me.person.id }}
                className="flex min-h-11 items-center gap-3 px-1 py-3 outline-none large-text:@max-[12em]:flex-wrap hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <WorkKindIcon kind={lineItem.kind} />
                <span className="flex min-w-0 flex-1 flex-col wrap-anywhere large-text:@max-[12em]:basis-full">
                  <span className="font-medium">
                    <bdi>{lineItem.title}</bdi>
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {t(`work.kind.${lineItem.kind}`)} · <bdi>{course}</bdi> ·{" "}
                    {result.gradedAt && relativeDay(result.gradedAt, me.today)}
                  </span>
                </span>
                <bdi dir="ltr" className="shrink-0 font-semibold tabular-nums">
                  {counted.score ?? "–"}/{lineItem.pointsPossible}
                </bdi>
                {counted.late && <Badge variant="warning">{t("grades.late")}</Badge>}
                <ChevronRightIcon
                  className="size-4 shrink-0 text-muted-foreground large-text:@max-[12em]:hidden rtl:rotate-180"
                  aria-hidden
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageSection>
  );
}
