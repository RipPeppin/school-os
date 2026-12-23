// @vitest-environment happy-dom-server
// What the memo page says about an item whose week passed without it going out (issue 858).
import { act } from "react";
import { expect, it } from "vitest";
import {
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findField,
  findText,
  queryText,
  renderApp,
  type,
  waitFor,
} from "../testing/app.tsx";

describeServer("an old memo item", () => {
  it("shows one true state, names its week, and says when approving doesn't send it", async () => {
    const clock = await import("../../../server/src/clock.ts");
    const school = fakeSchool(DEMO.principal);
    const add = (heading: string, day?: string) =>
      school.client.memo.add({
        weekOf: "2026-11-30",
        heading,
        body: "Text.",
        audience: { scope: "school", to: "both" },
        ...(day && { when: { kind: "day", day } }),
      });
    await school.client.memo.setSettings({ check: false });
    const role = await school.client.core.saveRole({
      name: "Memo writer",
      abilities: ["contributeToMemo"],
      confirmed: true,
    });
    await school.client.core.giveRole({
      roleId: role.id,
      personId: DEMO.teacher,
      scope: { kind: "school" },
    });
    clock.setNow("2026-12-02T15:00:00Z");
    school.viewAs(DEMO.teacher);
    await add("Old bake sale");
    await add("Thursday forms", "2026-12-10");
    school.viewAs(DEMO.principal);
    clock.setNow("2026-12-09T15:00:00Z");

    await renderApp("/memo", school);
    const passed = "The week of Monday, November 30 has passed and this didn’t go out.";
    await findText(passed);
    const old = [...document.querySelectorAll("li")].find((li) =>
      li.textContent?.includes("Old bake sale"),
    );
    expect(old?.textContent).not.toContain("Goes in the memo");
  });

  // Approving puts it in this week's memo, which its date keeps it out of.
  it("says an approved item that is held won't be sent", async () => {
    const school = fakeSchool(DEMO.principal);
    await school.client.memo.setSettings({ check: true });
    await renderApp("/memo", school);
    const card = await waitFor(
      () =>
        [...document.querySelectorAll("li")].find((li) =>
          li.textContent?.includes("Thursday forms"),
        ),
      "the card",
    );
    await click(await findButton("Put it in", card));
    await findText(
      "It’s in the memo for the week of Monday, December 7, but won’t be sent until its date or event changes.",
    );
    expect(queryText("Added to the memo")).toBe(false);
  });
});

describeServer("a memo item on the checker's page", () => {
  const audience = { scope: "school", to: "both" } as const;
  const card = (heading: string) =>
    waitFor(
      () => [...document.querySelectorAll("li")].find((li) => li.textContent?.includes(heading)),
      `the card ${heading}`,
    );
  const escape = () =>
    act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }),
      );
    });
  const open = () => document.querySelector("[role=dialog]");

  it("never saves what a pop-up showed before someone else changed the item", async () => {
    const school = fakeSchool(DEMO.principal);
    school.viewAs(DEMO.teacher);
    const item = await school.client.memo.add({
      weekOf: "2026-12-07",
      heading: "Stale check",
      body: "Old text.",
      audience,
    });
    const correct = async (body: string) => {
      school.viewAs(DEMO.teacher);
      await school.client.memo.edit({ id: item.id, heading: "Stale check", body, audience });
      school.viewAs(DEMO.principal);
    };
    school.viewAs(DEMO.principal);
    const { queryClient } = await renderApp("/memo", school);
    const change = async () => click(await findButton("Change", await card("Stale check")));
    const refresh = async (text: string) => {
      await act(() => queryClient.invalidateQueries());
      await findText(text);
    };

    // Opened and closed without typing: nothing is kept, so the newer text shows.
    await change();
    await findField("Text");
    await escape();
    await correct("Corrected text.");
    await refresh("Corrected text.");
    await change();
    expect((await findField("Text")).value).toBe("Corrected text.");

    // Typed, closed, then changed by its writer: the item as it is now, and the typing on request.
    await type(await findField("Text"), "Typed by the checker.");
    await escape();
    await correct("Corrected again.");
    await refresh("Corrected again.");
    await change();
    expect((await findField("Text")).value).toBe("Corrected again.");
    await click(await findButton("Use what I typed"));
    expect((await findField("Text")).value).toBe("Typed by the checker.");

    // Changed while the pop-up is open: the save is refused, and the person chooses.
    await correct("Corrected while open.");
    await click(await findButton("Save"));
    await click(await findButton("Drop mine and load the other version"));
    await waitFor(
      () => document.querySelector("textarea")?.value === "Corrected while open.",
      "their text",
    );
    await click(await findButton("Save"));
    await waitFor(() => !open(), "the pop-up to close");
  });

  it("lists as moved only what an action took out of the week shown", async () => {
    const school = fakeSchool(DEMO.principal);
    const add = (heading: string, weekOf: string) =>
      school.client.memo.add({ weekOf, heading, body: "Text.", audience });
    const stays = await add("Next week stays", "2026-12-14");
    await school.client.memo.review({
      id: stays.id,
      decision: { kind: "sendBack", note: "Where?" },
    });
    school.viewAs(DEMO.teacher);
    const moved = await add("Moved away", "2026-12-07");
    school.viewAs(DEMO.principal);
    await school.client.memo.review({ id: moved.id, decision: { kind: "nextWeek" } });
    await renderApp("/memo", school);
    const gone = (await findText("Removed or moved")).closest("section")!;
    expect(gone.textContent).toContain("Moved away");
    expect(gone.textContent).not.toContain("Next week stays");
  });

  it("queues a past week's unsent items on its own page, where they can be sent", async () => {
    const clock = await import("../../../server/src/clock.ts");
    const school = fakeSchool(DEMO.principal);
    await school.client.memo.setSettings({ auto: false });
    clock.setNow("2026-12-02T15:00:00Z");
    await school.client.memo.add({
      weekOf: "2026-11-30",
      heading: "Left behind",
      body: "Text.",
      audience,
    });
    clock.setNow("2026-12-09T15:00:00Z");
    await renderApp("/memo?week=2026-11-30", school);
    const ready = (await findText("Ready to send")).closest("section")!;
    expect(ready.textContent).toContain("Left behind");
    expect(queryText("Needs a change")).toBe(false);
    await findButton("Send it now");
  });

  it("says so on Home when what waits in the memo can't be read", async () => {
    const school = fakeSchool(DEMO.teacher);
    school.network.refuse = "memo/needs";
    await renderApp("/", school);
    await findText("You don't have permission to do that.");
    expect(queryText("Nothing is waiting for you.")).toBe(false);
  });
});
