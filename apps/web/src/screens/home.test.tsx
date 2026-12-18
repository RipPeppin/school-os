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

describeServer("teacher Home staff announcements", () => {
  it("shows a group staff notice posted by the office", async () => {
    const office = fakeSchool(DEMO.office);
    await office.client.announcements.create({
      title: "Coach practice update",
      body: "Training is moving to the field at 3:30.",
      urgent: false,
      audience: { scope: "group", groupId: "group-soccer", to: "staff" },
    });

    await renderApp("/", DEMO.teacher);
    expect(await findText("Coach practice update")).toBeTruthy();
  });

  it("shows the teacher's own class notice", async () => {
    const teacher = fakeSchool(DEMO.teacher);
    const sections = await teacher.client.core.sections({});
    const section = sections[0];
    if (!section) throw new Error("Expected the fake teacher to have a class");
    await teacher.client.announcements.create({
      title: "Class reminder",
      body: "Bring the worksheet tomorrow.",
      urgent: false,
      audience: { scope: "section", sectionId: section.id },
    });

    await renderApp("/", DEMO.teacher);
    expect(await findText("Class reminder")).toBeTruthy();
  });

  it("does not show another teacher's class notice", async () => {
    const principal = fakeSchool(DEMO.principal);
    const allSections = await principal.client.core.sections({});
    const teacherOnly = fakeSchool(DEMO.teacher);
    const own = await teacherOnly.client.core.sections({});
    const ownIds = new Set(own.map((section) => section.id));
    const other = allSections.find((section) => !ownIds.has(section.id));
    if (!other) throw new Error("Expected another teacher's class");
    await principal.client.announcements.create({
      title: "Another class reminder",
      body: "This belongs to a different teacher.",
      urgent: false,
      audience: { scope: "section", sectionId: other.id },
    });

    await renderApp("/", DEMO.teacher);
    expect(queryText("Another class reminder")).toBe(false);
  });
});
