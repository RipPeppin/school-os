import { Link } from "@tanstack/react-router";
import { errorKind, type ClassPage } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { Card, CardContent } from "@school-os/ui/components/card";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { Page, PageHeader } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { percent } from "@school-os/ui/lib/format";

import type { useClassPage } from "./hooks.ts";

/** What a student's pages for one class show until the class is there, or why it never will be. */
export function ClassPageWait({ query }: { query: ReturnType<typeof useClassPage> }) {
  const { t } = useTranslation();
  if (!query.isError) return <ListSkeleton rows={6} />;
  const kind = errorKind(query.error);
  return kind === "notFound" || kind === "forbidden" ? (
    <Page width="narrow">
      <PageHeader title={t("classes.notFound.title")} />
      <p role="alert">{t("classes.notFound.detail")}</p>
      <Link to="/classes" className="underline underline-offset-4">
        {t("classes.notFound.back")}
      </Link>
    </Page>
  ) : (
    <QueryError kind={kind} onRetry={query.refetch} />
  );
}

/** The answer the person came for: the letter and percent, and a move of 5 points or more. */
export function Grade({ data }: { data: ClassPage }) {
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
