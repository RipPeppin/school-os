// @vitest-environment happy-dom-server
import { type ApiClient, type ClassGrade, SectionId } from "@school-os/contract";
import { act } from "react";
import { expect, it } from "vitest";
import {
  buttons,
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findGroup,
  findText,
  queryText,
  renderApp,
  type,
  waitFor,
} from "../testing/app.tsx";

describeServer("a student whose grade trend doesn't load", () => {
  // Issue 427: a failed trend read as "a chart appears after a few grades".
  it("gets an error, not a promise of a chart later", async () => {
    const { client } = fakeSchool(DEMO.studentHigh);
    const gradebook = new Proxy(client.gradebook, {
      get: (target, key) =>
        key === "trend" ? () => Promise.reject(new Error("offline")) : Reflect.get(target, key),
    });
    const broken = new Proxy(client, {
      get: (target, key) => (key === "gradebook" ? gradebook : Reflect.get(target, key)),
    });
    const graded = (await client.gradebook.studentGrades({ studentId: DEMO.studentHigh })).find(
      (g) => g.percent !== null,
    );
    await renderApp(`/classes/${graded?.section.id}/student/${DEMO.studentHigh}`, {
      client: broken,
    });
    expect(await findText("Something went wrong. Try again.")).toBeTruthy();
    expect(queryText("A chart appears after a few grades.")).toBe(false);
  });
});

/** The school with these grades for every student. */
const withGrades = (client: ApiClient, list: ClassGrade[]) => {
  const gradebook = new Proxy(client.gradebook, {
    get: (target, key) =>
      key === "studentGrades" ? () => Promise.resolve(list) : Reflect.get(target, key),
  });
  return new Proxy(client, {
    get: (target, key) => (key === "gradebook" ? gradebook : Reflect.get(target, key)),
  });
};

describeServer("a family's classes (issue 800)", () => {
  it("puts missing work first and lowest first, and an ungraded class last, never as the lowest", async () => {
    const { client } = fakeSchool(DEMO.studentHigh);
    const [base] = await client.gradebook.studentGrades({ studentId: DEMO.studentHigh });
    const grade = (courseName: string, percent: number | null, missingCount: number) => ({
      ...base!,
      section: { ...base!.section, id: SectionId.parse(courseName), courseName },
      percent,
      letter: percent === null ? null : "B",
      missingCount,
    });
    const rows = [
      grade("Ungraded", null, 0),
      grade("High", 95, 0),
      grade("Zero", 0, 0),
      grade("Behind", 80, 1),
      grade("Ungraded and behind", null, 2),
      grade("Far behind", 60, 1),
    ];
    await renderApp("/classes", { client: withGrades(client, rows) });
    await findText("High");
    const texts = (selector: string) =>
      [...document.querySelectorAll(`main ${selector}`)].map((el) => el.textContent);
    expect(texts("h2")).toEqual(["Missing work", "Everything turned in"]);
    const order = ["Far behind", "Behind", "Ungraded and behind", "Zero", "High", "Ungraded"];
    const shown = texts("li");
    expect(shown).toHaveLength(order.length);
    for (const [i, name] of order.entries()) expect(shown[i]).toContain(name);
    expect(shown.at(-1)).toContain("Not graded yet");
  });

  it("leaves out a group with nothing in it", async () => {
    const { client } = fakeSchool(DEMO.studentHigh);
    const list = (await client.gradebook.studentGrades({ studentId: DEMO.studentHigh })).map(
      (g) => ({ ...g, missingCount: 0 }),
    );
    await renderApp("/classes", { client: withGrades(client, list) });
    await findText("Everything turned in");
    expect(queryText("Missing work")).toBe(false);
  });
});

type App = Awaited<ReturnType<typeof renderApp>>;
/** Waits for the page with this heading; returns its address. */
async function addressOf({ router }: App, heading: string | RegExp) {
  await waitFor(() => {
    const h1 = document.querySelector("main h1")?.textContent ?? "";
    return typeof heading === "string" ? h1 === heading : heading.test(h1);
  }, `the page ${heading}`);
  return router.state.location.href;
}

describeServer("getting to a family's classes (issue 800)", () => {
  it("opens Classes from an old Grades address, and from a search for Grades", async () => {
    const child = `/classes?student=${DEMO.studentHigh}`;
    const app = await renderApp(`/grades?student=${DEMO.studentHigh}`, DEMO.parent);
    expect(await addressOf(app, "Layla's classes")).toBe(child);
    await act(async () =>
      app.router.history.push(`/grades?student=${DEMO.studentHigh}&class=section-55`),
    );
    expect(await addressOf(app, "World History")).toBe(
      `/classes/section-55/student/${DEMO.studentHigh}`,
    );

    await click(await findButton(/Search or jump to/));
    const field = await waitFor(
      () => document.querySelector<HTMLInputElement>("[role=dialog] [role=combobox]"),
      "the search field",
    );
    await type(field, "grades");
    // What the search leaves out stays in the page, hidden.
    const found = () =>
      buttons(/./, document.querySelector("[role=dialog]")!).filter((b) => !b.closest("[hidden]"));
    await waitFor(() => !found().some((b) => /^Calendar/.test(b.textContent)), "the search");
    await click(
      await waitFor(() => found().find((b) => /^Classes/.test(b.textContent)), "Classes"),
    );
    expect(await addressOf(app, "Layla's classes")).toBe(child);
  });

  it("opens a student's own classes from an old Grades address", async () => {
    const app = await renderApp("/grades", DEMO.studentHigh);
    expect(await addressOf(app, "Your classes")).toBe("/classes");
  });

  it("takes a teacher who is also a parent between their classes and their child's", async () => {
    const app = await renderApp("/classes", "staff-homeroom-4");
    expect(await addressOf(app, "Your classes")).toBe("/classes");
    const choices = async () => buttons(/./, await findGroup("Choose a child"));
    const pressed = async () => (await choices()).map((b) => b.getAttribute("aria-pressed"));
    expect((await choices())[0]?.textContent).toBe("Your classes");
    expect((await pressed()).slice(0, 2)).toEqual(["true", "false"]);
    await click((await choices())[1]!);
    expect(await addressOf(app, /'s classes$/)).toMatch(/^\/classes\?student=/);
    expect((await pressed()).slice(0, 2)).toEqual(["false", "true"]);
    await click((await choices())[0]!);
    expect(await addressOf(app, "Your classes")).toBe("/classes");
  });

  it("offers a teacher with no child at the school no such choice", async () => {
    const app = await renderApp("/classes", DEMO.teacher);
    expect(await addressOf(app, "Your classes")).toBe("/classes");
    await findText("Math 7");
    expect(document.querySelector('[aria-label="Choose a child"]')).toBeNull();
  });

  it("says on the class page that a grade moved", async () => {
    const { client } = fakeSchool("student-demo-7");
    const { id } = (await client.core.sections({})).find((s) => s.courseName === "English 7")!;
    await renderApp(`/classes/${id}/student/student-demo-7`, "student-demo-7");
    const moved = await findText(/Up \d+ points in two weeks/);
    const region = moved.closest("section");
    const label = document.getElementById(region?.getAttribute("aria-labelledby") ?? "");
    expect(label?.textContent ?? region?.getAttribute("aria-label")).toBe("Grade");
  });
});
