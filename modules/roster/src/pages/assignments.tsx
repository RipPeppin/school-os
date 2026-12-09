import { useTranslation } from "react-i18next";
import { WorkKindIcon } from "@school-os/ui/components/work-kind";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { shortDate } from "@school-os/ui/lib/format";

import { useClassWork } from "../hooks.ts";

const turnedIn = new Set(["submitted", "graded", "late"]);

/** The class's Assignments tab: newest due date first, with how many students turned each in. */
export function AssignmentsPage({ sectionId }: { sectionId: string }) {
  const { t } = useTranslation();
  const work = useClassWork(sectionId);
  if (!work.data) return <ListSkeleton rows={6} />;
  const { lineItems, results, students } = work.data;
  return (
    <PageSection title={t("classes.tabs.assignments")} className="max-w-3xl">
      {lineItems.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("classes.assignments.none")}</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {lineItems.toReversed().map((item) => {
            const done = results.filter(
              (r) => r.lineItemId === item.id && turnedIn.has(r.status),
            ).length;
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3">
                <WorkKindIcon kind={item.kind} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium" dir="auto">
                    {item.title}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {t(`work.kind.${item.kind}`)} ·{" "}
                    {t("classes.assignments.due", { date: shortDate(item.dueAt) })} ·{" "}
                    {t("classes.assignments.outOf", { points: item.pointsPossible })}
                  </span>
                </span>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {t("classes.assignments.turnedIn", { done, total: students.length })}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </PageSection>
  );
}
