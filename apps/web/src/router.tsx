import { createRootRoute, createRoute, createRouter, Outlet } from "@tanstack/react-router";
import { CalendarPage } from "@school-os/module-calendar";
import { HomePage } from "@school-os/module-home";
import { InboxPage } from "@school-os/module-messages";
import { BoardPage, BoardsPage } from "@school-os/module-projects";
import { ClassLayout, MyClassesPage, RosterPage } from "@school-os/module-roster";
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
  component: MyClassesPage,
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
    return <InboxPage conversationId={c} compose={compose} />;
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

// Every page inside a class shares the breadcrumb and class navigation.
const classRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/classes/$classId",
  component: function Class() {
    const { classId } = classRoute.useParams();
    return (
      <ClassLayout classId={classId}>
        <Outlet />
      </ClassLayout>
    );
  },
});

const classHomeRoute = createRoute({
  getParentRoute: () => classRoute,
  path: "/",
  component: () => <Placeholder page="classHome" />,
});

const announcementsRoute = createRoute({
  getParentRoute: () => classRoute,
  path: "/announcements",
  component: () => <Placeholder page="announcements" />,
});

const assignmentsRoute = createRoute({
  getParentRoute: () => classRoute,
  path: "/assignments",
  component: () => <Placeholder page="assignments" />,
});

const gradesRoute = createRoute({
  getParentRoute: () => classRoute,
  path: "/grades",
  component: () => <Placeholder page="grades" />,
});

const peopleRoute = createRoute({
  getParentRoute: () => classRoute,
  path: "/people",
  component: function People() {
    const { classId } = peopleRoute.useParams();
    return <RosterPage classId={classId} />;
  },
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    homeRoute,
    classesRoute,
    calendarRoute,
    inboxRoute,
    projectsRoute,
    boardRoute,
    helpRoute,
    classRoute.addChildren([
      classHomeRoute,
      announcementsRoute,
      assignmentsRoute,
      gradesRoute,
      peopleRoute,
    ]),
  ]),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
