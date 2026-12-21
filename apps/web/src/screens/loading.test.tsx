// @vitest-environment happy-dom-server
// A screen whose data hasn't arrived shows placeholder rows, not just its header (issue 719).
import { createApiUtils } from "@school-os/contract/react";
import { act } from "react";
import { expect, it } from "vitest";
import {
  DEMO,
  describeServer,
  fakeSchool,
  findText,
  queryText,
  renderApp,
  waitFor,
} from "../testing/app.tsx";

const statuses = () =>
  [...document.querySelectorAll('[role="status"]')].filter((e) =>
    e.textContent?.includes("Loading"),
  );
const loading = () => statuses().length > 0;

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
      // One announcement for the page, outside anything hidden from a screen reader.
      expect(statuses()).toHaveLength(1);
      expect(statuses()[0]?.closest("[aria-hidden]")).toBeNull();
      // The add form would jump when the list arrives, so it waits for the list.
      expect(path === "/webhooks" && queryText("Add an address")).toBe(false);
      school.network.held = undefined;
      open();
      await waitFor(() => !loading(), "the placeholder to leave");
      if (path === "/webhooks") await findText("Add an address");
    },
  );

  it("an organiser's own drills wait for the main list, so nothing moves when it arrives", async () => {
    const school = fakeSchool(DEMO.principal);
    const { router, queryClient } = await renderApp("/", school);
    await waitFor(() => document.querySelector("nav") && !loading(), "the signed-in app");
    // Their own list is already here; the main list is held.
    await queryClient.fetchQuery(createApiUtils(school.client).drills.mine.queryOptions());
    let open = () => {};
    school.network.held = new Promise<void>((resolve) => (open = resolve));
    await act(async () => router.navigate({ to: "/drills" }));
    await waitFor(() => loading(), "the loading placeholder");
    expect(statuses()).toHaveLength(1);
    expect(document.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
    expect(queryText("Your drills and training")).toBe(false);
    school.network.held = undefined;
    open();
    await findText("Your drills and training");
  });

  it("still shows an organiser's own drills, with the error, when the main list fails", async () => {
    const school = fakeSchool(DEMO.principal);
    school.network.refuse = "drills/list";
    await renderApp("/drills", school);
    await findText("Your drills and training");
    expect(loading()).toBe(false);
  });
});
