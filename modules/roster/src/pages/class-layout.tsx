import { errorKind, mayInClass, type SectionId } from "@school-os/contract";
import { Link, Navigate, useMatches } from "@tanstack/react-router";
import { useCallback, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@school-os/ui/components/breadcrumb";
import { PageHeader } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { clock, gradeName } from "@school-os/ui/lib/format";

import { useMe, useRoster, useSections } from "../hooks.ts";

const TABS = [
  { to: "/classes/$sectionId", key: "home", needs: "viewWork" },
  { to: "/classes/$sectionId/announcements", key: "announcements", needs: "viewAssignments" },
  { to: "/classes/$sectionId/syllabus", key: "syllabus", needs: "viewAssignments" },
  { to: "/classes/$sectionId/units", key: "units", needs: "viewAssignments" },
  { to: "/classes/$sectionId/assignments", key: "assignments", needs: "viewAssignments" },
  { to: "/classes/$sectionId/discussions", key: "discussions", needs: "viewWork" },
  { to: "/classes/$sectionId/grades", key: "grades", needs: "viewWork" },
  { to: "/classes/$sectionId/attendance", key: "attendance", needs: "takeAttendance" },
  { to: "/classes/$sectionId/people", key: "people", needs: "viewStudents" },
] as const;

// The chevron points the reading direction.
const chevron = "rtl:[&>svg]:rotate-180";

/** Breadcrumb, class heading and tabs around every page inside a class. */
export function ClassLayout({
  sectionId,
  children,
}: {
  sectionId: SectionId;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const me = useMe();
  // The page on screen, not the address: the address changes first, and the old page would show.
  const path = useMatches({ select: (matches) => matches.at(-1)?.pathname ?? "" });
  const sections = useSections();
  // The roster is refused to anyone who can't open this class, so it doubles as the access check.
  const roster = useRoster(sectionId);
  const section = sections.data?.find((s) => s.id === sectionId);
  // "/classes/<id>/assignments/<item>" → assignments.
  const [page = "home", item] = path.split("/").slice(3).filter(Boolean);
  // On a phone the current tab can be off the end of the row. Scrolls only the row, at once, so the
  // page stays put and nothing animates.
  const showTab = useCallback(
    (row: HTMLUListElement | null) => {
      const tab = row?.querySelector(`[data-tab="${page}"]`)?.getBoundingClientRect();
      if (!row || !tab) return;
      const frame = row.getBoundingClientRect();
      row.scrollBy({
        left: tab.x + tab.width / 2 - frame.x - frame.width / 2,
        behavior: "instant",
      });
    },
    [page],
  );

  if (sections.isPending || roster.isPending) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-5 w-64" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  // A refusal means this class isn't the viewer's to open; an outage gets a retry, not "not found".
  const refused = (q: typeof sections | typeof roster) =>
    q.isError && ["notFound", "forbidden"].includes(errorKind(q.error));
  // With the class already on screen, a failed refresh leaves its pages open, with what was typed.
  const outage = [sections, roster].find((q) => q.isError && !q.data && !refused(q));
  if (outage) return <QueryError kind={errorKind(outage.error)} onRetry={outage.refetch} />;
  if (!section || refused(roster)) {
    return (
      <section aria-labelledby="class-missing" className="flex flex-col gap-2">
        <h1 id="class-missing" className="font-heading text-2xl font-bold">
          {t("classes.notFound.title")}
        </h1>
        <p role="alert">{t("classes.notFound.detail")}</p>
        <Link to="/classes" className="underline underline-offset-4">
          {t("classes.notFound.back")}
        </Link>
      </section>
    );
  }

  const params = { sectionId };
  const tabs = TABS.filter((tab) => mayInClass(me.person, section, tab.needs));
  // One assignment's page shows students' work.
  const open =
    tabs.some((tab) => tab.key === page) && (!item || mayInClass(me.person, section, "viewWork"));
  // The class home shows grades, so without them the class opens on its people.
  if (!open && page === "home")
    return <Navigate to="/classes/$sectionId/people" params={params} replace />;

  return (
    <div className="flex flex-col gap-6">
      <Breadcrumb aria-label={t("classes.breadcrumb")}>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink
              className="underline-offset-4 hover:underline"
              render={<Link to="/classes" />}
            >
              {t("nav.classes")}
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className={chevron} />
          <BreadcrumbItem>
            <BreadcrumbPage>{section.courseName}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <PageHeader
        title={section.courseName}
        description={`${gradeName(section.gradeLevel)} · ${section.room} · ${clock(section.startsAt)} · ${t("classes.students", { count: section.studentIds.length })}`}
      />
      <nav aria-label={t("classes.sections", { course: section.courseName })}>
        {/* One row that scrolls sideways on phones. */}
        <ul
          ref={showTab}
          className="-mx-(--gutter,--spacing(4)) flex gap-1 overflow-x-auto border-b px-(--gutter,--spacing(4)) sm:mx-0 sm:px-0"
        >
          {tabs.map((tab) => (
            <li key={tab.key} data-tab={tab.key}>
              <Link
                to={tab.to}
                params={params}
                activeOptions={{ exact: true, includeSearch: false }}
                className="-mb-px block border-b-2 border-transparent px-3 py-2 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground data-[status=active]:border-primary data-[status=active]:font-semibold data-[status=active]:text-foreground"
              >
                {t(`classes.tabs.${tab.key}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0">
        {open ? children : <p role="alert">{t("classes.notInRole")}</p>}
      </div>
    </div>
  );
}
