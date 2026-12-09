import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { buttonVariants } from "@school-os/ui/components/button";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageHeader } from "@school-os/ui/components/page";
import { clock, gradeName } from "@school-os/ui/lib/format";

import { useSections } from "../hooks.ts";

/** A teacher's classes, each with its gradebook, attendance and overview one tap away. */
export function ClassesPage() {
  const { t } = useTranslation();
  const sections = useSections();
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("classes.title")} />
      {!sections.data ? (
        <ListSkeleton rows={5} />
      ) : sections.data.length === 0 ? (
        <p className="text-muted-foreground">{t("classes.none")}</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {sections.data.map((s) => {
            const params = { sectionId: s.id };
            return (
              <li key={s.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
                <div className="flex flex-col">
                  <Link
                    to="/classes/$sectionId"
                    params={params}
                    className="font-heading text-lg font-semibold hover:underline"
                  >
                    {s.courseName}
                  </Link>
                  <span className="text-sm text-muted-foreground">
                    {gradeName(s.gradeLevel)} · {s.room} · {clock(s.startsAt)} ·{" "}
                    {t("classes.students", { count: s.studentIds.length })}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to="/classes/$sectionId/grades"
                    params={params}
                    className={buttonVariants({ size: "sm" })}
                  >
                    {t("classes.tabs.grades")}
                  </Link>
                  <Link
                    to="/classes/$sectionId/attendance"
                    params={params}
                    className={buttonVariants({ size: "sm", variant: "outline" })}
                  >
                    {t("classes.tabs.attendance")}
                  </Link>
                  <Link
                    to="/classes/$sectionId"
                    params={params}
                    className={buttonVariants({ size: "sm", variant: "outline" })}
                  >
                    {t("classes.tabs.home")}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
