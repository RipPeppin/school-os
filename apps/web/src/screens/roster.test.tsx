// @vitest-environment happy-dom-server
import { personName } from "@school-os/ui/lib/format";
import { act } from "react";
import { expect, it } from "vitest";
import {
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

async function teacherClass() {
  const school = fakeSchool(DEMO.teacher);
  const [section] = await school.client.core.sections({});
  const list = await school.client.assignments.list({ sectionId: section!.id });
  const online = list.assignments.find((a) => a.assignment.submission === "online")!;
  return { school, sectionId: section!.id, assignmentId: online.assignment.lineItem.id };
}

describeServer("the assignment form", () => {
  it("marks what's missing, keeps the dialog open, then saves", async () => {
    const { school, sectionId } = await teacherClass();
    await renderApp(`/classes/${sectionId}/assignments`, school);
    await click(await findButton("New assignment"));

    const title = await findField("Title");
    const due = await findField("Due");
    const points = await findField("Points");
    await type(points, "");
    // Save waits for the form's standards (issue 807).
    await findButton("Add standards");
    await click(await findButton("Save assignment"));
    for (const field of [title, due, points])
      expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(queryText("Assignment saved")).toBe(false);

    await type(title, "Fractions practice");
    await type(due, "2026-12-20T09:00");
    await type(points, "20");
    expect(title.hasAttribute("aria-invalid")).toBe(false);
    await click(await findButton("Save assignment"));
    await findText("Assignment saved");
    await waitFor(() => !document.querySelector("[role=dialog]"), "the dialog to close");

    const list = await school.client.assignments.list({ sectionId });
    const made = list.assignments.find((a) => a.assignment.lineItem.title === "Fractions practice");
    expect(made?.assignment.lineItem).toMatchObject({
      dueAt: "2026-12-20T09:00:00",
      pointsPossible: 20,
    });
  });
});

describeServer("grading one assignment", () => {
  it("saves a score, moves to the next student, and still says who was saved", async () => {
    const { school, sectionId, assignmentId } = await teacherClass();
    const { entries } = await school.client.assignments.queue({ assignmentId });
    const [first, second] = entries.map((e) => personName(e.student));
    await renderApp(`/classes/${sectionId}/assignments/${assignmentId}`, school);

    await findText(`1 / ${entries.length}`);
    // The score is focused, so a teacher can type straight away.
    const score = await findField("Score");
    expect(document.activeElement).toBe(score);
    await type(score, "7");
    await click(await findButton("Save and next"));

    await findText(`2 / ${entries.length}`);
    expect(document.querySelector("form h3")?.textContent).toBe(second);
    await findText(`Saved for ${first}`);
    const { entries: after } = await school.client.assignments.queue({ assignmentId });
    expect(after[0]?.result?.score).toBe(7);
  });

  it("gives one student their own due date, and takes it back", async () => {
    const { school, sectionId, assignmentId } = await teacherClass();
    const { entries } = await school.client.assignments.queue({ assignmentId });
    const name = personName(entries[0]!.student);
    await renderApp(`/classes/${sectionId}/assignments/${assignmentId}`, school);

    await type(await findField(`Due date for ${name}`), "2026-12-30T08:00");
    await click(await findButton("Save date"));
    await findText("Due date saved");
    await findText(`${name} has their own due date.`);
    let queue = await school.client.assignments.queue({ assignmentId });
    expect(queue.entries[0]?.dueAt).toBe("2026-12-30T08:00:00");

    await click(await findButton("Use the class's date"));
    await waitFor(() => !queryText("has their own due date"), "the class's date to return");
    queue = await school.client.assignments.queue({ assignmentId });
    expect(queue.entries[0]?.dueAt).toBe(queue.assignment.lineItem.dueAt);
  });

  // The old window listeners kept stepping and saving under the Edit dialog (issue 472).
  it("moves with Alt+Down, and its shortcuts pause while a dialog is open", async () => {
    const { school, sectionId, assignmentId } = await teacherClass();
    const { entries } = await school.client.assignments.queue({ assignmentId });
    await renderApp(`/classes/${sectionId}/assignments/${assignmentId}`, school);
    const press = (init: KeyboardEventInit) =>
      act(async () => {
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, ...init }),
        );
      });

    await findText(`1 / ${entries.length}`);
    await press({ key: "ArrowDown", code: "ArrowDown", altKey: true });
    await findText(`2 / ${entries.length}`);

    await click(await findButton("Edit"));
    await waitFor(() => document.querySelector("[role=dialog]"), "the dialog to open");
    await press({ key: "ArrowDown", code: "ArrowDown", altKey: true });
    await press({ key: "Enter", code: "Enter", ctrlKey: true });
    expect(queryText(`2 / ${entries.length}`)).toBe(true);
    const after = await school.client.assignments.queue({ assignmentId });
    expect(after.entries[1]?.result).toEqual(entries[1]?.result);
  });
});
