// @vitest-environment happy-dom-server
import { SectionId } from "@school-os/contract";
import { ApiProvider } from "@school-os/contract/react";
import { RubricView } from "@school-os/module-rubrics/pages/levels.tsx";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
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
import i18n from "../lib/i18n.ts";
import { queryCache } from "../lib/query-cache.ts";
import { groups as arGroups } from "../locales/ar/groups.ts";
import { saveDraft } from "@school-os/ui/lib/drafts";
import { saveProblem as arSaveProblem } from "../locales/ar/saveProblem.ts";

// The quiz, rubric, lunch week and group editors, opened before someone else's change (issue 983).
const sectionId = SectionId.parse("section-49");
const quizId = `${sectionId}-quiz-1`;
const CHANGED = "This changed after you opened it";
const MINE = "Save mine in place of the other version";
const THEIRS = "Drop mine and load the other version";
const DELETED = "This was deleted while you were editing";

const off = (el: Element) => el.hasAttribute("disabled");
const press = async (name: string | RegExp) =>
  click(await waitFor(() => buttons(name).find((b) => !off(b)), `${name} to be ready`));
const gone = () => waitFor(() => !queryText(CHANGED), "the choice to go");
/** `waitFor` for a check that asks the server. */
const eventually = async (check: () => Promise<boolean>, what: string) => {
  for (let i = 0; i < 400; i++) {
    if (await check()) return;
    await act(() => new Promise((r) => setTimeout(r, 10)));
  }
  throw new Error(`Timed out waiting for ${what}.`);
};
const field = (selector: string) =>
  waitFor(() => document.querySelector<HTMLInputElement>(selector), selector);

