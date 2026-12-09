import { createRootRoute, createRoute, createRouter, Outlet } from "@tanstack/react-router";
import { CalendarPage } from "@school-os/module-calendar";
import { DashboardPage } from "@school-os/module-dashboard";
import { InboxPage } from "@school-os/module-messages";
import { BoardPage, BoardsPage } from "@school-os/module-projects";
import { ClassLayout, MyClassesPage, RosterPage } from "@school-os/module-roster";
import { AccountPage } from "./account.tsx";
import { Placeholder } from "./placeholder.tsx";
import { Shell } from "./shell.tsx";

const rootRoute = createRootRoute({ component: Shell });

const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: DashboardPage,
});

const classesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/classes",
  component: MyClassesPage,
});

const accountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/account",
  component: AccountPage,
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
  component: function Help() {
    return (
      <Placeholder
        title="Help"
        purpose="Guides for each screen. Until then, use Feedback to ask a question."
      />
    );
  },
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
  component: function ClassHome() {
    return (
      <Placeholder
        title="Class home"
        purpose="The class front page: recent announcements and what is due next."
      />
    );
  },
});

const announcementsRoute = createRoute({
  getParentRoute: () => classRoute,
  path: "/announcements",
  component: function Announcements() {
    return <Placeholder title="Announcements" purpose="Posts to everyone in this class." />;
  },
});

const assignmentsRoute = createRoute({
  getParentRoute: () => classRoute,
  path: "/assignments",
  component: function Assignments() {
    return (
      <Placeholder
        title="Assignments"
        purpose="Work set for this class, with due dates and submissions."
      />
    );
  },
});

const gradesRoute = createRoute({
  getParentRoute: () => classRoute,
  path: "/grades",
  component: function Grades() {
    return <Placeholder title="Grades" purpose="The gradebook for this class." />;
  },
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
    dashboardRoute,
    classesRoute,
    accountRoute,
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
