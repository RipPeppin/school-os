// @vitest-environment happy-dom-server
import { SectionId } from "@school-os/contract";
import { act } from "react";
import { expect, it } from "vitest";
import {
  buttons,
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

// An editor whose record someone else changed since it opened, on the real screens (issue 739).
const sectionId = SectionId.parse("section-49");
const CHANGED = "This changed after you opened it";
const MINE = "Save mine in place of the other version";
const THEIRS = "Drop mine and load the other version";
const UNSURE = "We couldn't tell if this was saved";

const off = (el: Element) => el.hasAttribute("disabled");
/** The Save button once it can be pressed: the form waits for its standards first (issue 807). */
const ready = (name: string) =>
  waitFor(() => buttons(name).find((b) => !off(b)), `${name} to be ready`);
/** Keyboard focus is on `el` or inside it, not lost to the page. */
const focusIn = (el: Element | null | undefined) =>
  waitFor(() => !!el && el.contains(document.activeElement), "focus to move there");
const problem = async (text: string) => (await findText(text)).closest("[tabindex='-1']");
/** Clicks "load theirs" with the answer held back, then lets it through. */
async function loadSlowly(network: { held?: Promise<void> | undefined }, meanwhile: () => unknown) {
  let answer = () => {};
  network.held = new Promise((resolve) => (answer = resolve));
  await click(await findButton(THEIRS));
  await findText("Loading the other version…");
  await meanwhile();
  network.held = undefined;
  await act(async () => answer());
}

describeServer("a unit editor opened before someone else's change", () => {
  const page = (title: string) => ({
    kind: "page" as const,
    title,
    body: { type: "doc" as const },
  });
  const pageTitles = () =>
    [...document.querySelectorAll("label")]
      .filter((l) => l.textContent === "Page title")
      .map((l) => document.getElementById(l.htmlFor))
      .map((el) => (el instanceof HTMLInputElement ? el.value : ""));
  const hideBox = async () =>
    waitFor(
      () =>
        [...document.querySelectorAll("label")].find((l) =>
          l.textContent?.startsWith("Hide this unit"),
        ),
      "the hide box",
    );

  async function editing(title: string, hidden = false) {
    const school = fakeSchool(DEMO.teacher);
    const { units } = school.client;
    const draft = { sectionId, title, hidden, items: [page("A"), page("B")] };
    const { id } = await units.save(draft);
    const stored = async () => {
      const unit = (await units.list({ sectionId })).find((u) => u.id === id);
      return (
        unit && [unit.title, unit.hidden, unit.items.map((i) => ("title" in i ? i.title : ""))]
      );
    };
    const theirs = (change: Partial<typeof draft>) => units.save({ ...draft, id, ...change });
    await renderApp(`/classes/${sectionId}/units`, school);
    const card = (await findText(title)).closest("section");
    if (!card) throw new Error("no unit card");
    await click(await findButton("Edit", card));
    await findField("Unit title");
    return { school, id, stored, theirs };
  }
  const save = async () => click(await ready("Save unit"));
  const closed = () => waitFor(() => !queryText("Edit unit"), "the editor to close");

  it("saves mine whole, hidden included, and asks again after a third change", async () => {
    const { stored, theirs } = await editing("Mine wins", true);
    await theirs({ title: "Theirs", hidden: false, items: [page("C")] });
    await type(await findField("Page title"), "A, mine");
    await save();
    await focusIn(await problem(CHANGED));
    // Hidden stays hidden, so there is nothing to warn about.
    expect(queryText("students and parents will see this unit")).toBe(false);
    expect(off(await findButton("Save unit"))).toBe(true);
    expect(pageTitles()).toEqual(["A, mine", "B"]);
    expect(await stored()).toEqual(["Theirs", false, ["C"]]);

    await theirs({ title: "Third" });
    await click(await findButton(MINE));
    await waitFor(() => buttons(MINE)[0], "the second refusal");
    await focusIn(await problem(CHANGED));
    expect((await stored())?.[0]).toBe("Third");
    await click(await findButton(MINE));
    await closed();
    expect(await stored()).toEqual(["Mine wins", true, ["A, mine", "B"]]);
  });

  it("says when saving mine shows a unit the other person hid", async () => {
    const { stored, theirs } = await editing("Would show");
    await theirs({ hidden: true });
    await save();
    await findText("students and parents will see this unit if you save yours");
    await click(await hideBox());
    await waitFor(() => !queryText("students and parents will see this unit"), "the note to go");
    await click(await findButton(MINE));
    await closed();
    expect(await stored()).toEqual(["Would show", true, ["A", "B"]]);
  });

  it("loads theirs, still meanwhile, and keeps the draft when that fails", async () => {
    const { school, stored, theirs } = await editing("Theirs wins");
    await theirs({ title: "Theirs", hidden: true, items: [page("C"), page("B")] });
    await type(await findField("Unit title"), "My title");
    // Every read of the units fails from here, the refresh after the refusal too.
    school.network.broken = "units/list";
    await save();
    await findText(CHANGED);
    await click(await findButton(THEIRS));
    await findText("The other version didn't load.");
    expect((await findField("Unit title")).value).toBe("My title");
    expect(pageTitles()).toEqual(["A", "B"]);
    await focusIn(await problem(CHANGED));

    school.network.broken = undefined;
    await loadSlowly(school.network, async () => {
      const title = await findField("Unit title");
      expect(title.closest("[inert]")).not.toBeNull();
      expect(off(await findButton("Save unit"))).toBe(true);
      expect(off(await findButton("Delete unit"))).toBe(true);
      await click(await findButton(MINE));
    });
    await waitFor(() => pageTitles().join() === "C,B", "their contents");
    expect((await findField("Unit title")).value).toBe("Theirs");
    expect((await findField("Unit title")).closest("[inert]")).toBeNull();
    expect(queryText(CHANGED)).toBe(false);
    await focusIn(await findText("Edit unit"));
    await type(await findField("Page title"), "C, again");
    await save();
    await closed();
    expect(await stored()).toEqual(["Theirs", true, ["C, again", "B"]]);
  });

  it("saves once when the reply is lost, and still asks if someone changed it since", async () => {
    const { school, stored, theirs } = await editing("Lost reply");
    await click(await hideBox());
    await type(await findField("Page title"), "A, mine");
    school.network.lost = "units/save";
    await save();
    await focusIn(await problem(UNSURE));
    school.network.lost = undefined;
    // The first save landed; sent again, it changes nothing.
    await save();
    await closed();
    expect(await stored()).toEqual(["Lost reply", true, ["A, mine", "B"]]);

    const card = (await findText("Lost reply")).closest("section");
    await click(await findButton("Edit", card ?? undefined));
    await type(await findField("Page title"), "A, newer");
    school.network.lost = "units/save";
    await save();
    await findText(UNSURE);
    school.network.lost = undefined;
    await theirs({ title: "Theirs", hidden: false });
    await save();
    await findText(CHANGED);
    await click(await findButton(MINE));
    await closed();
    expect(await stored()).toEqual(["Lost reply", true, ["A, newer", "B"]]);
  });

  it("warns that a new unit may be there already when the reply is lost", async () => {
    const school = fakeSchool(DEMO.teacher);
    await renderApp(`/classes/${sectionId}/units`, school);
    await click(await findButton("New unit"));
    await type(await findField("Unit title"), "Brand new");
    school.network.lost = "units/save";
    await save();
    await findText("saving again could add it twice");
    expect((await findField("Unit title")).value).toBe("Brand new");
    // The list below shows it.
    await waitFor(
      () => [...document.querySelectorAll("section h3")].some((h) => h.textContent === "Brand new"),
      "the unit in the list",
    );
  });

  it("keeps the draft to read when the unit was deleted, before the save or after the refusal", async () => {
    const { school, id, theirs } = await editing("Deleted");
    await type(await findField("Page title"), "A, mine");
    await theirs({ title: "Deleted", hidden: true });
    await save();
    await findText(CHANGED);
    // The refusal's own refresh first, or its answer from before the delete is what loads.
    await act(async () => {
      await school.sent.refresh();
    });
    await school.client.units.delete({ id });
    await click(await findButton(THEIRS));
    await focusIn(await problem("This was deleted while you were editing"));
    await act(async () => {
      await school.sent.refresh();
    });
    expect(pageTitles()).toEqual(["A, mine", "B"]);
    expect(off(await findButton("Save unit"))).toBe(true);
    await click(await findButton("Cancel"));
    await waitFor(() => !queryText("Deleted"), "the unit to go");
  });
});

describeServer("an assignment form opened before someone else's change", () => {
  const LATER = "2026-12-12T00:00:00";
  async function editing(title: string, assignedAt: string | null = null) {
    const school = fakeSchool(DEMO.teacher);
    const { assignments } = school.client;
    const { categories } = await assignments.list({ sectionId });
    const draft = {
      sectionId,
      categoryId: categories[0]?.id ?? "",
      title,
      kind: "homework" as const,
      description: "Page 12",
      dueAt: "2026-12-14T15:00:00",
      pointsPossible: 10,
      submission: "online" as const,
      attachments: [],
      assignedAt,
    };
    const id = (await assignments.save(draft)).lineItem.id;
    const stored = async () => {
      const { lineItem } = (await assignments.queue({ assignmentId: id })).assignment;
      return [lineItem.title, lineItem.description, lineItem.assignedAt.slice(0, 10)];
    };
    const theirs = (change: Partial<typeof draft>) => assignments.save({ ...draft, id, ...change });
    await renderApp(`/classes/${sectionId}/assignments/${id}`, school);
    const open = async () => {
      await click(await findButton("Edit"));
      return findField("Title");
    };
    await open();
    return { school, id, stored, theirs, open };
  }
  const save = async () => click(await ready("Save assignment"));
  const closed = () => waitFor(() => !document.querySelector("[role=dialog]"), "the form to close");
  const dialog = () => document.querySelector("[role=dialog]");
  const close = async () => {
    await click(await findButton("Close", dialog() ?? undefined));
    await closed();
  };

  it("keeps what was typed through later refetches of a deleted assignment", async () => {
    const { school, id } = await editing("Deleted under the form");
    await type(await findField("Title"), "Mine");
    const db = await import("../../../server/src/db/index.ts");
    const [{ url } = { url: "" }] = await db.controlDb
      .select({ url: db.controlSchema.school.databaseUrl })
      .from(db.controlSchema.school);
    for (const [table, column] of [
      ["result", "line_item_id"],
      ["line_item", "id"],
    ])
      await db.schoolDb(url).$client.query(`delete from ${table} where ${column} = $1`, [id]);
    await act(async () => {
      await school.sent.refresh();
    });
    await findText("Assignment not found");
    // Held, so the page is drawn while the second refetch has neither data nor an error.
    let answer = () => {};
    school.network.held = new Promise<void>((resolve) => (answer = resolve));
    school.network.heldOnly = "assignments/queue";
    let refreshed: Promise<unknown> = Promise.resolve();
    await act(async () => {
      refreshed = school.sent.refresh();
      await new Promise((r) => setTimeout(r, 50));
    });
    await waitFor(() => !queryText("Assignment not found"), "the page to be loading again");
    expect((await findField("Title")).value).toBe("Mine");
    school.network.held = undefined;
    await act(async () => {
      answer();
      await refreshed;
    });
    await findText("Assignment not found");
    expect((await findField("Title")).value).toBe("Mine");
  });

  it("saves mine whole, its later day included, and asks again after a third change", async () => {
    const { stored, theirs } = await editing("Mine wins", LATER);
    await theirs({ title: "Theirs", assignedAt: null });
    await type(await findField("Instructions"), "Mine");
    await save();
    await focusIn(await problem(CHANGED));
    expect(queryText("students and parents will see this assignment")).toBe(false);
    expect(await stored()).toEqual(["Theirs", "Page 12", "2026-12-09"]);
    await theirs({ title: "Third" });
    await click(await findButton(MINE));
    await waitFor(() => buttons(MINE)[0], "the second refusal");
    expect((await stored())[0]).toBe("Third");
    await click(await findButton(MINE));
    await closed();
    expect(await stored()).toEqual(["Mine wins", "Mine", "2026-12-12"]);
  });

  it("says when saving mine shows scheduled work, and loads theirs, still meanwhile", async () => {
    const { school, stored, theirs } = await editing("Theirs wins");
    await theirs({ description: "Newer", assignedAt: LATER });
    await type(await findField("Title"), "Typo fixed");
    school.network.broken = "assignments/queue";
    await save();
    await findText("students and parents will see this assignment if you save yours");
    await click(await findButton(THEIRS));
    await findText("The other version didn't load.");
    expect((await findField("Title")).value).toBe("Typo fixed");

    school.network.broken = undefined;
    await loadSlowly(school.network, async () =>
      expect((await findField("Title")).closest("[inert]")).not.toBeNull(),
    );
    await waitFor(() => !queryText(CHANGED), "their version");
    expect((await findField("Title")).value).toBe("Theirs wins");
    expect((await findField("Instructions")).value).toBe("Newer");
    expect((await findField("Show to students on")).value).toBe("2026-12-12");
    await focusIn(dialog());
    await type(await findField("Title"), "Typo fixed");
    await save();
    await closed();
    expect(await stored()).toEqual(["Typo fixed", "Newer", "2026-12-12"]);
  });

  it("saves once when the reply is lost", async () => {
    const { school, stored } = await editing("Lost reply", LATER);
    await type(await findField("Title"), "Lost reply, mine");
    school.network.lost = "assignments/save";
    await save();
    await focusIn(await problem(UNSURE));
    school.network.lost = undefined;
    await save();
    await closed();
    expect(await stored()).toEqual(["Lost reply, mine", "Page 12", "2026-12-12"]);
  });

  it("asks before saving text kept on the device over a change made since it was typed", async () => {
    const { school, stored, theirs, open } = await editing("Kept draft");
    await type(await findField("Instructions"), "Typed last week");
    await close();
    await theirs({ description: "Newer" });
    await act(async () => {
      await school.sent.refresh();
    });
    await open();
    expect((await findField("Instructions")).value).toBe("Typed last week");
    await save();
    await findText(CHANGED);
    expect((await stored())[1]).toBe("Newer");
    await click(await findButton(THEIRS));
    await waitFor(() => !queryText(CHANGED), "their version");
    expect((await findField("Instructions")).value).toBe("Newer");
    // The kept text is gone for good.
    await close();
    await open();
    expect((await findField("Instructions")).value).toBe("Newer");
  });

  it("forgets the version of text that was typed and cleared again", async () => {
    const { school, stored, theirs, open } = await editing("Cleared");
    await type(await findField("Instructions"), "Never mind");
    await type(await findField("Instructions"), "");
    await close();
    await theirs({ description: "Newer" });
    await act(async () => {
      await school.sent.refresh();
    });
    await open();
    await type(await findField("Title"), "Cleared, mine");
    await save();
    await closed();
    expect(await stored()).toEqual(["Cleared, mine", "Newer", "2026-12-09"]);
  });

  it("keeps the draft when the assignment is gone", async () => {
    const { id } = await editing("Gone");
    await type(await findField("Title"), "Mine");
    // No screen deletes an assignment, so its row goes from under the form.
    const db = await import("../../../server/src/db/index.ts");
    const [{ url } = { url: "" }] = await db.controlDb
      .select({ url: db.controlSchema.school.databaseUrl })
      .from(db.controlSchema.school);
    await db.schoolDb(url).$client.query("delete from line_item where id = $1", [id]);
    await save();
    await focusIn(await problem("This was deleted while you were editing"));
    expect((await findField("Title")).value).toBe("Mine");
    expect(off(await findButton("Save assignment"))).toBe(true);
  });
});
