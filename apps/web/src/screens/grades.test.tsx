// @vitest-environment happy-dom-server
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
    await renderApp("/grades", { client: broken });
    expect(await findText("Something went wrong. Try again.")).toBeTruthy();
    expect(queryText("A chart appears after a few grades.")).toBe(false);
  });
});
