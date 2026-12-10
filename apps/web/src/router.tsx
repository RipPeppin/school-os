import { createRootRoute, createRoute, createRouter, Outlet } from "@tanstack/react-router";
import {
  EmergencyAlertsPage,
  ExportsPage,
  ImportPage,
  PermissionsPage,
  WebhooksPage,
} from "@school-os/module-admin";
import { CalendarPage } from "@school-os/module-calendar";
import { HomePage } from "@school-os/module-home";
import { AlertTemplate, SectionId } from "@school-os/contract";

import { InboxPage } from "@school-os/module-messages";
import { ProjectsPage } from "@school-os/module-projects";
import { DiscussionsPage } from "@school-os/module-discussions";
import { AttendancePage } from "@school-os/module-attendance";
import { GlancePage, GradebookPage, GradesPage } from "@school-os/module-gradebook";
import {
  AnnouncementsPage,
  AssignmentsPage,
  ClassesPage,
  ClassLayout,
  RosterPage,
} from "@school-os/module-roster";
import type { ReactNode } from "react";
import { Shell } from "./shell.tsx";

const rootRoute = createRootRoute({ component: Shell });

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  // ?student= is the child a parent picked, so Back and shared links keep it.
  validateSearch: (search: Record<string, unknown>): { student?: string | undefined } => ({
    student: typeof search["student"] === "string" ? search["student"] : undefined,
  }),
  component: function Home() {
    const { student } = homeRoute.useSearch();
    return <HomePage studentId={student} />;
  },
});

const classesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/classes",
  component: ClassesPage,
});

const gradesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/grades",
  // ?student= picks a parent's child, ?class= the class shown, so links and Back work.
  validateSearch: (
    search: Record<string, unknown>,
  ): { student?: string | undefined; class?: string | undefined } => ({
    student: typeof search["student"] === "string" ? search["student"] : undefined,
    class: typeof search["class"] === "string" ? search["class"] : undefined,
  }),
  component: function Grades() {
    const search = gradesRoute.useSearch();
    return <GradesPage studentId={search["student"]} classId={search["class"]} />;
  },
});

const calendarRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/calendar",
  // ?event= opens one event and ?date= shows its day, so other screens can link to it.
  validateSearch: (
    search: Record<string, unknown>,
  ): { event?: string | undefined; date?: string | undefined } => ({
    event: typeof search["event"] === "string" ? search["event"] : undefined,
    date:
      typeof search["date"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search["date"])
        ? search["date"]
        : undefined,
  }),
  component: function Calendar() {
    const { event, date } = calendarRoute.useSearch();
    return <CalendarPage eventId={event} date={date} />;
  },
});

const inboxRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/inbox",
  // ?c= is the open conversation, ?compose a new message, so phone Back and links work.
  validateSearch: (
    search: Record<string, unknown>,
  ): { c?: string | undefined; compose?: boolean | undefined } => ({
    c: typeof search["c"] === "string" ? search["c"] : undefined,
    compose: search["compose"] === true || undefined,
  }),
  component: function Inbox() {
    const { c, compose } = inboxRoute.useSearch();
    return <InboxPage threadId={c} compose={compose} />;
  },
});

const projectsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/projects",
  component: ProjectsPage,
});

const importRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/import",
  component: ImportPage,
});

const exportsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/exports",
  component: ExportsPage,
});

const permissionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/permissions",
  component: PermissionsPage,
});

const webhooksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/webhooks",
  component: WebhooksPage,
});

const alertsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/alerts",
  // ?template= opens the alert on that template, for example "All clear" from Home.
  validateSearch: (search: Record<string, unknown>): { template?: AlertTemplate | undefined } => ({
    template: AlertTemplate.safeParse(search["template"]).data,
  }),
  component: function Alerts() {
    return <EmergencyAlertsPage template={alertsRoute.useSearch().template} />;
  },
});

// Every page inside a class shares the breadcrumb, heading and tabs. Each tab comes from its module.
const classRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/classes/$sectionId",
  params: {
    parse: (raw) => ({ sectionId: SectionId.parse(raw["sectionId"]) }),
    stringify: ({ sectionId }) => ({ sectionId }),
  },
  component: function Class() {
    const { sectionId } = classRoute.useParams();
    return (
      <ClassLayout sectionId={sectionId}>
        <Outlet />
      </ClassLayout>
    );
  },
});

/** A tab inside a class: its module page, given the class. */
function classTab<const P extends string>(
  path: P,
  Page: (props: { sectionId: SectionId }) => ReactNode,
) {
  return createRoute({
    getParentRoute: () => classRoute,
    path,
    component: function ClassTab() {
      const { sectionId } = classRoute.useParams();
      return <Page sectionId={sectionId} />;
    },
  });
}

// ?open= shows one discussion, so a link can point straight at it.
const discussionsRoute = createRoute({
  getParentRoute: () => classRoute,
  path: "/discussions",
  validateSearch: (search: Record<string, unknown>): { open?: string | undefined } => ({
    open: typeof search["open"] === "string" ? search["open"] : undefined,
  }),
  component: function Discussions() {
    const { sectionId } = classRoute.useParams();
    return <DiscussionsPage sectionId={sectionId} open={discussionsRoute.useSearch().open} />;
  },
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    homeRoute,
    classesRoute,
    calendarRoute,
    inboxRoute,
    projectsRoute,
    gradesRoute,
    importRoute,
    exportsRoute,
    permissionsRoute,
    webhooksRoute,
    alertsRoute,
    classRoute.addChildren([
      classTab("/", GlancePage),
      classTab("/announcements", AnnouncementsPage),
      classTab("/assignments", AssignmentsPage),
      discussionsRoute,
      classTab("/grades", GradebookPage),
      classTab("/attendance", AttendancePage),
      classTab("/people", RosterPage),
    ]),
  ]),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
