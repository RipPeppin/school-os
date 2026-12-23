// @vitest-environment happy-dom-server
// Issue 925: a student who left keeps their record, and no page asks them or their family for work.
import { expect, it } from "vitest";
import {
  describeServer,
  fakeSchool,
  findText,
  queryText,
  renderApp,
  waitFor,
} from "../testing/app.tsx";

const STUDENT = "student-demo-7";
const PARENT = "guardian-demo-1";

const leave = async () => {
  const { client } = fakeSchool("staff-office");
  const { school } = await client.core.me();
  const admin = await import("../../../server/src/admin.ts");
  const args = ["--school", school.id, "--person", STUDENT, "--reason", "test"];
  expect(
    await admin.main(["admin", "set-leaving-date", ...args, "--on", "2026-12-09"], () => {}),
  ).toBe(0);
};

/** A class of the student's with work still missing. */
const missingClass = async () => {
  const { client } = fakeSchool(PARENT);
  for (const { section } of await client.gradebook.studentGrades({ studentId: STUDENT })) {
    const page = await client.gradebook.classPage({ studentId: STUDENT, sectionId: section.id });
    if (page.missing.length > 0) return section.id;
  }
  throw new Error("The fake student needs missing work.");
};

// One page per test: a rendered app stays on screen until its test ends.
describeServer("the pages of a student who left", () => {
  let section = "";
  const grades = () => `/grades?student=${STUDENT}&class=${section}`;
  const classPage = () => `/classes/${section}/student/${STUDENT}`;

  it("asks for the work while they attend", async () => {
    section = await missingClass();
    await renderApp(grades(), PARENT);
    expect(await findText("To raise this grade")).toBeTruthy();
    await leave();
  });

  it.each([PARENT, STUDENT])("asks %s for nothing on Grades", async (who) => {
    await renderApp(grades(), who);
    await findText("Recent grades");
    expect(queryText("To raise this grade")).toBe(false);
  });

  it.each([PARENT, STUDENT])("keeps the missing work as a record for %s", async (who) => {
    await renderApp(classPage(), who);
    await findText("Missing");
    expect(queryText("Still to turn in")).toBe(false);
    expect(queryText("turn this in")).toBe(false);
    expect(queryText("turned in.")).toBe(false);
  });

  it("says discussions are closed instead of refusing", async () => {
    await renderApp("/discussions", STUDENT);
    await waitFor(
      () => queryText("You have left the school, so discussions are closed."),
      "the note",
    );
    expect(queryText("permission")).toBe(false);
  });
});
