// @vitest-environment happy-dom-server
import { SectionId } from "@school-os/contract";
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

// Standards in the unit editor and the assignment form, on the real screens (issue 607).
const sectionId = SectionId.parse("section-49");
const lines = { code: "MA.912.GR.1.1", id: "standards-math-MA.912.GR.1.1" };
const congruence = { code: "MA.912.GR.1.2", id: "standards-math-MA.912.GR.1.2" };
const triangles = { code: "MA.912.GR.1.3", id: "standards-math-MA.912.GR.1.3" };
const boxOf = (code: string) =>
  [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith(code));
const checked = (code: string) =>
  document.getElementById(boxOf(code)?.htmlFor ?? "")?.getAttribute("aria-checked") === "true";
const CHANGED = "This changed after you opened it";

describeServer("standards someone else changed while an editor was open", () => {
  /** A unit or an assignment with one standard, open in the teacher's editor. */
  async function editing(kind: "unit" | "assignment", title: string) {
    const school = fakeSchool(DEMO.teacher);
    const { units, assignments } = school.client;
    const { categories } = await assignments.list({ sectionId });
    const unit = { sectionId, title, hidden: false, items: [], standardIds: [lines.id] };
    const work = {
      sectionId,
      categoryId: categories[0]!.id,
      title,
      kind: "homework" as const,
      description: "",
      dueAt: "2026-12-11T15:00:00",
      pointsPossible: 10,
      submission: "online" as const,
      attachments: [],
      standardIds: [lines.id],
    };
    const id =
      kind === "unit" ? (await units.save(unit)).id : (await assignments.save(work)).lineItem.id;
    const now = async () => {
      if (kind === "assignment") return assignments.queue({ assignmentId: id });
      const found = (await units.list({ sectionId })).find((u) => u.id === id);
      if (!found) throw new Error("no unit");
      return found;
    };
    const stored = async () => (await now()).standards.map((s) => s.id);
    /** Someone else saves the same work with other standards and nothing else changed. */
    const theirs = async (standardIds: string[]) => {
      const { version } = await now();
      if (kind === "unit") await units.save({ ...unit, id, standardIds, version });
      else await assignments.save({ ...work, id, standardIds, version });
    };
    await renderApp(
      kind === "unit" ? `/classes/${sectionId}/units` : `/classes/${sectionId}/assignments/${id}`,
      school,
    );
    const card = kind === "unit" ? (await findText(title)).closest("section") : undefined;
    await click(await findButton("Edit", card ?? undefined));
    await waitFor(() => checked(lines.code), "the editor's ticks");
    return { school, stored, theirs, save: async () => click(await findButton(`Save ${kind}`)) };
  }

  it.each(["unit", "assignment"] as const)(
    "asks before saving a %s over them, then keeps the version chosen",
    async (kind) => {
      const { stored, theirs, save } = await editing(kind, `Two sets of ticks, ${kind}`);
      await theirs([congruence.id, triangles.id]);
      await save();
      await findText(CHANGED);
      expect(await stored()).toEqual([congruence.id, triangles.id]);
      await click(await findButton("Drop mine and load the other version"));
      await waitFor(() => checked(congruence.code), "their ticks");
      expect(boxOf(lines.code)).toBeUndefined();
      expect(queryText(CHANGED)).toBe(false);

      await theirs([lines.id]);
      await click(boxOf(triangles.code)!);
      await save();
      await findText(CHANGED);
      await click(await findButton("Save mine in place of the other version"));
      await waitFor(() => !queryText(`Edit ${kind}`), "the editor to close");
      expect(await stored()).toEqual([congruence.id]);
    },
  );

  it("leaves off a standard unticked after a save whose reply was lost", async () => {
    const { school, stored, save } = await editing("unit", "Lost ticks");
    await click(await findButton("Add standards"));
    await click(await waitFor(() => boxOf(triangles.code), "the standard to tick"));
    school.network.lost = "units/save";
    await save();
    await findText("We couldn't tell if this was saved");
    expect(await stored()).toEqual([lines.id, triangles.id]);
    school.network.lost = undefined;
    await click(boxOf(triangles.code)!);
    await save();
    await click(await findButton("Save mine in place of the other version"));
    await waitFor(() => !queryText("Edit unit"), "the editor to close");
    expect(await stored()).toEqual([lines.id]);
  });
});

