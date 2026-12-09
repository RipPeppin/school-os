import { Link, useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { cn } from "@school-os/ui/lib/utils";
import { tint } from "@school-os/ui/lib/tint";
import { useMyClasses } from "../hooks.ts";

const SECTIONS = [
  { to: "/classes/$classId", label: "Home" },
  { to: "/classes/$classId/announcements", label: "Announcements" },
  { to: "/classes/$classId/assignments", label: "Assignments" },
  { to: "/classes/$classId/grades", label: "Grades" },
  { to: "/classes/$classId/people", label: "People" },
] as const;

/** Breadcrumb and class navigation around every page inside a class. */
export function ClassLayout({ classId, children }: { classId: string; children: ReactNode }) {
  const classes = useMyClasses();
  const { pathname } = useLocation();
  const cls = classes.data?.find((c) => c.id === classId);

  if (classes.isPending) {
    return (
      <div aria-busy="true" aria-label="Loading class" className="flex flex-col gap-4">
        <Skeleton className="h-5 w-64" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (!cls) {
    return (
      <section aria-labelledby="class-missing" className="flex flex-col gap-2">
        <h1 id="class-missing" className="text-2xl font-semibold">
          Class not found
        </h1>
        <p role="alert">This class doesn't exist, or you don't teach it.</p>
        <Link to="/classes" className="underline underline-offset-4">
          Go to my classes
        </Link>
      </section>
    );
  }

  const current =
    SECTIONS.findLast((s) => pathname.endsWith(s.to.split("/").pop() ?? "")) ?? SECTIONS[0];
  const params = { classId };

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          <li>
            <Link to="/classes" className="underline-offset-4 hover:underline">
              Classes
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link
              to="/classes/$classId"
              params={params}
              className={cn("font-medium underline-offset-4 hover:underline", tint[cls.color].text)}
            >
              {cls.name}
            </Link>
          </li>
          {current.label !== "Home" && (
            <>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="text-foreground">
                {current.label}
              </li>
            </>
          )}
        </ol>
      </nav>
      <div className="flex flex-col gap-6 md:flex-row">
        <nav aria-label={`${cls.name} sections`} className="md:w-44 md:shrink-0">
          {/* Phones: one scrollable row. Wider screens: a column, like the rail. */}
          <ul className="-mx-4 flex gap-1 overflow-x-auto px-4 md:mx-0 md:flex-col md:px-0">
            {SECTIONS.map((s) => (
              <li key={s.to}>
                <Link
                  to={s.to}
                  params={params}
                  activeOptions={{ exact: true }}
                  className={cn(
                    "block rounded-md border-b-2 border-transparent px-3 py-2 text-sm whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-accent-foreground md:border-b-0 md:border-s-4",
                    "data-[status=active]:font-semibold data-[status=active]:text-foreground",
                    tint[cls.color].activeBorder,
                  )}
                >
                  {s.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