describeServer("an editor opened before someone else's change", () => {
  it("quiz: loads theirs, then saves mine", async () => {
    const school = fakeSchool(DEMO.teacher);
    const { quizzes } = school.client;
    const stored = async () => (await quizzes.get({ assignmentId: quizId }))!;
    const theirs = async (attempts: number) => {
      const { version: _, ...quiz } = await stored();
      await quizzes.save({ ...quiz, attempts });
    };
    await renderApp(`/classes/${sectionId}/assignments/${quizId}/questions`, school);
    const attempts = () => findField("Attempts allowed");

    await type(await attempts(), "3");
    await theirs(5);
    await press("Save questions");
    await findText(CHANGED);
    await findText("attempts already handed in keep the questions and scores");
    expect((await attempts()).value).toBe("3");
    expect((await stored()).attempts).toBe(5);
    await press(THEIRS);
    await gone();
    expect((await attempts()).value).toBe("5");

    await type(await attempts(), "4");
    await theirs(6);
    await press("Save questions");
    await findText(CHANGED);
    await press(MINE);
    await gone();
    await findText("Questions saved");
    expect((await stored()).attempts).toBe(4);
    // The next save is over its own.
    await type(await attempts(), "2");
    await press("Save questions");
    await eventually(async () => (await stored()).attempts === 2, "the save");
    expect(queryText(CHANGED)).toBe(false);
  });

  // The refusal is the choice's to report: it must not drop the page under the editor (issue 981).
  it.each(["quizzes/get", "gradebook/gradingRules", "groups/get"])(
    "keeps the editor and what was typed when loading theirs is refused (%s)",
    async (procedure) => {
      const group = procedure === "groups/get";
      const rules = procedure === "gradebook/gradingRules";
      const school = fakeSchool(group ? DEMO.principal : DEMO.teacher);
      const { gradebook, groups, quizzes } = school.client;
      let label = "Attempts allowed";
      let save: string = "Save questions";
      if (group) {
        const made = await groups.save({
          name: "Refused readers",
          kindId: "activity",
          ownerId: DEMO.principal,
          staffIds: [],
          studentIds: [],
          schedule: null,
        });
        await renderApp(`/groups/${made.id}`, school);
        await press("Change the group");
        [label, save] = ["Name", "Save"];
        await type(await findField(label), "7");
        await groups.save({
          ...(await groups.get({ id: made.id })).groups[0]!,
          name: "Theirs",
          version: undefined,
        });
      } else if (rules) {
        await renderApp(`/classes/${sectionId}/grades`, school);
        await press("Grading rules");
        [label, save] = ["Missing work: percent given", "Save rules"];
        await type(await findField(label), "7");
        const stored = await gradebook.gradingRules({ sectionId });
        await gradebook.setGradingRules({ sectionId, ...stored, missingPercent: 40 });
      } else {
        await renderApp(`/classes/${sectionId}/assignments/${quizId}/questions`, school);
        await type(await findField(label), "7");
        const { version: _, ...quiz } = (await quizzes.get({ assignmentId: quizId }))!;
        await quizzes.save({ ...quiz, attempts: 9 });
      }
      await press(save);
      await findText(CHANGED);
      school.network.refuse = procedure;
      await press(THEIRS);
      await findText("The other version didn't load.");
      expect((await findField(label)).value).toBe("7");
    },
  );

  it("group: loading theirs also updates the page under the editor", async () => {
    const school = fakeSchool(DEMO.principal);
    const { groups } = school.client;
    const { id } = await groups.save({
      name: "Page under",
      kindId: "activity",
      ownerId: DEMO.principal,
      staffIds: [],
      studentIds: [],
      schedule: null,
    });
    const theirs = async (name: string) =>
      groups.save({
        ...(await groups.get({ id })).groups[0]!,
        name,
        version: undefined,
      });
    await renderApp(`/groups/${id}`, school);
    await press("Change the group");
    await type(await findField("Name"), "Mine");
    await theirs("Theirs one");
    await press("Save");
    await findText(CHANGED);
    // Changed again, after whatever the refused save refreshed: only loading theirs can show it.
    await act(async () => {
      await school.sent.refresh();
    });
    await theirs("Theirs two");
    await press(THEIRS);
    await gone();
    const headings = () => [...document.querySelectorAll("h1, h2")].map((h) => h.textContent);
    await waitFor(() => headings().includes("Theirs two"), "the page's heading to follow");
    expect(headings()).not.toContain("Theirs one");
  });

  it("quiz: what is kept for one quiz doesn't show under another", async () => {
    const school = fakeSchool(DEMO.teacher);
    const app = await renderApp(`/classes/${sectionId}/assignments/${quizId}/questions`, school);
    await findField("Attempts allowed");
    await act(() =>
      app.router.navigate({
        to: "/classes/$sectionId/assignments/$assignmentId/questions",
        params: { sectionId, assignmentId: `${sectionId}-quiz-none` },
      }),
    );
    await findText("The quiz didn't load. Check your connection and reload the page.");
    expect(queryText("Attempts allowed")).toBe(false);
  });

  it("rubric: what is kept for one student doesn't show under another", async () => {
    const school = fakeSchool(DEMO.teacher);
    const { assignments, rubrics } = school.client;
    const { categories } = await assignments.list({ sectionId });
    const assignmentId = (
      await assignments.save({
        sectionId,
        categoryId: categories[0]?.id ?? "",
        title: "Rubric kept",
        kind: "homework",
        description: "",
        dueAt: "2026-12-14T15:00:00",
        pointsPossible: 4,
        submission: "online",
        attachments: [],
        assignedAt: null,
      })
    ).lineItem.id;
    await rubrics.save({
      assignmentId,
      criteria: [{ title: "Neatness", levels: [{ title: "Neat", points: 4 }] }],
    });
    const [first, second] = (await assignments.queue({ assignmentId })).entries;
    const queryClient = new QueryClient({
      queryCache: queryCache(),
      defaultOptions: { queries: { retry: false } },
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const show = (studentId: string | undefined) =>
      act(async () =>
        root.render(
          <I18nextProvider i18n={i18n}>
            <ApiProvider client={school.client}>
              <QueryClientProvider client={queryClient}>
                <RubricView assignmentId={assignmentId} studentId={studentId} />
              </QueryClientProvider>
            </ApiProvider>
          </I18nextProvider>,
        ),
      );
    await show(first?.student.id);
    await findText("Neatness");
    const db = await import("../../../server/src/db/index.ts");
    const [{ url } = { url: "" }] = await db.controlDb
      .select({ url: db.controlSchema.school.databaseUrl })
      .from(db.controlSchema.school);
    for (const table of ["rubric_picks", "rubric", "result", "line_item"])
      await db
        .schoolDb(url)
        .$client.query(
          `delete from ${table} where ${table === "line_item" ? "id" : "line_item_id"} = $1`,
          [assignmentId],
        );
    await show(second?.student.id);
    await eventually(async () => queryClient.isFetching() === 0, "the second student's answer");
    expect(queryText("Neatness")).toBe(false);
    await act(async () => root.unmount());
  });

  it("quiz: keeps what was typed when the assignment is deleted and the query drops it", async () => {
    const school = fakeSchool(DEMO.teacher);
    const app = await renderApp(`/classes/${sectionId}/assignments/${quizId}/questions`, school);
    await type(await findField("Attempts allowed"), "3");
    const db = await import("../../../server/src/db/index.ts");
    const [{ url } = { url: "" }] = await db.controlDb
      .select({ url: db.controlSchema.school.databaseUrl })
      .from(db.controlSchema.school);
    for (const table of ["quiz_score", "quiz_attempt", "quiz", "result", "line_item"])
      await db
        .schoolDb(url)
        .$client.query(
          `delete from ${table} where ${table === "line_item" ? "id" : "line_item_id"} = $1`,
          [quizId],
        );
    await act(() => app.queryClient.invalidateQueries());
    // As a refused query does once issue 981's cache is in: back to never loaded.
    for (const query of app.queryClient.getQueryCache().getAll())
      if (query.state.error)
        await act(async () => query.setState({ data: undefined, dataUpdateCount: 0 }));
    // Asked again, the dropped query has no error for a moment; the editor stays.
    await act(() => app.queryClient.invalidateQueries());
    expect((await findField("Attempts allowed")).value).toBe("3");
    await press("Save questions");
    await findText(DELETED);
    expect((await findField("Attempts allowed")).value).toBe("3");
  });

  it("rubric: removing asks too, and save mine removes", async () => {
    const school = fakeSchool(DEMO.teacher);
    const { assignments, rubrics } = school.client;
    const id = (await assignments.list({ sectionId })).assignments.find(
      (a) => a.assignment.submission !== "quiz",
    )!.assignment.lineItem.id;
    const criteria = (title: string) => [{ title, levels: [{ title: "Full", points: 5 }] }];
    await rubrics.save({ assignmentId: id, criteria: criteria("First") });
    const stored = async () => (await rubrics.get({ assignmentId: id })).rubric?.criteria[0]?.title;
    await renderApp(`/classes/${sectionId}/assignments/${id}/rubric`, school);
    await findButton("Remove rubric");
    await rubrics.save({ assignmentId: id, criteria: criteria("Theirs") });
    await press("Remove rubric");
    await findText(CHANGED);
    expect(await stored()).toBe("Theirs");
    await press(MINE);
    await findText("Rubric removed");
    expect(await stored()).toBeUndefined();
  });

  it("lunch week: keeps the draft, and loads theirs", async () => {
    const school = fakeSchool(DEMO.office);
    const { lunch } = school.client;
    const stored = async () => (await lunch.menus({})).weeks[0]!;
    await renderApp("/lunch/manage", school);
    const meal = () => findField("Meal");
    await type(await meal(), "My soup");
    const week = await stored();
    await lunch.saveWeek({ ...week, deadline: `${week.startsOn}T07:00`, version: undefined });
    // happy-dom reads 6.50 as off a step of 0.01, which no browser does.
    for (const price of document.querySelectorAll("input[type=number]"))
      price.setAttribute("step", "any");
    await press("Save menu");
    await findText(CHANGED);
    await findText("Lunches already ordered stay ordered");
    expect((await meal()).value).toBe("My soup");
    await press(THEIRS);
    await gone();
    expect((await field("input[name=deadline]")).value).toBe(`${week.startsOn}T07:00`);
    expect((await meal()).value).not.toBe("My soup");
  });

  it("lunch week: save mine adds again a meal someone else removed", async () => {
    const school = fakeSchool(DEMO.office);
    const { lunch } = school.client;
    const stored = async () => (await lunch.menus({})).weeks[0]!;
    const before = await stored();
    await lunch.saveWeek({
      ...before,
      options: [
        ...before.options,
        { date: before.startsOn, name: "Added soup", caterer: "Cafe", priceCents: 500 },
      ],
      version: undefined,
    });
    await renderApp("/lunch/manage", school);
    await findField("Meal");
    const opened = await stored();
    await lunch.saveWeek({
      ...opened,
      options: opened.options.filter((o) => o.name !== "Added soup"),
      version: undefined,
    });
    for (const price of document.querySelectorAll("input[type=number]"))
      price.setAttribute("step", "any");
    await press("Save menu");
    await findText(CHANGED);
    await press(MINE);
    await gone();
    await eventually(
      async () => (await stored()).options.some((o) => o.name === "Added soup"),
      "the meal back",
    );
    expect(queryText("every meal's day must be in this week")).toBe(false);
  });

  it("lunch: a new week moved to a free date is no longer the refused one", async () => {
    const school = fakeSchool(DEMO.office);
    const { lunch } = school.client;
    const weeks = async () => (await lunch.menus({})).weeks;
    await renderApp("/lunch/manage", school);
    await findField("Meal");
    const last = () => [...document.querySelectorAll("form")].at(-1)!;
    const inLast = (selector: string) => last().querySelector<HTMLInputElement>(selector)!;
    const save = async () =>
      click([...last().querySelectorAll<HTMLButtonElement>("button[type=submit]")].at(-1)!);
    const startsOn = inLast("input[type=date]").value;
    await lunch.saveWeek({
      startsOn,
      deadline: `${startsOn}T07:00`,
      options: [],
      version: undefined,
    });
    await save();
    await findText(CHANGED);
    const later = (days: number) =>
      new Date(Date.parse(startsOn) + days * 86_400_000).toISOString().slice(0, 10);
    // Another date is another week: the refusal goes with the date.
    await type(inLast("input[type=date]"), later(28));
    await gone();
    // "Save mine" takes that week's version; if the save then fails, another date mustn't get it.
    await type(inLast("input[type=date]"), startsOn);
    await save();
    await findText(CHANGED);
    school.network.offline = true;
    await press(MINE);
    await findText("We couldn't tell if this was saved");
    school.network.offline = false;
    const free = later(35);
    await type(inLast("input[type=date]"), free);
    await save();
    await eventually(async () => (await weeks()).some((w) => w.startsOn === free), "the new week");
    expect(queryText(CHANGED)).toBe(false);
  });

  it("group kinds: save mine in Arabic keeps stored names, and a kind now in use", async () => {
    const school = fakeSchool(DEMO.principal);
    const { groups } = school.client;
    localStorage.setItem("language", "ar");
    const app = await renderApp("/groups/settings", school);
    await findText(arGroups.saveKinds);
    const { kinds } = await groups.list({});
    const camp = { id: "camp", name: "Camp", private: false };
    await groups.saveKinds({
      kinds: [...kinds.map((k, i) => (i === 0 ? { ...k, name: "Wellbeing" } : k)), camp],
    });
    await groups.save({
      name: "Summer",
      kindId: "camp",
      ownerId: DEMO.principal,
      staffIds: [],
      schedule: null,
    });
    await act(() => app.queryClient.invalidateQueries());
    await press(arGroups.saveKinds);
    await findText(arSaveProblem.saveMine);
    await press(arSaveProblem.saveMine);
    await findText(arGroups.kindsSaved);
    const stored = (await groups.list({})).kinds;
    expect(stored.map((k) => k.name)).toEqual([...kinds.map((k) => k.name), "Camp"]);
  });

  it("lunch week: a failed load of the other version keeps the draft", async () => {
    const school = fakeSchool(DEMO.office);
    const { lunch } = school.client;
    await renderApp("/lunch/manage", school);
    await type(await findField("Meal"), "My soup");
    const week = (await lunch.menus({})).weeks[0]!;
    // A deadline no earlier test in this file left: they share the school.
    await lunch.saveWeek({ ...week, deadline: `${week.startsOn}T06:00`, version: undefined });
    for (const price of document.querySelectorAll("input[type=number]"))
      price.setAttribute("step", "any");
    await press("Save menu");
    await findText(CHANGED);
    school.network.offline = true;
    await press(THEIRS);
    await findText("The other version didn't load");
    expect((await findField("Meal")).value).toBe("My soup");
  });

  it.each(["untouched", "after editing another kind"])(
    "group kinds: save mine in Arabic keeps the stored name of a kind that appeared, %s",
    async (how) => {
      const school = fakeSchool(DEMO.principal);
      const { groups } = school.client;
      const { kinds } = await groups.list({});
      const without = kinds.filter((k) => k.id !== "programme");
      const programme = kinds.find((k) => k.id === "programme")!;
      for (const g of (await groups.list({})).groups)
        if (g.kindId === "programme") await groups.delete({ id: g.id });
      await groups.saveKinds({ kinds: without });
      localStorage.setItem("language", "ar");
      const app = await renderApp("/groups/settings", school);
      await findText(arGroups.saveKinds);
      await groups.saveKinds({ kinds: [...without, programme] });
      await groups.save({
        name: "Summer",
        kindId: "programme",
        ownerId: DEMO.principal,
        staffIds: [],
        schedule: null,
      });
      await act(() => app.queryClient.invalidateQueries());
      const box = (n: number) => findField(arGroups.kindNameLabel.replace("{{n}}", String(n)));
      expect((await box(without.length + 1)).value).toBe(arGroups.kinds.programme);
      if (how !== "untouched") await type(await box(1), "Mine");
      await press(arGroups.saveKinds);
      // Untouched, the form holds what is stored, so there is nothing to choose.
      if (how !== "untouched") {
        await findText(arSaveProblem.saveMine);
        await press(arSaveProblem.saveMine);
      }
      await findText(arGroups.kindsSaved);
      const stored = (await groups.list({})).kinds;
      expect(stored.find((k) => k.id === "programme")?.name).toBe(programme.name);
    },
  );

  it("group: loads theirs, and keeps what was typed when the group is deleted", async () => {
    const school = fakeSchool(DEMO.principal);
    const { groups } = school.client;
    const { id } = await groups.save({
      name: "Readers",
      kindId: "activity",
      ownerId: DEMO.principal,
      staffIds: [],
      studentIds: [],
      schedule: null,
    });
    const app = await renderApp(`/groups/${id}`, school);
    await press("Change the group");
    await type(await findField("Name"), "Mine");
    await groups.save({
      ...(await groups.get({ id })).groups[0]!,
      name: "Theirs",
      version: undefined,
    });
    await press("Save");
    await findText(CHANGED);
    await press(THEIRS);
    await gone();
    expect((await findField("Name")).value).toBe("Theirs");
    // The button that was pressed is gone; the focus stays in the form, not before "Delete group".
    expect(document.activeElement).toBe((await findField("Name")).closest("form"));
    await type(await findField("Name"), "Mine again");
    await groups.delete({ id });
    await act(() => app.queryClient.invalidateQueries());
    await press("Save");
    await findText(DELETED);
    expect((await findField("Name")).value).toBe("Mine again");
  });

  it("group kinds: loads theirs and is no longer unsaved", async () => {
    const school = fakeSchool(DEMO.principal);
    const { groups } = school.client;
    await renderApp("/groups/settings", school);
    const first = () => findField("Name of kind 1");
    await type(await first(), "Mine");
    const { kinds } = await groups.list({});
    await groups.saveKinds({
      kinds: kinds.map((k, i) => (i === 0 ? { ...k, name: "Theirs" } : k)),
    });
    await press(/^Save kinds$/);
    await findText(CHANGED);
    await press(THEIRS);
    await gone();
    expect((await first()).value).toBe("Theirs");
  });

  it("announcement: a draft keeps its version, loads theirs, then saves mine", async () => {
    const school = fakeSchool(DEMO.teacher);
    const { announcements } = school.client;
    const audience = { scope: "section" as const, sectionId };
    const { id } = await announcements.create({ audience, title: "Trip", body: "Friday" });
    const stored = async () => (await announcements.list({ announcementId: id }))[0]!;
    const theirs = (body: string) => announcements.update({ id, title: "Trip", body });
    const app = await renderApp(`/classes/${sectionId}/announcements`, school);
    const message = () => findField("Message");
    const edit = async () => {
      await click(await findButton(/^Trip/));
      await press("Edit announcement");
    };

    await edit();
    await type(await message(), "Mine");
    await press("Cancel");
    await theirs("Monday");
    await act(() => app.queryClient.invalidateQueries());
    // Opened again on the newer notice, the draft is still over what it was typed on.
    await edit();
    expect((await message()).value).toBe("Mine");
    await press("Save");
    await findText(CHANGED);
    expect((await stored()).body).toBe("Monday");
    await press(THEIRS);
    await gone();
    expect((await message()).value).toBe("Monday");
    expect(document.activeElement?.contains(await message())).toBe(true);

    await type(await message(), "Mine again");
    await theirs("Tuesday");
    await press("Save");
    await findText(CHANGED);
    await press(MINE);
    await eventually(async () => (await stored()).body === "Mine again", "the save");
  });

  it("staff group: loads theirs, saves mine, and keeps the name when the group is deleted", async () => {
    const school = fakeSchool(DEMO.principal);
    const { core } = school.client;
    const form = { name: "Hall duty", members: { kind: "teachers" as const }, roles: [] };
    const { id } = await core.saveGroup(form);
    const stored = async () => (await core.permissions()).groups.find((g) => g.id === id);
    const app = await renderApp("/permissions", school);
    const name = () => findField("Group name");

    await press("Edit Hall duty");
    await type(await name(), "Mine");
    await core.saveGroup({ ...form, id, name: "Theirs" });
    await press("Save");
    await findText(CHANGED);
    await press(THEIRS);
    await gone();
    expect((await name()).value).toBe("Theirs");
    expect(document.activeElement?.contains(await name())).toBe(true);

    await type(await name(), "Mine");
    await core.saveGroup({ ...form, id, name: "Third" });
    await press("Save");
    await findText(CHANGED);
    await press(MINE);
    await eventually(async () => (await stored())?.name === "Mine", "the save");

    await press("Edit Mine");
    await type(await name(), "Last");
    // Its only group, so the list behind the editor empties.
    for (const other of (await core.permissions()).groups)
      if (other.id !== id) await core.deleteGroup({ groupId: other.id });
    await core.deleteGroup({ groupId: id });
    await act(() => app.queryClient.invalidateQueries());
    await press("Save");
    await findText(DELETED);
    expect((await name()).value).toBe("Last");
  });

  /** Keeps `procedure`'s calls on their way until the returned function lets them land. */
  const holding = (school: ReturnType<typeof fakeSchool>, procedure: string) => {
    let answer = () => {};
    school.network.heldOnly = procedure;
    school.network.held = new Promise((resolve) => (answer = resolve));
    return () => {
      school.network.held = undefined;
      return act(async () => answer());
    };
  };
  const shut = (el: Element) => el.getAttribute("aria-disabled") === "true";
  const described = (el: Element) =>
    document.getElementById(el.getAttribute("aria-describedby") ?? "")?.textContent;

  it("announcement: Edit is off while its own save is on the way, and no old version returns", async () => {
    const school = fakeSchool(DEMO.principal);
    const { announcements } = school.client;
    const audience = { scope: "section" as const, sectionId };
    const { id } = await announcements.create({ audience, title: "Held", body: "Friday" });
    const stored = async () => (await announcements.list({ announcementId: id }))[0]!.body;
    await renderApp(`/classes/${sectionId}/announcements`, school);
    const message = () => findField("Message");
    const button = () => findButton("Edit announcement");
    const show = async () => click(await findButton(/^Held/));
    const back = () =>
      waitFor(() => buttons("Edit announcement").find((b) => !shut(b)), "Edit to come back");
    const save = async (body: string) => {
      await type(await message(), body);
      await press("Save");
    };

    await show();
    await click(await button());
    const land = holding(school, "announcements/update");
    await save("First");
    await press("Cancel");
    await show();
    expect(shut(await button())).toBe(true);
    expect(described(await button())).toBe("Saving…");
    await click(await button());
    expect(document.querySelector("textarea")).toBeNull();
    await land();

    await click(await back());
    await type(await message(), "Second");
    await press("Cancel");
    await show();
    await click(await back());
    expect((await message()).value).toBe("Second");
    const fail = holding(school, "announcements/update");
    await press("Save");
    await press("Cancel");
    await show();
    expect(shut(await button())).toBe(true);
    expect(queryText(CHANGED)).toBe(false);
    school.network.refuse = "announcements/update";
    await fail();
    await click(await back());
    school.network.refuse = undefined;
    await press("Save");
    await eventually(async () => (await stored()) === "Second", "the save after a failed one");
    expect(queryText(CHANGED)).toBe(false);

    await waitFor(() => !document.querySelector("textarea"), "the editor to close");
    await show();
    await click(await back());
    await type(await message(), "Mine");
    await announcements.update({ id, title: "Held", body: "Theirs" });
    await press("Save");
    await findText(CHANGED);
    expect(await stored()).toBe("Theirs");
  });

  it("staff group: Edit is off but keeps focus while its own save is on the way", async () => {
    const school = fakeSchool(DEMO.principal);
    const { core } = school.client;
    const form = { name: "Gate", members: { kind: "teachers" as const }, roles: [] };
    const { id } = await core.saveGroup(form);
    const stored = async () => (await core.permissions()).groups.find((g) => g.id === id)!.name;
    await renderApp("/permissions", school);
    const box = () => findField("Group name");
    const button = (name: string) => findButton(`Edit ${name}`);
    const back = (name: string) =>
      waitFor(() => buttons(`Edit ${name}`).find((b) => !shut(b)), "Edit to come back");
    const sendThenCancel = async (name: string, next: string) => {
      // As a real click does, which this one doesn't.
      const opener = await back(name);
      opener.focus();
      await click(opener);
      await type(await box(), next);
      const land = holding(school, "core/saveGroup");
      await press("Save");
      await press("Cancel");
      expect(shut(await button(name))).toBe(true);
      expect(described(await button(name))).toBe("Saving…");
      await eventually(
        async () => document.activeElement === (await button(name)),
        "focus to return to Edit",
      );
      await click(await button(name));
      expect(document.querySelector("[role=dialog]")).toBeNull();
      return land;
    };

    await (
      await sendThenCancel("Gate", "Gate one")
    )();
    const fail = await sendThenCancel("Gate one", "Lost");
    school.network.refuse = "core/saveGroup";
    await fail();
    await click(await back("Gate one"));
    school.network.refuse = undefined;
    await type(await box(), "Gate two");
    await press("Save");
    await eventually(async () => (await stored()) === "Gate two", "the save");
    expect(queryText(CHANGED)).toBe(false);

    await click(await back("Gate two"));
    await type(await box(), "Mine");
    await core.saveGroup({ ...form, id, name: "Theirs" });
    await press("Save");
    await findText(CHANGED);
    expect(await stored()).toBe("Theirs");
    const land = holding(school, "core/permissions");
    await press(THEIRS);
    expect(shut(await findButton(MINE))).toBe(true);
    await land();
    await gone();
  });

  it("student group: a late save leaves the editor opened since", async () => {
    const school = fakeSchool(DEMO.principal);
    const { groups } = school.client;
    const { id } = await groups.save({
      name: "Gardeners",
      kindId: "activity",
      ownerId: DEMO.principal,
      staffIds: [],
      studentIds: [],
      schedule: null,
    });
    const app = await renderApp(`/groups/${id}`, school);
    await press("Change the group");
    await type(await findField("Name"), "Growers");
    const land = holding(school, "groups/save");
    await press("Save");
    await press("Close");
    await press("Change the group");
    await land();
    await eventually(async () => app.queryClient.isMutating() === 0, "the first save to finish");
    expect(await findField("Name")).toBeTruthy();
  });

  /** A section notice by the principal, and its class page or direct link, ready to edit. */
  const notice = async (title: string, link = false) => {
    const school = fakeSchool(DEMO.principal);
    const { announcements } = school.client;
    const audience = { scope: "section" as const, sectionId };
    const { id } = await announcements.create({ audience, title, body: "Friday" });
    const stored = async () => (await announcements.list({ announcementId: id }))[0]!;
    const path = link ? `/?announcement=${id}` : `/classes/${sectionId}/announcements`;
    const app = await renderApp(path, school);
    const show = async () => click(await findButton(new RegExp(`^${title}`)));
    const edit = async () => {
      await show();
      await click(
        await waitFor(() => buttons("Edit announcement").find((b) => !shut(b)), "Edit to be ready"),
      );
    };
    const theirs = (next: { title: string; body: string }) => announcements.update({ id, ...next });
    return { school, app, id, stored, show, edit, theirs };
  };
  const value = async (label: string) => (await findField(label)).value;
  const write = async (label: string, text: string) => type(await findField(label), text);

  it.each([
    [false, "Save"],
    [true, "Save"],
    [false, THEIRS],
    [true, THEIRS],
  ])(
    "announcement: the only notice is deleted meanwhile, direct link %s, found by %s",
    async (link, found) => {
      const title = `Only ${link} ${found === THEIRS}`;
      const { school, id, edit, theirs } = await notice(title, link);
      const { announcements } = school.client;
      for (const other of await announcements.list({}))
        if (other.audience.scope === "section" && other.id !== id)
          await announcements.delete({ id: other.id });
      await edit();
      await write("Message", "Mine");
      if (found === THEIRS) {
        await theirs({ title, body: "Theirs" });
        await press("Save");
        await findText(CHANGED);
      }
      await announcements.delete({ id });
      await press(found);
      await findText(DELETED);
      await waitFor(() => !queryText(title), "the notice to leave the list");
      expect(await value("Message")).toBe("Mine");
    },
  );

  it.each([false, true])(
    "announcement: a teacher can save after Urgent is taken off, editor left open: %s",
    async (open) => {
      const school = fakeSchool(DEMO.teacher);
      const { announcements } = school.client;
      const audience = { scope: "section" as const, sectionId };
      const title = `Urgent ${open}`;
      const { id } = await announcements.create({ audience, title, body: "Friday" });
      const stored = async () => (await announcements.list({ announcementId: id }))[0]!;
      const principal = async (urgent: boolean) => {
        school.viewAs(DEMO.principal);
        await announcements.update({ id, title, body: "Friday", urgent });
        school.viewAs(DEMO.teacher);
      };
      await principal(true);
      const app = await renderApp(`/classes/${sectionId}/announcements`, school);
      const edit = async () => {
        await click(await findButton(new RegExp(title)));
        await press("Edit announcement");
      };
      await edit();
      await write("Message", "Mine");
      if (!open) await press("Cancel");
      await principal(false);
      if (!open) {
        await act(() => app.queryClient.invalidateQueries());
        await edit();
      }
      await press("Save");
      await findText(CHANGED);
      await press(MINE);
      await eventually(async () => (await stored()).body === "Mine", "the save");
      expect((await stored()).urgent).toBe(false);
    },
  );

  it("announcement: after loading theirs, a draft never carries older text", async () => {
    const { stored, edit, theirs } = await notice("Lost work");
    await edit();
    await write("Message", "Mine");
    await theirs({ title: "Their title", body: "Their message" });
    await press("Save");
    await findText(CHANGED);
    await press(THEIRS);
    await gone();
    await write("Message", "Mine on theirs");
    await press("Cancel");
    // The list behind shows theirs too.
    await click(await findButton(/^Their title/));
    await press("Edit announcement");
    expect(await value("Title")).toBe("Their title");
    expect(await value("Message")).toBe("Mine on theirs");
    await press("Save");
    await eventually(async () => (await stored()).body === "Mine on theirs", "the save");
    expect((await stored()).title).toBe("Their title");
  });

  it.each([false, true])(
    "announcement: a draft from before one object, on a notice edited since: %s",
    async (edited) => {
      const school = fakeSchool(DEMO.principal);
      const { announcements } = school.client;
      const audience = { scope: "section" as const, sectionId };
      const title = `Old draft ${edited}`;
      const { id } = await announcements.create({ audience, title, body: "Friday" });
      if (edited) await announcements.update({ id, title, body: "Newer" });
      await renderApp(`/classes/${sectionId}/announcements`, school);
      saveDraft(localStorage, `announcement:${id}:body`, "Typed before");
      await click(await findButton(new RegExp(`^${title}`)));
      await press("Edit announcement");
      expect(await value("Message")).toBe("Typed before");
      await press("Save");
      if (edited) await findText(CHANGED);
      else await findText("Saved");
      expect((await announcements.list({ announcementId: id }))[0]!.body).toBe(
        edited ? "Newer" : "Typed before",
      );
    },
  );

  it.each(["", "announcements/list"])(
    "announcement link: loading theirs keeps the editor, with %s failing",
    async (failing) => {
      const { school, edit, theirs } = await notice(`Linked ${failing.length}`, true);
      await edit();
      await write("Message", "Mine");
      await theirs({ title: `Linked ${failing.length}`, body: "Theirs" });
      await press("Save");
      await findText(CHANGED);
      const land = holding(school, "announcements/list");
      await press(THEIRS);
      expect(await value("Message")).toBe("Mine");
      if (failing) school.network.lost = failing;
      await land();
      if (failing) await findText("The other version didn't load");
      else await gone();
      expect(await value("Message")).toBe(failing ? "Mine" : "Theirs");
    },
  );

  // A refused read drops what its query held (issue 981): it must not be the page's own.
  it("announcement link: loading theirs keeps the editor when it is refused", async () => {
    const { school, edit, theirs } = await notice("Refused link", true);
    await edit();
    await write("Message", "Mine");
    await theirs({ title: "Refused link", body: "Theirs" });
    await press("Save");
    await findText(CHANGED);
    school.network.refuse = "announcements/list";
    await press(THEIRS);
    await findText("The other version didn't load");
    expect(await value("Message")).toBe("Mine");
  });

  it("staff group: loading theirs keeps the editor when it is refused", async () => {
    const school = fakeSchool(DEMO.principal);
    const { core } = school.client;
    const form = { name: "Refused duty", members: { kind: "teachers" as const }, roles: [] };
    const { id } = await core.saveGroup(form);
    await renderApp("/permissions", school);
    await press("Edit Refused duty");
    await write("Group name", "Mine");
    await core.saveGroup({ ...form, id, name: "Their refused duty" });
    await press("Save");
    await findText(CHANGED);
    school.network.refuse = "core/permissions";
    await press(THEIRS);
    await findText("The other version didn't load");
    expect(await value("Group name")).toBe("Mine");
  });

  it("announcement: a save whose answer is lost is still the person's own", async () => {
    const { school, stored, edit } = await notice("Answer lost");
    await edit();
    await write("Message", "First");
    school.network.lost = "announcements/update";
    await press("Save");
    await press("Cancel");
    await eventually(async () => (await stored()).body === "First", "the save to land");
    school.network.lost = undefined;
    await edit();
    await write("Message", "Second");
    await press("Save");
    await eventually(async () => (await stored()).body === "Second", "the next save");
    expect(queryText(CHANGED)).toBe(false);
  });

  it("staff group: a save whose answer is lost is still the person's own", async () => {
    const school = fakeSchool(DEMO.principal);
    const { core } = school.client;
    await core.saveGroup({ name: "Bus", members: { kind: "teachers" }, roles: [] });
    await renderApp("/permissions", school);
    const open = async (name: string) =>
      click(
        await waitFor(
          () => buttons(`Edit ${name}`).find((b) => !shut(b)),
          `Edit ${name} to be ready`,
        ),
      );
    await open("Bus");
    await write("Group name", "Bus one");
    school.network.lost = "core/saveGroup";
    await press("Save");
    await press("Cancel");
    await findButton("Edit Bus one");
    school.network.lost = undefined;
    await open("Bus one");
    await write("Group name", "Bus two");
    await press("Save");
    await findButton("Edit Bus two");
    expect(queryText(CHANGED)).toBe(false);
  });

  it("student group: a late save leaves newer typing", async () => {
    const school = fakeSchool(DEMO.principal);
    const { groups } = school.client;
    const { id } = await groups.save({
      name: "Weavers",
      kindId: "activity",
      ownerId: DEMO.principal,
      staffIds: [],
      studentIds: [],
      schedule: null,
    });
    const app = await renderApp(`/groups/${id}`, school);
    await press("Change the group");
    await write("Name", "Sent");
    const land = holding(school, "groups/save");
    await press("Save");
    await press("Close");
    await press("Change the group");
    await press("Throw away changes");
    await press("Change the group");
    await write("Name", "Typed since");
    await land();
    await eventually(async () => app.queryClient.isMutating() === 0, "the first save to finish");
    await press("Close");
    await press("Change the group");
    expect(await value("Name")).toBe("Typed since");
  });
});
