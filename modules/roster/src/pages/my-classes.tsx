import { Link } from "@tanstack/react-router";
import { Card, CardDescription, CardHeader, CardTitle } from "@school-os/ui/components/card";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { useMyClasses } from "../hooks.ts";

export function MyClassesPage() {
  const classes = useMyClasses();

  return (
    <section aria-labelledby="my-classes" className="flex flex-col gap-4">
      <h1 id="my-classes" className="text-2xl font-semibold">
        My classes
      </h1>
      {classes.isPending ? (
        <div aria-busy="true" aria-label="Loading classes" className="grid gap-3 sm:grid-cols-2">
          {[1, 2, 3, 4].map((n) => (
            <Skeleton key={n} className="h-24" />
          ))}
        </div>
      ) : classes.isError ? (
        <p role="alert">Your classes could not load. Refresh the page to try again.</p>
      ) : classes.data.length === 0 ? (
        <p className="text-muted-foreground">You don't teach any classes yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {classes.data.map((c) => (
            <li key={c.id}>
              <Link
                to="/classes/$classId"
                params={{ classId: c.id }}
                className="block rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <Card className="transition-colors hover:bg-accent">
                  <CardHeader>
                    <CardTitle>{c.name}</CardTitle>
                    <CardDescription>
                      {c.subject} · {c.room}
                    </CardDescription>
                  </CardHeader>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
