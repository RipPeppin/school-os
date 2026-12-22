// @vitest-environment happy-dom-server
import { SectionId } from "@school-os/contract";
import { act } from "react";
import { expect, it } from "vitest";
import {
  buttons,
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

// Two people in one unit, and work whose unit goes, on the real screens (issue 607).
const sectionId = SectionId.parse("section-49");
const page = (title: string) => ({ kind: "page" as const, title, body: { type: "doc" as const } });
const pageTitles = () =>
  [...document.querySelectorAll("label")]
    .filter((l) => l.textContent === "Page title")
    .map((l) => document.getElementById(l.htmlFor))
    .map((el) => (el instanceof HTMLInputElement ? el.value : ""));

describeServer("editing a unit someone else is changing", () => {
  const CHANGED = "Someone else changed what's in this unit";
  /** A unit holding pages A, B and C, open in the teacher's editor. */
  async function editing(title: string) {
    const school = fakeSchool(DEMO.teacher);
    const { units } = school.client;
    const { id } = await units.save({
      sectionId,
      title,
      hidden: false,
      items: [page("A"), page("B"), page("C")],
    });
    const stored = async () => (await units.list({ sectionId })).find((u) => u.id === id);
    const contents = async () => (await stored())?.items.map((i) => ("title" in i ? i.title : ""));
    /** Someone else's save, from the unit as it is now. */
    const theirs = async (...titles: string[]) =>
      units.save({
        id,
        sectionId,
        items: titles.map(page),
        itemsVersion: (await stored())?.itemsVersion ?? "",
      });
    await renderApp(`/classes/${sectionId}/units`, school);
    const card = (await findText(title)).closest("section");
    if (!card) throw new Error("no unit card");
    await click(await findButton("Edit", card));
    await findField("Unit title");
    return { school, id, stored, contents, theirs };
  }
  const renameFirst = async (title: string) => type(await findField("Page title"), title);
  const save = async () => click(await findButton("Save unit"));
  const closed = () => waitFor(() => !queryText("Edit unit"), "the editor to close");

  it("saves mine in place of theirs exactly, and asks again after a third change", async () => {
    const { contents, theirs } = await editing("Overwrite");
    await theirs("C", "B");
    await renameFirst("A, mine");
    await save();
    await findText(CHANGED);
    // Nothing came back or moved by itself.
    expect(pageTitles()).toEqual(["A, mine", "B", "C"]);
    expect(await contents()).toEqual(["C", "B"]);

    await theirs("Third");
    await click(await findButton("Save mine in place of theirs"));
    await waitFor(() => buttons("Save mine in place of theirs")[0], "the second refusal");
    expect(await contents()).toEqual(["Third"]);
    await click(await findButton("Save mine in place of theirs"));
    await closed();
    expect(await contents()).toEqual(["A, mine", "B", "C"]);
  });

  it("loads theirs exactly, and keeps the draft when that fails", async () => {
    const { school, contents, theirs } = await editing("Take theirs");
    await theirs("C", "B");
    await renameFirst("A, mine");
    await type(await findField("Unit title"), "My title");
    // Every read of the units fails from here, the one after the refusal too.
    school.network.refuse = "units/list";
    await save();
    await findText(CHANGED);
    await click(await findButton("Drop mine and load theirs"));
    await findText("Their version didn't load.");
    expect(pageTitles()).toEqual(["A, mine", "B", "C"]);
    expect((await findField("Unit title")).value).toBe("My title");

    school.network.refuse = undefined;
    await click(await findButton("Drop mine and load theirs"));
    await waitFor(() => pageTitles().join() === "C,B", "their contents");
    expect((await findField("Unit title")).value).toBe("Take theirs");
    expect(queryText(CHANGED)).toBe(false);
    await renameFirst("C, again");
    await save();
    await closed();
    expect(await contents()).toEqual(["C, again", "B"]);
  });

  it("saves once when the answer is lost and the teacher saves again", async () => {
    const { school, contents } = await editing("Lost answer");
    await renameFirst("A, mine");
    school.network.lost = "units/save";
    await save();
    await findText("The unit wasn't saved.");
    expect(pageTitles()).toEqual(["A, mine", "B", "C"]);
    school.network.lost = undefined;
    await save();
    await closed();
    expect(await contents()).toEqual(["A, mine", "B", "C"]);
  });

  it("hides the unit again after a save that showed it, whose answer was lost", async () => {
    const { school, id, stored } = await editing("Shown by mistake");
    const { units } = school.client;
    await click(await findButton("Cancel"));
    await units.save({ id, sectionId, hidden: true });
    await act(async () => {
      await school.sent.refresh();
    });
    const card = (await findText("Shown by mistake")).closest("section");
    await click(await findButton("Edit", card ?? undefined));
    const hide = async () => {
      const label = [...document.querySelectorAll("label")].find((l) =>
        l.textContent?.startsWith("Hide this unit"),
      );
      if (!label) throw new Error("no hide box");
      await click(label);
    };
    await hide();
    school.network.lost = "units/save";
    await save();
    await findText("The unit wasn't saved.");
    expect((await stored())?.hidden).toBe(false);
    school.network.lost = undefined;
    await hide();
    await save();
    await closed();
    expect((await stored())?.hidden).toBe(true);
  });

  it("says the unit was deleted and keeps the draft to read", async () => {
    const { school, id } = await editing("Deleted");
    await renameFirst("A, mine");
    await school.client.units.delete({ id });
    await save();
    await findText("This unit was deleted while you were editing");
    // The list without the unit has arrived too.
    await act(async () => {
      await school.sent.refresh();
    });
    expect(pageTitles()).toEqual(["A, mine", "B", "C"]);
    expect((await findButton("Save unit")).hasAttribute("disabled")).toBe(true);
    await click(await findButton("Cancel"));
    await waitFor(() => !queryText("Deleted"), "the unit to go");
  });
});

describeServer("a new assignment in a unit", () => {
  const checked = (code: string) =>
    [...document.querySelectorAll("label")].some(
      (l) =>
        l.textContent?.startsWith(code) &&
        document.getElementById(l.htmlFor)?.getAttribute("aria-checked") === "true",
    );
  const lines = { code: "MA.912.GR.1.1", id: "standards-math-MA.912.GR.1.1" };
  const triangles = { code: "MA.912.GR.1.3", id: "standards-math-MA.912.GR.1.3" };

  it("keeps a standard ticked by hand when its unit is cleared, and the Unit field when all else goes", async () => {
    const school = fakeSchool(DEMO.teacher);
    const { units, standards } = school.client;
    const { id } = await units.save({
      sectionId,
      title: "Short-lived",
      hidden: false,
      items: [],
      standards: { add: [lines.id, triangles.id], remove: [] },
    });
    await renderApp(`/classes/${sectionId}/assignments`, school);
    await click(await findButton("New assignment"));
    await type(await findField("Title"), "Stranded");
    await type(await findField("Due"), "2026-12-11T15:00");
    await click(await findButton("Add standards"));
    const box = await waitFor(
      () =>
        [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith(lines.code)),
      "the standard to tick",
    );
    await click(box);
    await waitFor(() => checked(lines.code), "the tick");
    await click(await findButton("Close the list"));
    await choose("Unit (optional)", "Short-lived");
    await waitFor(() => checked(triangles.code), "the unit's standards");
    await choose("Unit (optional)", "Not in a unit");
    await waitFor(() => !checked(triangles.code), "the unit's standard to go");
    expect(checked(lines.code)).toBe(true);

    // The hint follows the unit as it is now, not as it was when chosen.
    await choose("Unit (optional)", "Short-lived");
    expect(queryText("This unit is hidden")).toBe(false);
    await units.save({ id, sectionId, hidden: true });
    await act(async () => {
      await school.sent.refresh();
    });
    await findText("This unit is hidden");

    // The unit is deleted, then the school's only set is turned off.
    await units.delete({ id });
    school.viewAs(DEMO.principal);
    await standards.setActive({ setId: "standards-math", active: false });
    school.viewAs(DEMO.teacher);
    await act(async () => {
      await school.sent.refresh();
    });
    await findText("can't take this assignment any more");
    await click(await findButton("Save assignment"));
    await findText("can't take this assignment any more");
    await choose("Unit (optional)", "Not in a unit");
    await waitFor(() => !queryText("can't take this assignment any more"), "the refusal to go");
    school.viewAs(DEMO.principal);
    await standards.setActive({ setId: "standards-math", active: true });
    school.viewAs(DEMO.teacher);
    await click(await findButton("Save assignment"));
    await findText("Assignment saved");
    const { assignments } = await school.client.assignments.list({ sectionId });
    expect(assignments.some((a) => a.assignment.lineItem.title === "Stranded")).toBe(true);
  });
});
