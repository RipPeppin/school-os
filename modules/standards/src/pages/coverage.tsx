import {
  COVERAGE_STATES,
  type CoverageState,
  type CoveredStandard,
  errorKind,
  type SectionId,
  type TaggedWork,
} from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, ChevronRightIcon, LibraryIcon } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { Card, CardContent } from "@school-os/ui/components/card";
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
        className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:underline max-sm:min-h-11"
      >
        <ArrowLeftIcon className="size-4 rtl:rotate-180" aria-hidden />
        {t("standards.coverage.back")}
      </Link>
      <PageSection
        title={t("standards.coverage.title")}
        description={t("standards.coverage.description")}
      >
        {/* The last answer stays on screen; a failed "Show more" says so at its button. */}
        {coverage.data && coverage.isRefetchError && (
          <div className="flex flex-col gap-1">
            <QueryError kind={errorKind(coverage.error)} onRetry={coverage.refetch} />
            <p className="text-sm text-muted-foreground">{t("standards.coverage.old")}</p>
          </div>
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
      <Card>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {COVERAGE_STATES.map((state) => (
              <div key={state} className="flex flex-col gap-1">
                <dt>
                  <StateName state={state} />
                </dt>
                <dd className="text-3xl font-semibold tabular-nums">{counts[state]}</dd>
                <dd className="text-xs text-muted-foreground">
                  {t(`standards.coverage.means.${state}`)}
                </dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      {untagged ? (
        <div className="flex flex-col gap-1 text-sm">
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

/** Every row has a state, so it is gray words with an icon, not a tag (docs/design-system.md). */
function StateName({ state }: { state: CoverageState }) {
  const { t } = useTranslation();
  const Icon = coverageIcon[state];
  return (
    <span className="inline-flex items-center large-text:flex-wrap gap-1 text-sm text-muted-foreground">
      <Icon className="size-4 shrink-0" aria-hidden />
      {t(`standards.coverage.state.${state}`)}
    </span>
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
    <li id={id} tabIndex={-1} className="flex flex-col gap-1 border-b pb-3 last:border-b-0">
      <StandardText {...standard} />
      <p className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
        <StateName state={standard.state} />
        {!standard.active && <span>· {t("standards.coverage.setOff")}</span>}
      </p>
      {standard.work.length > 0 && (
        <ul aria-label={t("standards.coverage.work")} className="flex flex-col">
          {standard.work.map((work) => (
            <li key={`${work.kind}-${work.id}`}>
              <WorkRow work={work} sectionId={sectionId} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

const workRow =
  "-mx-2 flex max-sm:-mx-[min(0.5rem,var(--gutter,0.5rem))] items-center gap-2 rounded-md px-2 py-1 text-sm outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11";

/** A unit or an assignment with the standard. The row opens it. */
function WorkRow({ work, sectionId }: { work: TaggedWork; sectionId: SectionId }) {
  const { t } = useTranslation();
  const row = (
    <>
      <span className="min-w-0 flex-1 break-words">
        <span className="text-muted-foreground">{t(`standards.coverage.${work.kind}`)}</span>{" "}
        <bdi>{work.title}</bdi>
      </span>
      {work.kind === "unit" && work.hidden && (
        <Badge variant="outline">{t("units.hiddenBadge")}</Badge>
      )}
      <ChevronRightIcon
        className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"
        aria-hidden
      />
    </>
  );
  return work.kind === "assignment" ? (
    <Link
      to="/classes/$sectionId/assignments/$assignmentId"
      params={{ sectionId, assignmentId: work.id }}
      className={workRow}
    >
      {row}
    </Link>
  ) : (
    <Link
      to="/classes/$sectionId/units"
      params={{ sectionId }}
      hash={`unit-${work.id}`}
      className={workRow}
    >
      {row}
    </Link>
  );
}
