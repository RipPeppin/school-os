// @vitest-environment happy-dom-server
// A screen whose data hasn't arrived shows placeholder rows, not just its header (issue 719).
import { createApiUtils } from "@school-os/contract/react";
import { act } from "react";
import { expect, it } from "vitest";
import {
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findField,
  findText,
  queryText,
  renderApp,
  type,
  click,
  waitFor,
} from "../testing/app.tsx";

const statuses = () =>
  [...document.querySelectorAll('[role="status"]')].filter((e) =>
    e.textContent?.includes("Loading"),
  );
/** Presses "Try again" while the server's reply is held, so the screen shows the retry in flight. */
async function retryHeld(school: ReturnType<typeof fakeSchool>) {
  school.network.held = new Promise<void>(() => {});
  await click(await findButton("Try again"));
  await act(() => new Promise((r) => setTimeout(r, 100)));
}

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
    await findText("You don't have permission to do that.");
    expect(loading()).toBe(false);
  });

  it("keeps an organiser's follow-up draft when a retry of the main list fails again", async () => {
    const school = fakeSchool(DEMO.principal);
    // The principal was at a drill, so they have a follow-up to write.
    const drill = await school.client.drills.record({
      kind: "Fire drill",
      heldOn: "2026-12-08",
      startsAt: "09:00",
      ledBy: "Principal",
      minutes: 10,
      notes: "",
    });
    await school.client.drills.mark({ drillId: drill.id, personId: DEMO.principal, present: true });
    school.network.refuse = "drills/list";
    await renderApp("/drills", school);
    const draft = await findField("Your follow-up action");
    await type(draft, "Book a first aid course");
    await retryHeld(school);
    expect((await findField("Your follow-up action")).value).toBe("Book a first aid course");
  });

  it("keeps the signing secret when adding an address after the list failed to load", async () => {
    const school = fakeSchool(DEMO.principal);
    school.network.refuse = "webhooks/list";
    await renderApp("/webhooks", school);
    await findText("You don't have permission to do that.");
    await type(await findField("Address (URL)"), "https://example.com/hook");
    await click(await findButton("Add address"));
    await findText("Copy the signing secret now");
    // A retry of the list must not take the form, and the secret in it, off the screen.
    await retryHeld(school);
    expect(queryText("Copy the signing secret now")).toBe(true);
  });

  it("keeps a typed address when the list is retried", async () => {
    const school = fakeSchool(DEMO.principal);
    school.network.refuse = "webhooks/list";
    await renderApp("/webhooks", school);
    await type(await findField("Address (URL)"), "https://example.com/hook");
    await retryHeld(school);
    expect((await findField("Address (URL)")).value).toBe("https://example.com/hook");
  });

  it("does not announce Loading… on Home, which has several placeholders", async () => {
    const school = fakeSchool(DEMO.teacher);
    const { router } = await renderApp("/surveys", school);
    await waitFor(() => document.querySelector("nav") && !loading(), "the signed-in app");
    let open = () => {};
    school.network.held = new Promise<void>((resolve) => (open = resolve));
    await act(async () => router.navigate({ to: "/" }));
    await waitFor(
      () => document.querySelectorAll('[data-slot="skeleton"]').length > 0,
      "Home's placeholders",
    );
    expect(statuses()).toHaveLength(0);
    school.network.held = undefined;
    open();
  });
});
