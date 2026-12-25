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
    school.network.broken = "standards/coverage";
    await act(async () => {
      await school.sent.refresh();
    });
    await findText("The school system had a problem. Try again in a moment.");
    await findText("What you see below may be out of date.");
    expect(queryText(lines.code)).toBe(true);
    school.network.broken = undefined;
    await click(await findButton("Try again"));
    await waitFor(
      () => !queryText("The school system had a problem. Try again in a moment."),
      "the error to go",
    );
    expect(queryText("What you see below may be out of date.")).toBe(false);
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
  /** A set of the school's own for the class's subject, turned on, and the other tests' sets off. */
  async function withSet(count: number, title = `Long ${count}`, more: string[] = []) {
    const school = fakeSchool(DEMO.principal);
    const { standards } = school.client;
    for (const other of await standards.sets())
      if (other.active && other.id !== "standards-math")
        await standards.setActive({ setId: other.id, active: false });
    const rows = Array.from({ length: count }, (_, i) => `,Z.${i},Standard ${i},Math,10,`);
    rows.unshift(...more);
    const source = {
      kind: "csv" as const,
      title,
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

  /** The list to tick from, on 60 standards sorted first; `reimport` saves the set with other rows meanwhile. */
  async function openPicker(title: string) {
    const school = await withSet(60, title);
    const { standards } = school.client;
    await renderApp(`/classes/${sectionId}/units`, school);
    await click(await findButton("New unit"));
    await click(await findButton("Add standards"));
    await findText("Z.24");
    const asPrincipal = async <T,>(work: () => Promise<T>) => {
      school.viewAs(DEMO.principal);
      const done = await work();
      // Signs the teacher in again now, so the list's next call is the one it makes.
      school.viewAs(DEMO.teacher);
      await school.client.core.me();
      return done;
    };
    const setId = await asPrincipal(
      async () => (await standards.sets()).find((x) => x.title === title)!.id,
    );
    const reimport = (change: (rows: string[]) => string[]) =>
      asPrincipal(async () => {
        const now = (await standards.list({ setId })).map(
          (x) => `${x.sourceId},${x.code},${x.text},Math,10,`,
        );
        const file = ["id,code,text,subject,grade,parent_code", ...change(now)].join("\n");
        const source = { kind: "csv" as const, title, file };
        const preview = await standards.preview({ source, setId });
        if (preview.kind !== "ready") throw new Error("not ready");
        await standards.import({ source, setId, fingerprint: preview.fingerprint });
      });
    return { school, reimport };
  }
  /** The codes in the list to tick from, without the chosen ones under it. */
  const listed = () =>
    [
      ...document.querySelectorAll(
        'ul:not([aria-labelledby$="-chosen"]) > li > label bdi:first-child',
      ),
    ].map((el) => el.textContent);
  const z = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => `Z.${from + i}`);
  const sample = [lines.code, congruence.code, triangles.code];
  const forClass = (count: number) => `${count} standards for this class's subject and grade.`;
  /** Holds every answer after the first `free` calls until `arrive`. */
  function holdAfter(school: ReturnType<typeof fakeSchool>, free: number) {
    let calls = 0;
    let arrive = () => {};
    const slow = new Promise<void>((resolve) => (arrive = resolve));
    Object.defineProperty(school.network, "held", {
      configurable: true,
      get: () => (++calls > free ? slow : undefined),
    });
    return { arrive: () => act(async () => arrive()), waiting: () => calls > free };
  }
  const added = ",N.1,New one,Math,10,";

  it.each([
    {
      what: "one more at the start",
      title: "0 more",
      change: (rows: string[]) => [added, ...rows],
      now: ["N.1", ...z(0, 60)],
    },
    {
      what: "one more at the start and one fewer at the end",
      title: "0 same total",
      change: (rows: string[]) => [added, ...rows.slice(0, -1)],
      now: ["N.1", ...z(0, 59)],
    },
    {
      what: "one fewer at the start and one more at the end",
      title: "0 skipped",
      change: (rows: string[]) => [...rows.slice(1), added],
      now: [...z(1, 60), "N.1"],
    },
  ])(
    "lists each standard to tick once, with the right total, after $what (issue 849)",
    async ({ title, change, now }) => {
      const { reimport } = await openPicker(title);
      await click(boxOf("Z.0")!);
      await reimport(change);
      const all = [...now, ...sample];
      await click(await findButton("Show more"));
      await waitFor(() => listed().length > 25, "the next page");
      expect(listed()).toEqual(all.slice(0, 50));
      expect(queryText(forClass(all.length))).toBe(true);
      await waitFor(() => focused().startsWith("Z.25"), "focus after the last one shown before");
      await click(await findButton("Show more"));
      await waitFor(() => listed().length > 50, "the last page");
      expect(listed()).toEqual(all);
      // Ticked before the change; in one case it is retired now.
      const chosen = document.querySelector('ul[aria-labelledby$="-chosen"]')!;
      expect(chosen.textContent).toContain("Standard 0");
      expect(chosen.querySelector('[aria-checked="true"]')).not.toBeNull();
    },
  );

  it("keeps the list to tick from whole when loading it again fails, until pressing again", async () => {
    const { school, reimport } = await openPicker("0 fails");
    await reimport((rows) => [added, ...rows]);
    const again = holdAfter(school, 1);
    await click(await findButton("Show more"));
    await waitFor(again.waiting, "the list to load again");
    expect(listed()).toEqual(z(0, 25));
    expect(queryText(forClass(63))).toBe(true);
    school.network.broken = "standards/choices";
    await again.arrive();
    await findText("The school system had a problem. Try again in a moment.");
    expect(listed()).toEqual(z(0, 25));
    expect(queryText(forClass(63))).toBe(true);
    school.network.broken = undefined;
    await click(await findButton("Show more"));
    await waitFor(() => listed().length > 25, "the next page");
    expect(listed()).toEqual(["N.1", ...z(0, 49)]);
    expect(queryText("The school system had a problem. Try again in a moment.")).toBe(false);
  });

  it.each([
    { load: "the next page loads", title: "0 next", free: 0 },
    { load: "the list loads again", title: "0 again", free: 1 },
  ])(
    "keeps two searches apart when the set changed and the search changes while $load (issue 849)",
    async ({ title, free }) => {
      const { school, reimport } = await openPicker(title);
      const search = await findField("Search all standards by code or words");
      await reimport((rows) => [added, ...rows]);
      const load = holdAfter(school, free);
      await click(await findButton("Show more"));
      await waitFor(load.waiting, "the load to start");
      await act(async () => search.focus());
      await type(search, "new one");
      await waitFor(() => listed().length === 0, "the old search's rows to go");
      await load.arrive();
      await findText("1 standard found.");
      expect(listed()).toEqual(["N.1"]);
      await type(search, "");
      await waitFor(() => listed().length > 25, "the class's list");
      await waitFor(() => listed()[0] === "N.1", "the class's list as it is now");
      expect(listed()).toEqual(["N.1", ...z(0, 49)]);
      expect(queryText(forClass(64))).toBe(true);
      expect(document.activeElement).toBe(search);
    },
  );

  it("leaves the focus in the search box when someone types during a load", async () => {
    const { school } = await openPicker("0 focus");
    const search = await findField("Search all standards by code or words");
    const next = holdAfter(school, 0);
    await click(await findButton("Show more"));
    await waitFor(next.waiting, "the next page to load");
    await act(async () => search.focus());
    await next.arrive();
    await waitFor(() => listed().length === 50, "the next page");
    expect(document.activeElement).toBe(search);
  });

  /** The class's coverage page on 120 standards, sorted first, after one for grade 5. */
  async function openCoverage(title: string) {
    const school = await withSet(120, title, [",G5.1,Another grade,Math,5,"]);
    const { client } = school;
    await renderApp(`/classes/${sectionId}/units/coverage`, school);
    await findText("Z.99");
    /** The principal tags a visible unit with this set's standard while the page is open. */
    const tag = async (code: string) => {
      const { choices } = await client.standards.choices({
        sectionId,
        offset: 0,
        query: code,
      });
      const standard = choices.find((c) => c.code === code && c.setTitle === title);
      if (!standard) throw new Error(`no ${code}`);
      school.viewAs(DEMO.principal);
      const unit = { sectionId, title: `On ${code}`, hidden: false, items: [] };
      const { id } = await client.units.save({ ...unit, standardIds: [standard.id] });
      // Signs the teacher in again now, so the page's next call is the one it makes.
      school.viewAs(DEMO.teacher);
      await client.core.me();
      return async () => {
        school.viewAs(DEMO.principal);
        await client.units.delete({ id });
      };
    };
    return { school, tag };
  }
  const link = (name: string) =>
    [...document.querySelectorAll("a")].find((a) => a.textContent === name)!;
  const codes = () =>
    [...document.querySelectorAll("li[tabindex] bdi:first-child")].map((el) => el.textContent);
  const taught = () =>
    Number(
      [...document.querySelectorAll("dl > div")]
        .find((el) => el.textContent?.startsWith("Taught"))
        ?.querySelector("dd")?.textContent,
    );

  it("counts what was tagged on the next page meanwhile", async () => {
    const { tag } = await openCoverage("A1");
    const before = taught();
    const untag = await tag("Z.110");
    await click(await findButton("Show more"));
    await findText("On Z.110");
    expect(taught()).toBe(before + 1);
    await waitFor(() => focused().startsWith("Z.100"), "focus on the first new standard");
    await untag();
  });

  it("shows each standard once when a new one sorts before the next page", async () => {
    const { tag } = await openCoverage("A0");
    const untag = await tag("G5.1");
    await click(await findButton("Show more"));
    await findText("On G5.1");
    expect(codes().slice(0, 121)).toEqual([
      "G5.1",
      ...Array.from({ length: 120 }, (_, i) => `Z.${i}`),
    ]);
    await waitFor(() => focused().startsWith("Z.100"), "focus after the last one shown before");
    await untag();
  });

  it.each([
    { title: "A", then: "pressing it again" },
    { title: "9", then: "coming back later" },
  ])(
    "keeps the last whole answer when loading again fails, until $then",
    async ({ title, then }) => {
      const { school, tag } = await openCoverage(title);
      const before = taught();
      const untag = await tag("Z.110");
      let calls = 0;
      let fail = () => {};
      const second = new Promise<void>((resolve) => (fail = resolve));
      // The next page is answered; loading every page again waits.
      Object.defineProperty(school.network, "held", {
        configurable: true,
        get: () => (++calls > 1 ? second : undefined),
      });
      await click(await findButton("Show more"));
      await waitFor(() => calls > 1, "the second load to start");
      expect(queryText("Z.110")).toBe(false);
      expect(taught()).toBe(before);
      school.network.broken = "standards/coverage";
      await act(async () => fail());
      await findText("What you see below may be out of date.");
      expect(queryText("Z.110")).toBe(false);
      expect(taught()).toBe(before);
      school.network.broken = undefined;
      let usedMixed = false;
      if (then === "pressing it again") await click(await findButton("Show more"));
      else {
        let arrive = () => {};
        const slow = new Promise<void>((resolve) => (arrive = resolve));
        Object.defineProperty(school.network, "held", { configurable: true, value: slow });
        await click(link("Back to units"));
        await findButton("New unit");
        // The link shows only once there is an answer to use, and the one left behind is mixed.
        usedMixed = !!link("Standards coverage");
        await act(async () => arrive());
        await waitFor(() => !!link("Standards coverage"), "the way back to the coverage");
        await click(link("Standards coverage"));
      }
      expect(usedMixed).toBe(false);
      await findText("On Z.110");
      expect(taught()).toBe(before + 1);
      await untag();
    },
  );

  it("drops the old rows when loading again is refused", async () => {
    const { school, tag } = await openCoverage("C403");
    const untag = await tag("Z.110");
    let calls = 0;
    let fail = () => {};
    const second = new Promise<void>((resolve) => (fail = resolve));
    Object.defineProperty(school.network, "held", {
      configurable: true,
      get: () => (++calls > 1 ? second : undefined),
    });
    await click(await findButton("Show more"));
    await waitFor(() => calls > 1, "the second load to start");
    school.network.refuse = "standards/coverage";
    await act(async () => fail());
    await findText("You don't have permission to do that.");
    await findButton("Try again");
    expect(queryText("Z.99")).toBe(false);
    expect(queryText("Loading…")).toBe(false);
    school.network.refuse = undefined;
    await untag();
  });
});
