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
import { UsersIcon } from "lucide-react";
import { useMemo } from "react";
import type { LegacyPerson as Person } from "@school-os/contract";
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
import { Skeleton } from "@school-os/ui/components/skeleton";
import { useRoster } from "../hooks.ts";

const features = tableFeatures({
  columnFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  filterFns: { includesString: filterFn_includesString },
  globalFilteringFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric },
});

const col = createColumnHelper<typeof features, Person>();

const columns = col.columns([
  col.accessor("familyName", {
    sortFn: "alphanumeric",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Family name" />,
    cell: ({ row }) => (
      <span className="flex items-center gap-3">
        <Avatar aria-hidden="true">
          <AvatarFallback>
            {row.original.givenName[0]}
            {row.original.familyName[0]}
          </AvatarFallback>
        </Avatar>
        {row.original.familyName}
      </span>
    ),
  }),
  col.accessor("givenName", {
    sortFn: "alphanumeric",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Given name" />,
  }),
]);

export function RosterPage({ classId }: { classId: string }) {
  const roster = useRoster(classId);

  return (
    <section aria-labelledby="roster" className="flex flex-col gap-4">
      {roster.isPending ? (
        <div aria-busy="true" aria-label="Loading roster" className="flex flex-col gap-2">
          <Skeleton className="h-8 w-48" />
          {[1, 2, 3, 4, 5].map((n) => (
            <Skeleton key={n} className="h-10" />
          ))}
        </div>
      ) : roster.isError ? (
        <>
          <h1 id="roster" className="text-2xl font-semibold">
            Class not found
          </h1>
          <p role="alert">This class doesn't exist, or you don't teach it.</p>
        </>
      ) : (
        <>
          <h1 id="roster" className="text-2xl font-semibold">
            People
          </h1>
          {roster.data.students.length === 0 ? (
            <Empty className="rounded-xl border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <UsersIcon aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No students yet</EmptyTitle>
                <EmptyDescription>
                  Students appear here once the school office enrols them in this class.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <People students={roster.data.students} />
          )}
        </>
      )}
    </section>
  );
}

function People({ students }: { students: { person: Person }[] }) {
  const people = useMemo(() => students.map((s) => s.person), [students]);
  const table = useTable({
    columns,
    data: people,
    features,
    getRowId: (p) => p.id,
    globalFilterFn: "includesString",
    initialState: { sorting: [{ id: "familyName", desc: false }] },
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DataTableSearch placeholder="Filter by name" table={table} />
        <table.Subscribe selector={() => table.getFilteredRowModel().rows.length}>
          {(shown) => (
            <p aria-live="polite" className="text-sm text-muted-foreground">
              {shown === people.length
                ? `${people.length} students`
                : `${shown} of ${people.length} students`}
            </p>
          )}
        </table.Subscribe>
      </div>
      <div className="rounded-xl border bg-card">
        <DataTable emptyMessage="No students match that name." table={table} />
      </div>
    </div>
  );
}
