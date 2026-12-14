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

describeServer("a teacher who shows other teachers' events", () => {
  it("sees them as one entry a day", async () => {
    localStorage.setItem(`calendar-other-teachers:${DEMO.teacher}`, "true");
    await renderApp("/calendar");
    expect(await findText(/^Other teachers · \d+ events?$/)).toBeTruthy();
  });

  it("gets an error when their own classes don't load, since nothing can be told apart", async () => {
    localStorage.setItem(`calendar-other-teachers:${DEMO.teacher}`, "true");
    const { client } = fakeSchool(DEMO.teacher);
    const calendar = new Proxy(client.calendar, {
      get: (target, key) =>
        key === "sections" ? () => Promise.reject(new Error("offline")) : Reflect.get(target, key),
    });
    const broken = new Proxy(client, {
      get: (target, key) => (key === "calendar" ? calendar : Reflect.get(target, key)),
    });
    await renderApp("/calendar", { client: broken });
    expect(await findText("The calendar could not load.")).toBeTruthy();
    expect(queryText("Other teachers ·")).toBeFalsy();
  });
});
