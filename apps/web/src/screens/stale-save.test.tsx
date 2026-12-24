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
});
