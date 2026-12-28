import type { ClassGrade } from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";

import { percent } from "@school-os/ui/lib/format";

/** One row per class: the letter grade is the loudest thing, missing work next. */
export function GradeList({
  grades,
  studentId,
}: {
  grades: ClassGrade[];
  /** Whose grades they are: each row opens this student's page for the class. */
  studentId: string;
}) {
  const { t } = useTranslation();
  return (
    <ul className="@container flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
      {grades.map((g) => (
        <li key={g.section.id}>
          <Link
            to="/classes/$sectionId/student/$studentId"
            params={{ sectionId: g.section.id, studentId }}
            className="flex items-center gap-3 p-3 outline-none large-text:@max-[12em]:flex-wrap hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-secondary text-lg font-semibold text-secondary-foreground">
              {g.letter ?? "–"}
            </span>
            {/* Names wrap: cut short in Arabic, an English one loses its first letters. */}
            <span className="flex min-w-0 flex-1 flex-col break-words large-text:@max-[12em]:basis-full">
              <span className="font-medium">
                <bdi>{g.section.courseName}</bdi>
              </span>
              <span className="text-sm text-muted-foreground">
                {g.percent === null ? t("grades.noneYet") : percent(g.percent)} ·{" "}
                <bdi>{g.teacherNames.join(", ")}</bdi>
              </span>
            </span>
            {g.missingCount > 0 && (
              <Badge variant="destructive">{t("grades.missing", { count: g.missingCount })}</Badge>
            )}
            <ChevronRightIcon
              className="size-4 shrink-0 text-muted-foreground large-text:@max-[12em]:hidden rtl:rotate-180"
              aria-hidden
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
