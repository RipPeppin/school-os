// @vitest-environment happy-dom-server
// A screen whose data hasn't arrived shows placeholder rows, not just its header (issue 719).
import { act } from "react";
import { expect, it } from "vitest";
import { DEMO, describeServer, fakeSchool, findText, renderApp, waitFor } from "../testing/app.tsx";

const loading = () =>
  [...document.querySelectorAll('[role="status"]')].some((e) => e.textContent?.includes("Loading"));

const screens = [
  { path: "/surveys", as: DEMO.parent, title: "Surveys" },
  { path: "/surveys", as: DEMO.principal, title: "Surveys" },
  { path: "/drills", as: DEMO.principal, title: "Drills and training" },
  { path: "/drills", as: DEMO.teacher, title: "Drills and training" },
  { path: "/feedback", as: DEMO.principal, title: "Feedback received" },
  { path: "/webhooks", as: DEMO.principal, title: "Webhooks" },
] as const;

describeServer("screens that load their data", () => {
  it.each(screens)(
    "$path as $as shows placeholder rows under the title while the reply is held",
    async ({ path, as, title }) => {
      const school = fakeSchool(as);
      const { router } = await renderApp("/", school);
      await waitFor(() => document.querySelector("nav") && !loading(), "the signed-in app");
      let open = () => {};
      school.network.held = new Promise<void>((resolve) => (open = resolve));
      await act(async () => router.navigate({ to: path }));
      await findText(title);
      // The placeholder says "Loading…" to a screen reader, and the error message is not up.
      await waitFor(() => loading(), "the loading placeholder");
      expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
      school.network.held = undefined;
      open();
      await waitFor(() => !loading(), "the placeholder to leave");
    },
  );
});