describeServer("a new assignment in a unit", () => {
  it("keeps a standard ticked by hand when its unit is cleared, and the Unit field when all else goes", async () => {
    const school = fakeSchool(DEMO.teacher);
    const { units, standards } = school.client;
    const { id } = await units.save({
      sectionId,
      title: "Short-lived",
      hidden: false,
      items: [],
      standardIds: [lines.id, triangles.id],
    });
    await renderApp(`/classes/${sectionId}/assignments`, school);
    await click(await findButton("New assignment"));
    await type(await findField("Title"), "Stranded");
    await type(await findField("Due"), "2026-12-11T15:00");
    await click(await findButton("Add standards"));
    const box = await waitFor(() => boxOf(lines.code), "the standard to tick");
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
    await units.save({ id, sectionId, title: "Short-lived", hidden: true, items: [] });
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
    // In the class's list.
    await findText("Stranded");
  });
});

describeServer("a class's coverage when a refresh fails", () => {
  it("says so above the last answer until trying again works", async () => {
    const school = fakeSchool(DEMO.teacher);
    await renderApp(`/classes/${sectionId}/units/coverage`, school);
    await findText(lines.code);
    school.network.refuse = "standards/coverage";
    await act(async () => {
      await school.sent.refresh();
    });
    await findText("You don't have permission to do that.");
    expect(queryText(lines.code)).toBe(true);
    school.network.refuse = undefined;
    await click(await findButton("Try again"));
    await waitFor(() => !queryText("You don't have permission to do that."), "the error to go");
    expect(queryText(lines.code)).toBe(true);
  });
});

// The sections that load last push Save down, so a click at that moment would miss it (issue 807).
describeServer("Save while the standards load", () => {
  const open = async (kind: "unit" | "assignment", school: ReturnType<typeof fakeSchool>) => {
    await renderApp(`/classes/${sectionId}/${kind}s`, school);
    const add = await findButton(`New ${kind}`);
    return () => click(add);
  };

  it.each(["unit", "assignment"] as const)("waits for them in a new %s", async (kind) => {
    const school = fakeSchool(DEMO.teacher);
    const openForm = await open(kind, school);
    let arrive = () => {};
    school.network.held = new Promise<void>((resolve) => (arrive = resolve));
    await openForm();
    const save = await findButton(`Save ${kind}`);
    expect(save.hasAttribute("disabled")).toBe(true);
    arrive();
    await findButton("Add standards");
    await waitFor(() => !save.hasAttribute("disabled"), "Save to be ready");
  });

  it.each(["unit", "assignment"] as const)("can save a new %s when they fail", async (kind) => {
    const school = fakeSchool(DEMO.teacher);
    const openForm = await open(kind, school);
    school.network.refuse = "standards/choices";
    await openForm();
    const save = await findButton(`Save ${kind}`);
    await waitFor(() => !save.hasAttribute("disabled"), "Save to work without the standards");
    expect(queryText("Add standards")).toBe(false);
  });
});

// Last: the sets it imports stay in this file's school.
describeServer("more standards than one page", () => {
  /** A set of the school's own for the class's subject, turned on. */
  async function withSet(count: number) {
    const school = fakeSchool(DEMO.principal);
    const { standards } = school.client;
    const rows = Array.from({ length: count }, (_, i) => `,Z.${i},Standard ${i},Math,10,`);
    const source = {
      kind: "csv" as const,
      title: `Long ${count}`,
      file: ["id,code,text,subject,grade,parent_code", ...rows].join("\n"),
    };
    const preview = await standards.preview({ source });
    if (preview.kind !== "ready") throw new Error("not ready");
    await standards.import({ source, fingerprint: preview.fingerprint });
    school.viewAs(DEMO.teacher);
    return school;
  }
  const focused = () => document.activeElement?.closest("li")?.textContent ?? "";

  it("loads the rest of a class's coverage and moves focus to the first new one (issue 608)", async () => {
    const school = await withSet(120);
    await renderApp(`/classes/${sectionId}/units/coverage`, school);
    // The new set comes first by title: "Long 120" before "Mathematics".
    await findText("Z.99");
    expect(queryText("Z.100")).toBe(false);
    await click(await findButton("Show more"));
    await findText("Z.119");
    await waitFor(() => focused().startsWith("Z.100"), "focus on the first new standard");
    expect(
      [...document.querySelectorAll("button")].some((b) => b.textContent === "Show more"),
    ).toBe(false);
  });

  it("does the same in the list to tick from", async () => {
    const school = await withSet(40);
    await renderApp(`/classes/${sectionId}/units`, school);
    await click(await findButton("New unit"));
    await click(await findButton("Add standards"));
    await findText("Z.24");
    await click(await findButton("Show more"));
    await findText("Z.39");
    await waitFor(() => focused().startsWith("Z.25"), "focus on the first new standard");
    expect(focused()).toContain("Standard 25");
  });
});
