// @vitest-environment happy-dom-server
// What the memo page says about an item whose week passed without it going out (issue 858).
import { PersonId } from "@school-os/contract";
import { act } from "react";
import { expect, it } from "vitest";
import {
  choose,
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

  /** The teacher's item on the principal's page, and a way for its writer to change it. */
  const teachersItem = async (heading: string) => {
    const school = fakeSchool(DEMO.principal);
    school.viewAs(DEMO.teacher);
    const item = await school.client.memo.add({
      weekOf: "2026-12-07",
      heading,
      body: "Old text.",
      audience,
    });
    const theirs = async (body: string, head = heading) => {
      school.viewAs(DEMO.teacher);
      await school.client.memo.edit({ id: item.id, heading: head, body, audience });
      school.viewAs(DEMO.principal);
    };
    school.viewAs(DEMO.principal);
    const { queryClient } = await renderApp("/memo", school);
    const change = async () => click(await findButton("Change", await card(heading)));
    const refresh = async (text: string) => {
      await act(() => queryClient.invalidateQueries());
      await findText(text);
    };
    return { school, item, theirs, change, refresh };
  };
  const value = async (field: string) => (await findField(field)).value;
  const saved = () => waitFor(() => !open(), "the pop-up to close");

  it("lays only what was typed over an item changed since", async () => {
    const { school, item, theirs, change, refresh } = await teachersItem("Stale check");
    // Opened and closed without typing: nothing is kept, so the newer text shows.
    await change();
    await findField("Text");
    await escape();
    await theirs("Corrected text.");
    await refresh("Corrected text.");
    await change();
    expect(await value("Text")).toBe("Corrected text.");

    // Only the heading typed, then the writer changes the text: both are there.
    await type(await findField("Heading"), "Checker's heading");
    await escape();
    await theirs("Meet at 5 pm, not 4 pm.");
    await refresh("Meet at 5 pm, not 4 pm.");
    await change();
    expect(await value("Heading")).toBe("Checker's heading");
    expect(await value("Text")).toBe("Meet at 5 pm, not 4 pm.");
    await findText("This changed after you started.");
    expect(queryText("You both changed these.")).toBe(false);
    await click(await findButton("Save"));
    await saved();
    const [now] = (await school.client.memo.week({ weekOf: "2026-12-07" })).items.filter(
      (i) => i.id === item.id,
    );
    expect(now).toMatchObject({ heading: "Checker's heading", body: "Meet at 5 pm, not 4 pm." });
  });

  it("shows the other person's value of a field both changed, before saving", async () => {
    const { theirs, change } = await teachersItem("Both change");
    await change();
    await type(await findField("Text"), "Typed by the checker.");
    await theirs("Changed by the writer.", "Writer's heading");
    await click(await findButton("Save"));
    const notice = (await findText("You both changed these.")).closest("output")!;
    expect(notice.textContent).toContain("Text: Changed by the writer.");
    expect(notice.textContent).not.toContain("Writer's heading");
    expect(document.activeElement).toBe(notice);
    expect(await value("Text")).toBe("Typed by the checker.");
    expect(await value("Heading")).toBe("Writer's heading");
    await click(await findButton("Save"));
    await saved();
  });

  it("tells a writer why an item approved or removed under the pop-up can't be saved", async () => {
    const school = fakeSchool(DEMO.principal);
    const add = async (heading: string) => {
      school.viewAs(DEMO.teacher);
      return school.client.memo.add({
        weekOf: "2026-12-07",
        heading,
        body: "Text.",
        audience,
      });
    };
    const approved = await add("Approved meanwhile");
    const removed = await add("Removed meanwhile");
    await renderApp("/memo", school);
    const tryOn = async (heading: string, meanwhile: () => Promise<unknown>, said: string) => {
      await click(await findButton("Change", await card(heading)));
      await type(await findField("Text"), "Too late.");
      school.viewAs(DEMO.principal);
      await meanwhile();
      school.viewAs(DEMO.teacher);
      await click(await findButton("Save"));
      await findText(said);
      expect((await findButton("Save")).hasAttribute("disabled")).toBe(true);
      await escape();
      await saved();
    };
    await tryOn(
      "Approved meanwhile",
      () => school.client.memo.review({ id: approved.id, decision: { kind: "approve" } }),
      "This was checked and approved, so you can’t change it now.",
    );
    await tryOn(
      "Removed meanwhile",
      () => school.client.memo.remove({ id: removed.id }),
      "This was removed from the memo, so it can’t be saved.",
    );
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

  it("shows a note sent since the pop-up opened before the save goes through", async () => {
    const school = fakeSchool(DEMO.principal);
    school.viewAs(DEMO.teacher);
    const item = await school.client.memo.add({
      weekOf: "2026-12-07",
      heading: "Sent back meanwhile",
      body: "Text.",
      audience,
    });
    await renderApp("/memo", school);
    await click(await findButton("Change", await card("Sent back meanwhile")));
    await type(await findField("Text"), "Still typing.");
    school.viewAs(DEMO.principal);
    await school.client.memo.review({
      id: item.id,
      decision: { kind: "sendBack", note: "Say which room." },
    });
    school.viewAs(DEMO.teacher);
    await click(await findButton("Save"));
    const notice = (await findText("Sent back since you started.")).closest("output")!;
    expect(notice.textContent).toContain("Say which room.");
    expect(document.activeElement).toBe(notice);
    await click(await findButton("Save"));
    await saved();
  });

  it("turns Save off for an item moved out of reach, and keeps what was typed", async () => {
    const school = fakeSchool(DEMO.teacher);
    const item = await school.client.memo.add({
      weekOf: "2027-02-01",
      heading: "Moves away",
      body: "Text.",
      audience,
    });
    await renderApp("/memo?week=2027-02-01", school);
    await click(await findButton("Change", await card("Moves away")));
    await type(await findField("Heading"), "My new heading");
    school.viewAs(DEMO.principal);
    await school.client.memo.edit({ id: item.id, heading: "Moves away", body: "Other.", audience });
    await school.client.memo.review({ id: item.id, decision: { kind: "nextWeek" } });
    school.viewAs(DEMO.teacher);
    await click(await findButton("Save"));
    await findText("This changed and is now in the memo for the week of Monday, February 8");
    expect((await findButton("Save")).hasAttribute("disabled")).toBe(true);
    await click(await findButton("Close"));
    await saved();
    await click(await findButton("Next week"));
    await click(await findButton("Change", await card("Moves away")));
    expect(await value("Heading")).toBe("My new heading");
    expect(await value("Text")).toBe("Other.");
  });

  it("announces news that arrives after a failed save without taking focus", async () => {
    const { school, theirs, change, refresh } = await teachersItem("Later news");
    await change();
    await type(await findField("Heading"), "Mine");
    school.network.offline = true;
    await click(await findButton("Save"));
    await findText("We couldn't tell if this was saved.");
    school.network.offline = false;
    const field = await findField("Text");
    await act(async () => field.focus());
    await theirs("Their news.");
    await refresh("This changed after you started.");
    expect(document.activeElement).toBe(field);
  });

  it("frees the Save button when the newer version doesn't load", async () => {
    const { school, theirs, change } = await teachersItem("Slow reload");
    await change();
    await type(await findField("Heading"), "Mine");
    await theirs("Theirs.");
    let arrive = () => {};
    school.network.held = new Promise<void>((done) => (arrive = done));
    school.network.heldOnly = "memo/week";
    await click(await findButton("Save"));
    await waitFor(
      () => document.body.textContent.includes("the newest version didn’t load"),
      "the message",
      10_000,
    );
    expect((await findButton("Save")).hasAttribute("disabled")).toBe(false);
    arrive();
    await findText("This changed after you started.");
  }, 20_000);

  // Sends the week's memo, so it comes last.
  it("tells the checker an item went out under the pop-up before saving onto it", async () => {
    const { school, item, change } = await teachersItem("Goes out");
    await change();
    await type(await findField("Text"), "Late correction.");
    await school.client.memo.review({ id: item.id, decision: { kind: "approve" } });
    await school.client.memo.publish({ weekOf: "2026-12-07" });
    await click(await findButton("Save"));
    await findText("It has gone out since you started.");
    expect(open()).toBeTruthy();
    await click(await findButton("Save"));
    await saved();
  });

  it("tells a writer who may no longer add that their item waits for a check", async () => {
    // Not the teacher above, who was given a role to add with.
    const writer = PersonId.parse("staff-homeroom-2");
    const school = fakeSchool(writer);
    await school.client.memo.add({
      weekOf: "2026-12-07",
      heading: "Waits unchecked",
      body: "Text.",
      audience,
    });
    school.viewAs(DEMO.principal);
    await school.client.memo.setSettings({ check: false, allStaff: false });
    school.viewAs(writer);
    await renderApp("/memo", school);
    expect((await card("Waits unchecked")).textContent).toContain(
      "It is waiting for someone to check it.",
    );
  });
});

describeServer("a memo item from the office for a group's families (issue 609)", () => {
  it("names the group and waits to be checked", async () => {
    await fakeSchool(DEMO.principal).client.memo.setSettings({ check: true, allStaff: true });
    await renderApp("/memo?week=2027-06-14", DEMO.office);
    await click(await findButton("Add to the memo"));
    await type(await findField("Heading"), "Office to readers");
    await type(await findField("Text"), "This week.");
    await choose("For", "Reading intervention families");
    await click(await findButton("Send for review"));
    await findText("Sent for review.");
    const card = await waitFor(
      () =>
        [...document.querySelectorAll("main li")].find((li) =>
          li.textContent?.includes("Office to readers"),
        ),
      "the item",
    );
    expect(card.textContent).toContain("Reading intervention families");
    expect(card.textContent).toContain("Waiting to be checked");
  });
});
