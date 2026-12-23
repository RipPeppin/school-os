// @vitest-environment happy-dom-server
import { SectionId } from "@school-os/contract";
import { act } from "react";
import { expect, it } from "vitest";
import {
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findField,
  findGroup,
  findText,
  queryText,
  renderApp,
  type,
  waitFor,
} from "../testing/app.tsx";

describeServer("taking attendance", () => {
  it("marks absent, late and excused, counts them on the save button, and saves", async () => {
    const school = fakeSchool(DEMO.teacher);
    // The fake school has taken the first classes' registers already; the last one waits.
    const section = (await school.client.core.sections({})).at(-1);
    const register = await school.client.attendance.sectionToday({ sectionId: section!.id });
    const [a, b, c] = register.entries.map((e) => `${e.student.givenName} ${e.student.familyName}`);
    await renderApp(`/classes/${section!.id}/attendance`, school);

    await findButton("Save: everyone present");
    for (const [name, mark] of [
      [a!, "Absent"],
      [b!, "Late"],
      [c!, "Excused"],
    ] as const)
      await click(await findButton(mark, await findGroup(name)));
    expect((await findButton("Absent", await findGroup(a!))).getAttribute("aria-pressed")).toBe(
      "true",
    );
    // A second tap on the same student replaces the mark rather than adding one.
    await click(await findButton("Present", await findGroup(c!)));
    await click(await findButton("Save: 2 not present"));

    await findText("Attendance saved");
    const saved = await school.client.attendance.sectionToday({ sectionId: section!.id });
    expect(saved.taken).toBe(true);
    expect(saved.entries.slice(0, 3).map((e) => e.status)).toEqual(["absent", "tardy", "present"]);
    await findText("Already taken today");
  });

  it("says a child left out by their own parent isn't marked yet", async () => {
    const school = fakeSchool("staff-homeroom-4");
    const sectionId = SectionId.parse("section-21");
    const { date, entries } = await school.client.attendance.sectionToday({ sectionId });
    const child = entries.find((e) => e.ownChild)!.student;
    await school.client.attendance.take({
      sectionId,
      date,
      entries: entries
        .filter((e) => !e.ownChild)
        .map((e) => ({ studentId: e.student.id, status: "present" })),
    });
    school.viewAs(DEMO.office);
    await renderApp(`/classes/${sectionId}/attendance`, school);
    const row = (await findGroup(`${child.givenName} ${child.familyName}`)).closest("li")!;
    expect(row.textContent).toContain("Not marked yet");
    // It stays until the mark is saved, also after tapping one mark and back (issue 815).
    await click(await findButton("Absent", row));
    await click(await findButton("Present", row));
    expect(row.textContent).toContain("Not marked yet");
    await click(await findButton("Save: everyone present"));
    await waitFor(() => !queryText("Not marked yet"), "the child to be marked");
  });
});

describeServer("absences the office and parents see", () => {
  async function unexplainedAbsence() {
    const school = fakeSchool(DEMO.office);
    const { absences } = await school.client.attendance.absencesToday({});
    const absence = absences.find((a) => !a.record.reason && a.record.status === "absent");
    if (!absence) throw new Error("The fake school has no unexplained absence today.");
    return { school, ...absence };
  }

  it("shows a parent today's unexplained absence first", async () => {
    const { school, student, guardians } = await unexplainedAbsence();
    school.viewAs(guardians[0]!.id);
    await renderApp(`/?student=${student.id}`, school);
    const alert = await findText(`${student.givenName} was marked absent today`);
    expect(alert.closest("section")?.textContent).toContain("Needs your attention");
    expect(alert.closest("li")?.textContent).toContain("Tell the office why");
  });

  it("lets the office record a reason, trimmed, and shows the absence as explained", async () => {
    const { school, student, record } = await unexplainedAbsence();
    await renderApp("/", school);
    const reason = await findField(`Reason ${student.givenName} ${student.familyName} is away`);
    const form = reason.closest("form")!;
    // Spaces alone are no reason, so nothing is sent.
    await type(reason, "   ");
    await act(async () => form.requestSubmit());
    // The reason may be saved as the day's record rather than the class's, so look by student.
    const reasonOf = async () =>
      (await school.client.attendance.absencesToday({})).absences
        .filter((a) => a.student.id === student.id && a.record.date === record.date)
        .map((a) => a.record.reason)
        .find(Boolean);
    expect(await reasonOf()).toBeFalsy();
    await type(reason, "  Dentist  ");
    await act(async () => form.requestSubmit());
    await findText("Reason saved");
    await waitFor(() => queryText("Reason given"), "the absence to show as explained");
    expect(await reasonOf()).toBe("Dentist");
  });
});
