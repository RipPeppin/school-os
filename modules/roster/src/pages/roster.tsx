import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { Link } from "@tanstack/react-router";
import { ChevronRightIcon, UsersIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorKind, mayInClass, type RosterEntry } from "@school-os/contract";
import { Badge } from "@school-os/ui/components/badge";
import { Avatar, AvatarFallback } from "@school-os/ui/components/avatar";
import {
  DataTable,
  DataTableColumnHeader,
  DataTableSearch,
} from "@school-os/ui/components/data-table";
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
import { initials, longDate, monthDay, personName } from "@school-os/ui/lib/format";

import { useDeparted, useMe, useRoster, useSections } from "../hooks.ts";

const features = tableFeatures({
  columnFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  filterFns: { includesString: filterFn_includesString },
  globalFilteringFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric },
});

const col = createColumnHelper<typeof features, RosterEntry>();

/** A column title in the current language; columns are defined once, outside render. */
function Title({ k }: { k: "familyName" | "givenName" }) {
  const { t } = useTranslation();
  return t(`classes.people.${k}`);
}

/** Custody details stay with the office; staff see only where to ask (docs/privacy.md). */
function CustodyBadge() {
  const { t } = useTranslation();
  return <Badge variant="warning">{t("classes.people.custody")}</Badge>;
}

function Leaves({ day }: { day: string }) {
  const { t } = useTranslation();
  return (
    <span className="text-sm text-muted-foreground">
      {t("classes.people.leaves", { date: monthDay(day) })}
    </span>
  );
}

/**
 * Those who were in the class until they left the school, with their last day (issue 947). Their
 * work opens for staff who may see the class's work.
 */
function Departed({ sectionId }: { sectionId: string }) {
  const { t } = useTranslation();
  const me = useMe();
  const section = useSections().data?.find((s) => s.id === sectionId);
  const departed = useDeparted(sectionId);
  if (departed.isError)
    return <QueryError kind={errorKind(departed.error)} onRetry={departed.refetch} />;
  if (!departed.data?.length) return null;
  const opens = section !== undefined && mayInClass(me.person, section, "viewWork");
  return (
    <PageSection title={t("classes.people.leftTitle")}>
      <ul className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
        {departed.data.map((p) => {
          const row = (
            <>
              <Avatar aria-hidden="true">
                <AvatarFallback>{initials(p)}</AvatarFallback>
              </Avatar>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{personName(p)}</span>
                {p.lastDay && (
                  <span className="text-sm text-muted-foreground">
                    {t("classes.people.lastDay", { date: longDate(p.lastDay) })}
                  </span>
                )}
              </span>
            </>
          );
          return (
            <li key={p.id}>
              {opens ? (
                <Link
                  to="/classes/$sectionId/student/$studentId"
                  params={{ sectionId, studentId: p.id }}
                  className="flex min-h-11 items-center gap-3 p-3 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  {row}
                  <ChevronRightIcon
                    aria-hidden="true"
                    className="size-4 text-muted-foreground rtl:rotate-180"
                  />
                </Link>
              ) : (
                <div className="flex min-h-11 items-center gap-3 p-3">{row}</div>
              )}
            </li>
          );
        })}
      </ul>
    </PageSection>
  );
}

const columns = col.columns([
  col.accessor("familyName", {
    sortFn: "alphanumeric",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={<Title k="familyName" />} />
    ),
    cell: ({ row }) => (
      <span className="flex items-center gap-3">
        <Avatar aria-hidden="true">
          <AvatarFallback>{initials(row.original)}</AvatarFallback>
        </Avatar>
        {row.original.familyName}
      </span>
    ),
  }),
  col.accessor("givenName", {
    sortFn: "alphanumeric",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={<Title k="givenName" />} />
    ),
    cell: ({ row }) => (
      <span className="flex flex-wrap items-center gap-2">
        {row.original.givenName}
        {row.original.leaves && <Leaves day={row.original.leaves} />}
        {row.original.custody && <CustodyBadge />}
      </span>
    ),
  }),
]);

/** The class's People tab: its students, sortable and filterable by name. */
export function RosterPage({ sectionId }: { sectionId: string }) {
  const { t } = useTranslation();
  const roster = useRoster(sectionId);
  return (
    <div className="flex flex-col gap-8">
      <PageSection title={t("classes.tabs.people")}>
        {!roster.data ? (
          roster.isError ? (
            <QueryError kind={errorKind(roster.error)} onRetry={roster.refetch} />
          ) : (
            <ListSkeleton rows={5} />
          )
        ) : roster.data.length === 0 ? (
          <Empty className="rounded-xl border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <UsersIcon aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>{t("classes.people.empty")}</EmptyTitle>
              <EmptyDescription>{t("classes.people.emptyDetail")}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <People students={roster.data} />
        )}
      </PageSection>
      <Departed sectionId={sectionId} />
    </div>
  );
}

function People({ students }: { students: RosterEntry[] }) {
  const { t } = useTranslation();
  const table = useTable({
    columns,
    data: students,
    features,
    getRowId: (p) => p.id,
    globalFilterFn: "includesString",
    initialState: { sorting: [{ id: "familyName", desc: false }] },
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DataTableSearch placeholder={t("classes.people.filter")} table={table} />
        <table.Subscribe selector={() => table.getFilteredRowModel().rows.length}>
          {(shown) => (
            <p aria-live="polite" className="text-sm text-muted-foreground">
              {shown === students.length
                ? t("classes.people.count", { count: students.length })
                : t("classes.people.shown", { shown, total: students.length })}
            </p>
          )}
        </table.Subscribe>
      </div>
      <div className="rounded-xl border bg-card">
        <DataTable emptyMessage={t("classes.people.noMatch")} table={table} />
      </div>
    </div>
  );
}
