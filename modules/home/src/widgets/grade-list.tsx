import type { ClassGrade } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";

import { percent } from "@school-os/ui/lib/format";

/** One row per class: the letter grade is the loudest thing, missing work next. */
// shortcut: rows are not links until the grades screen arrives (PR 3); then link each to it.
export function GradeList({ grades }: { grades: ClassGrade[] }) {
  const { t } = useTranslation();
  return (
    <ul className="flex flex-col divide-y rounded-xl border bg-card">
      {grades.map((g) => (
        <li key={g.section.id}>
          <div className="flex items-center gap-3 p-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-secondary font-heading text-lg font-semibold text-secondary-foreground">
              {g.letter ?? "–"}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{g.section.courseName}</span>
              <span className="truncate text-sm text-muted-foreground">
                {g.percent === null ? t("grades.noneYet") : percent(g.percent)} ·{" "}
                {g.teacherNames.join(", ")}
              </span>
            </span>
            {g.missingCount > 0 && (
              <Badge variant="destructive">{t("grades.missing", { count: g.missingCount })}</Badge>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
