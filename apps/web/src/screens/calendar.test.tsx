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

/** The teacher's client, with `calendar.sections` failing as if offline. */
const withoutSections = () => {
  const { client } = fakeSchool(DEMO.teacher);
  const calendar = new Proxy(client.calendar, {
    get: (target, key) =>
      key === "sections" ? () => Promise.reject(new Error("offline")) : Reflect.get(target, key),
  });
  return new Proxy(client, {
    get: (target, key) => (key === "calendar" ? calendar : Reflect.get(target, key)),
  });
};

describeServer("a teacher who shows other teachers' events", () => {
  it("sees them as one entry a day", async () => {
    localStorage.setItem(`calendar-other-teachers:${DEMO.teacher}`, "true");
    await renderApp("/calendar");
    expect(await findText(/^Other teachers · \d+ events?$/)).toBeTruthy();
  });

  it("gets an error when their own classes don't load, since nothing can be told apart", async () => {
    localStorage.setItem(`calendar-other-teachers:${DEMO.teacher}`, "true");
    await renderApp("/calendar", { client: withoutSections() });
    expect(await findText("The calendar could not load.")).toBeTruthy();
    expect(queryText("Other teachers ·")).toBeFalsy();
  });
});

describeServer("a teacher who keeps other teachers' events hidden", () => {
  // Issue 427: their own class events vanished, with no error, when their classes didn't load.
  it("gets an error, not a calendar missing their classes, when their classes don't load", async () => {
    localStorage.setItem(`calendar-other-teachers:${DEMO.teacher}`, "false");
    await renderApp("/calendar", { client: withoutSections() });
    expect(await findText("The calendar could not load.")).toBeTruthy();
  });
});
