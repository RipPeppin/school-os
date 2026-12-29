// @vitest-environment happy-dom-server
import { personName } from "@school-os/ui/lib/format";
import { act } from "react";
import { expect, it, onTestFinished } from "vitest";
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

const described = (field: HTMLElement) =>
  (field.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");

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
    for (const field of [title, due, points]) {
      expect(field.getAttribute("aria-invalid")).toBe("true");
      expect(described(field)).toBe("Fill this in.");
    }
    expect(document.activeElement).toBe(title);
    expect(queryText("Assignment saved")).toBe(false);

    // The contract's limits, in words that say them.
    const instructions = await findField("Instructions");
    await type(title, "a".repeat(201));
    expect(described(title)).toBe("Use no more than 200 characters.");
    await type(points, "10001");
    expect(described(points)).toBe("Enter 10000 or less.");
    await type(points, "0");
    expect(described(points)).toBe("Enter a number more than 0.");
    await type(instructions, "a".repeat(10_001));
    expect(described(instructions)).toBe("Use no more than 10000 characters.");
    await type(instructions, "");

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

describeServer("the assignment form in Arabic", () => {
  it("says what is wrong in Arabic", async () => {
    const { school, sectionId } = await teacherClass();
    await school.client.core.setLanguage({ language: "ar" });
    onTestFinished(async () => {
      await school.client.core.setLanguage({ language: "en" });
    });
    await renderApp(`/classes/${sectionId}/assignments`, school);
    await click(await findButton("واجب جديد"));
    const title = await findField("العنوان");
    await findButton("إضافة معايير");
    await click(await findButton("حفظ الواجب"));
    await findText("املأ هذا الحقل.");
    await type(title, "ا".repeat(201));
    expect(described(title)).toBe("لا تستخدم أكثر من 200 حرف.");
    await type(await findField("الدرجات"), "0");
    await findText("أدخل عددًا أكبر من 0.");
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

describeServer("a class's people", () => {
  it("sorts by either name, filters by part of one, and sends custody to the office", async () => {
    await renderApp("/classes/section-57/people", "staff-islamic");
    await findText("15 students");
    const rows = () => [...document.querySelectorAll("tbody tr")];
    /** Top to bottom: 0 the family names, 1 the given names. */
    const column = (i: number) => rows().map((r) => r.children[i]?.textContent ?? "");
    const isSorted = (names: string[]) =>
      names.every((n, i) => i === 0 || names[i - 1]!.localeCompare(n) <= 0);
    // By family name first; a press on a heading sorts by it, and another turns it round.
    expect(column(0)[0]).toContain("Aziz");
    expect(column(0).at(-1)).toContain("Zaman");
    const givenName = await findButton("Given name");
    await click(givenName);
    expect(givenName.closest("th")?.getAttribute("aria-sort")).toBe("ascending");
    expect(isSorted(column(1))).toBe(true);
    await click(givenName);
    expect(column(1)[0]).toContain("Yusuf");

    // By part of a name, in any case; clearing it brings everyone back.
    const filter = await findField("Filter by name");
    await type(filter, "johns");
    await findText("1 of 15 students");
    // There is a court order on file. He sees only where to ask.
    expect(rows()).toHaveLength(1);
    expect(rows()[0]?.textContent).toContain("Safiya");
    expect(rows()[0]?.textContent).toContain("Custody: ask the office");
    expect(document.querySelector("main")?.textContent).not.toMatch(/court|pickup/i);
    await type(filter, "nobody");
    await findText("No students match that name.");
    await type(filter, "");
    await waitFor(() => rows().length === 15, "everyone");
  });
});
