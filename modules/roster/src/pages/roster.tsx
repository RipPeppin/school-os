import { Link } from "@tanstack/react-router";
import { Skeleton } from "@school-os/ui/components/skeleton";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@school-os/ui/components/table";
import { useRoster } from "../hooks.ts";

export function RosterPage({ classId }: { classId: string }) {
  const roster = useRoster(classId);

  return (
    <section aria-labelledby="roster" className="flex flex-col gap-4">
      <Link to="/classes" className="text-sm text-muted-foreground underline underline-offset-4">
        Back to my classes
      </Link>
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
          <div>
            <h1 id="roster" className="text-2xl font-semibold">
              {roster.data.class.name}
            </h1>
            <p className="text-muted-foreground">
              {roster.data.class.subject} · {roster.data.class.room}
            </p>
          </div>
          <Table>
            <TableCaption>{roster.data.students.length} students</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Family name</TableHead>
                <TableHead scope="col">Given name</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {roster.data.students.map(({ person }) => (
                <TableRow key={person.id}>
                  <TableCell>{person.familyName}</TableCell>
                  <TableCell>{person.givenName}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </section>
  );
}
