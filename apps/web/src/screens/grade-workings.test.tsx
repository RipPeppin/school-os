// @vitest-environment happy-dom-server
// Issue 801: the page that explains a grade says how the class counts, by the categories it has.
import { expect, it } from "vitest";
import {
  DEMO,
  describeServer,
  fakeSchool,
  findText,
  queryText,
  renderApp,
} from "../testing/app.tsx";

describeServer("how a grade is worked out", () => {
  it.each([
    { parts: [1], pointsOnly: true },
    { parts: [1, 0], pointsOnly: false },
    { parts: [0.6, 0.4], pointsOnly: false },
  ])("with shares of $parts, says there are no weights: $pointsOnly", async (c) => {
    const { client } = fakeSchool(DEMO.studentHigh);
    const studentId = DEMO.studentHigh;
    const [grade] = await client.gradebook.studentGrades({ studentId });
    const sectionId = grade!.section.id;
    const page = await client.gradebook.classPage({ studentId, sectionId });
    const [part] = page.workings!.parts;
    const parts = c.parts.map((share, i) => ({ ...part!, id: `part-${i}`, share }));
    const gradebook = new Proxy(client.gradebook, {
      get: (target, key) =>
        key === "classPage"
          ? () => Promise.resolve({ ...page, workings: { ...page.workings!, parts } })
          : Reflect.get(target, key),
    });
    const school = new Proxy(client, {
      get: (target, key) => (key === "gradebook" ? gradebook : Reflect.get(target, key)),
    });
    await renderApp(`/classes/${sectionId}/student/${studentId}/grade`, { client: school });
    await findText("What counts");
    expect(queryText("This class has no weights")).toBe(c.pointsOnly);
    expect(queryText("Each part has its own average")).toBe(!c.pointsOnly);
  });
});
