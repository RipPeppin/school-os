import {
  COVERAGE_STATES,
  type CoverageState,
  type CoveredStandard,
  errorKind,
  type SectionId,
  type TaggedWork,
} from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, LibraryIcon } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@school-os/ui/components/empty";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { coverageIcon } from "@school-os/ui/lib/icons";

import { ShowMore, StandardGroups } from "../components/groups.tsx";
import { SetNotices, StandardText } from "../components/list.tsx";
import { useCoverage } from "../hooks.ts";

/** Which standards a class has assessed, taught, planned or not covered (issue 608), for its teachers and admins. */
export function ClassCoveragePage({ sectionId }: { sectionId: SectionId }) {
  const { t } = useTranslation();
  const coverage = useCoverage(sectionId);
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link
        to="/classes/$sectionId/units"
        params={{ sectionId }}
        className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:underline"
      >
        <ArrowLeftIcon className="size-4 rtl:rotate-180" aria-hidden />
        {t("standards.coverage.back")}
      </Link>
      <PageSection
        title={t("standards.coverage.title")}
        description={t("standards.coverage.description")}
      >
        {/* The last answer stays on screen; a failed "Show more" says so at its button. */}
        {coverage.isRefetchError && (
          <QueryError kind={errorKind(coverage.error)} onRetry={coverage.refetch} />
        )}
        {coverage.data ? (
          <Coverage sectionId={sectionId} coverage={coverage} pages={coverage.data.pages} />
        ) : coverage.isError ? (
          <QueryError kind={errorKind(coverage.error)} onRetry={coverage.refetch} />
        ) : (
          <ListSkeleton rows={4} announce />
        )}
      </PageSection>
    </div>
  );
}

type Query = ReturnType<typeof useCoverage>;

function Coverage({
  sectionId,
  coverage,
  pages,
}: {
  sectionId: SectionId;
  coverage: Query;
  pages: NonNullable<Query["data"]>["pages"];
}) {
  const { t } = useTranslation();
  const id = useId();
  const [first] = pages;
  const standards = pages.flatMap((page) => page.standards);
  if (!first || standards.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LibraryIcon />
          </EmptyMedia>
          <EmptyTitle>{t("standards.coverage.none")}</EmptyTitle>
          <EmptyDescription>{t("standards.coverage.noneHelp")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  const { counts, forClass } = first;
  const untagged = counts.assessed + counts.taught + counts.planned === 0;
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {COVERAGE_STATES.map((state) => (
          <div key={state} className="flex flex-col gap-1 rounded-lg border bg-card p-3">
            <dt>
              <StateBadge state={state} />
            </dt>
            <dd className="text-2xl font-semibold tabular-nums">{counts[state]}</dd>
            <dd className="text-xs text-muted-foreground">
              {t(`standards.coverage.means.${state}`)}
            </dd>
          </div>
        ))}
      </dl>
      {untagged ? (
        <div className="flex flex-col gap-1 rounded-lg border bg-card p-3 text-sm">
          <p className="font-medium">{t("standards.coverage.untagged")}</p>
          <p className="text-muted-foreground">{t("standards.coverage.untaggedHelp")}</p>
        </div>
      ) : (
        !forClass && (
          <p className="text-sm text-muted-foreground">{t("standards.coverage.noMatch")}</p>
        )
      )}
      <StandardGroups
        id={id}
        standards={standards}
        renderItem={(standard) => (
          <CoverageRow
            key={standard.id}
            id={`${id}-${standard.id}`}
            sectionId={sectionId}
            standard={standard}
          />
        )}
      />
      <ShowMore id={id} found={coverage} standards={standards} />
      <SetNotices standards={standards} />
    </>
  );
}

function StateBadge({ state }: { state: CoverageState }) {
  const { t } = useTranslation();
  const Icon = coverageIcon[state];
  return (
    <Badge variant={state === "notCovered" ? "outline" : "secondary"}>
      <Icon aria-hidden data-icon="inline-start" />
      {t(`standards.coverage.state.${state}`)}
    </Badge>
  );
}

function CoverageRow({
  id,
  sectionId,
  standard,
}: {
  id: string;
  sectionId: SectionId;
  standard: CoveredStandard;
}) {
  const { t } = useTranslation();
  return (
    <li id={id} tabIndex={-1} className="flex flex-col gap-2 border-b pb-3 last:border-b-0">
      <StandardText {...standard} />
      <div className="flex flex-wrap gap-2">
        <StateBadge state={standard.state} />
        {!standard.active && <Badge variant="outline">{t("standards.coverage.setOff")}</Badge>}
      </div>
      {standard.work.length > 0 && (
        <ul aria-label={t("standards.coverage.work")} className="flex flex-col gap-1 text-sm">
          {standard.work.map((work) => (
            <li key={`${work.kind}-${work.id}`} className="flex flex-wrap items-center gap-x-2">
              <span className="text-muted-foreground">{t(`standards.coverage.${work.kind}`)}</span>
              <WorkTitle work={work} sectionId={sectionId} />
              {work.kind === "unit" && work.hidden && (
                <Badge variant="outline">{t("units.hiddenBadge")}</Badge>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

const link =
  "min-w-0 break-words text-primary underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring";

function WorkTitle({ work, sectionId }: { work: TaggedWork; sectionId: SectionId }) {
  if (work.kind === "assignment")
    return (
      <Link
        to="/classes/$sectionId/assignments/$assignmentId"
        params={{ sectionId, assignmentId: work.id }}
        className={link}
        dir="auto"
      >
        {work.title}
      </Link>
    );
  return (
    <Link
      to="/classes/$sectionId/units"
      params={{ sectionId }}
      hash={`unit-${work.id}`}
      className={link}
      dir="auto"
    >
      {work.title}
    </Link>
  );
}
