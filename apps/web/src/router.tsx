import { createRootRoute, createRoute, createRouter, Outlet } from "@tanstack/react-router";
import { CalendarPage } from "@school-os/module-calendar";
import { HomePage } from "@school-os/module-home";
import { InboxPage } from "@school-os/module-messages";
import { BoardPage, BoardsPage } from "@school-os/module-projects";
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
import { Placeholder } from "./placeholder.tsx";
import { Shell } from "./shell.tsx";

const rootRoute = createRootRoute({ component: Shell });

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  // ?student= is the child a parent picked, so Back and shared links keep it.
  validateSearch: (search: Record<string, unknown>): { student?: string | undefined } => ({
    student: typeof search.student === "string" ? search.student : undefined,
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
    student: typeof search.student === "string" ? search.student : undefined,
    class: typeof search.class === "string" ? search.class : undefined,
  }),
  component: function Grades() {
    const search = gradesRoute.useSearch();
    return <GradesPage studentId={search.student} classId={search.class} />;
  },
});

const calendarRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/calendar",
  component: CalendarPage,
});

const inboxRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/inbox",
  // ?c= is the open conversation, ?compose a new message, so phone Back and links work.
  validateSearch: (
    search: Record<string, unknown>,
  ): { c?: string | undefined; compose?: boolean | undefined } => ({
    c: typeof search.c === "string" ? search.c : undefined,
    compose: search.compose === true || undefined,
  }),
  component: function Inbox() {
    const { c, compose } = inboxRoute.useSearch();
    return <InboxPage threadId={c} compose={compose} />;
  },
});

const projectsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/projects",
  component: BoardsPage,
});

const boardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/projects/$boardId",
  component: function Board() {
    const { boardId } = boardRoute.useParams();
    return <BoardPage boardId={boardId} />;
  },
});

const helpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/help",
  component: () => <Placeholder page="help" />,
});

// Every page inside a class shares the breadcrumb, heading and tabs. Each tab comes from its module.
const classRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/classes/$sectionId",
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
  Page: (props: { sectionId: string }) => ReactNode,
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

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    homeRoute,
    classesRoute,
    calendarRoute,
    inboxRoute,
    projectsRoute,
    boardRoute,
    helpRoute,
    gradesRoute,
    classRoute.addChildren([
      classTab("/", GlancePage),
      classTab("/announcements", AnnouncementsPage),
      classTab("/assignments", AssignmentsPage),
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
