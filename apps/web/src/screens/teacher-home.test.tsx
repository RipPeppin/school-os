// @vitest-environment happy-dom-server
import { expect, it } from "vitest";
import {
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findText,
  queryText,
  renderApp,
} from "../testing/app.tsx";

describeServer("teacher Home", () => {
  it("shows a failure with a retry, never that nothing is waiting", async () => {
    const teacher = fakeSchool(DEMO.teacher);
    teacher.network.refuse = "home/teacher";
    await renderApp("/", teacher);
    expect(await findButton("Try again")).toBeTruthy();
    expect(await findText("Needs you")).toBeTruthy();
    expect(queryText("Nothing is waiting for you.")).toBe(false);
  });

  it("leads a family's row with the child, then who wrote", async () => {
    await renderApp("/", fakeSchool(DEMO.teacher));
    expect(await findText("Omar Salem · Parent · Samira Salem")).toBeTruthy();
  });
});
