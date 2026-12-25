import { errorKind } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { WorkKindIcon } from "@school-os/ui/components/work-kind";
import { Badge } from "@school-os/ui/components/badge";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { percent, personName } from "@school-os/ui/lib/format";

import { DistributionChart } from "../charts.tsx";
import { useClassGlance } from "../hooks.ts";

/**
 * "Class at a glance", the class's first tab: who is falling behind comes first because it is the
 * one thing a teacher acts on; the grade spread and hardest work explain why.
 */
export function GlancePage({ sectionId }: { sectionId: string }) {
  const { t } = useTranslation();
  const glance = useClassGlance(sectionId);
  const data = glance.data;
  if (!data)
    return glance.isError ? (
      <QueryError kind={errorKind(glance.error)} onRetry={glance.refetch} />
    ) : (
      <ListSkeleton rows={6} />
    );

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
      <PageSection
        title={t("classes.glance.behind")}
        description={t("classes.glance.behindDetail")}
      >
        {data.struggling.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("classes.glance.nobodyBehind")}</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-xl border bg-card">
            {data.struggling.map(({ student, percent: p, missing }) => (
              <li key={student.id} className="flex items-center gap-3 p-3 large-text:flex-wrap">
                <span className="min-w-0 flex-1 truncate font-medium large-text:min-w-24 large-text:whitespace-normal">
                  {personName(student)}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {p === null ? t("classes.grades.noneYet") : percent(p)}
                </span>
                {missing > 0 && (
                  <Badge variant="destructive">
                    {t("classes.grades.missing", { count: missing })}
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </PageSection>
      <PageSection title={t("classes.glance.spread")}>
        <DistributionChart rows={data.distribution} label={t("classes.glance.spreadLabel")} />
        <p className="text-sm text-muted-foreground">
          {data.distribution.map((d) => `${d.letter}: ${d.count}`).join(" · ")}
        </p>
      </PageSection>
      <PageSection
        title={t("classes.glance.hardest")}
        description={t("classes.glance.hardestDetail")}
      >
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {data.hardest.map(({ lineItem, averagePercent }) => (
            <li key={lineItem.id} className="flex items-center gap-3 p-3 large-text:flex-wrap">
              <WorkKindIcon kind={lineItem.kind} />
              <span className="flex min-w-0 flex-1 flex-col large-text:min-w-24">
                <span className="truncate font-medium" dir="auto">
                  {lineItem.title}
                </span>
                <span className="text-sm text-muted-foreground">
                  {t(`work.kind.${lineItem.kind}`)}
                </span>
              </span>
              <span className="font-medium tabular-nums">
                {t("classes.glance.average", { value: averagePercent })}
              </span>
            </li>
          ))}
        </ul>
      </PageSection>
      <PageSection title={t("classes.glance.missing")}>
        {data.missingByItem.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("classes.glance.noMissing")}</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-xl border bg-card">
            {data.missingByItem.slice(0, 5).map(({ lineItem, missing }) => (
              <li key={lineItem.id} className="flex items-center gap-3 p-3 large-text:flex-wrap">
                <WorkKindIcon kind={lineItem.kind} />
                <span className="flex min-w-0 flex-1 flex-col large-text:min-w-24">
                  <span className="truncate font-medium" dir="auto">
                    {lineItem.title}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {t(`work.kind.${lineItem.kind}`)}
                  </span>
                </span>
                <Badge variant="destructive">
                  {t("classes.grades.missing", { count: missing })}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </PageSection>
    </div>
  );
}
