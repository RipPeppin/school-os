import { createRootRoute, createRoute, createRouter, redirect } from "@tanstack/react-router";
import { MyClassesPage, RosterPage } from "@school-os/module-roster";
import { Shell } from "./shell.tsx";

const rootRoute = createRootRoute({ component: Shell });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/classes" });
  },
});

const classesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/classes",
  component: MyClassesPage,
});

const rosterRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/classes/$classId",
  component: function Roster() {
    const { classId } = rosterRoute.useParams();
    return <RosterPage classId={classId} />;
  },
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([indexRoute, classesRoute, rosterRoute]),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
