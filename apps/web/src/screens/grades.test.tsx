// @vitest-environment happy-dom-server
import { type ApiClient, type ClassGrade, SectionId } from "@school-os/contract";
import { expect, it } from "vitest";
import {
  DEMO,
  describeServer,
  fakeSchool,
  findText,
  queryText,
  renderApp,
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
