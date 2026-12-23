// @vitest-environment happy-dom-server
import { PersonId, SectionId, type AttendanceStatus } from "@school-os/contract";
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

describeServer("a register two people have open", () => {
  type Entries = { studentId: PersonId; status: AttendanceStatus }[];

  async function classRegister() {
    const school = fakeSchool(DEMO.teacher);
    school.queue.setOwner(DEMO.teacher);
    const { attendance, core } = school.client;
    const sectionId = (await core.sections({})).at(-1)!.id;
    return {
      school,
      path: `/classes/${sectionId}/attendance`,
      read: () => attendance.sectionToday({ sectionId }),
      take: (date: string, entries: Entries) => attendance.take({ sectionId, date, entries }),
    };
  }

  /** A group's register, as the teacher who runs it, or as the office when only a parent does (issue 815). */
  async function groupRegister(as: "runner" | "office") {
    const school = fakeSchool("staff-homeroom-4");
    const { attendance, core, groups } = school.client;
    const { person, students } = await core.me();
    const studentIds = students.slice(0, 3).map((s) => s.id);
    school.viewAs(DEMO.principal);
    await groups.allowAttendance({ allowed: true });
    const { id: groupId } = await groups.save({
      name: `Robotics ${as}`,
      kindId: (await groups.list()).kinds[0]!.id,
      ownerId: as === "runner" ? PersonId.parse(DEMO.teacher) : person.id,
      staffIds: [],
      studentIds,
      schedule: null,
    });
    await groups.setAttendance({ id: groupId, on: true });
    school.viewAs(as === "runner" ? DEMO.teacher : DEMO.office);
    return {
      school,
      path: `/groups/${groupId}/attendance`,
      read: () => attendance.groupToday({ groupId }),
      take: (date: string, entries: Entries) => attendance.takeGroup({ groupId, date, entries }),
    };
  }

  const nameOf = (e: { student: { givenName: string; familyName: string } }) =>
    `${e.student.givenName} ${e.student.familyName}`;

  /** The register once the server has this mark; an earlier test's "saved" message can still show. */
  async function savedOnce(
    read: Awaited<ReturnType<typeof classRegister>>["read"],
    studentId: PersonId,
    status: AttendanceStatus,
  ) {
    for (let tries = 0; tries < 100; tries++) {
      const register = await read();
      if (register.entries.find((e) => e.student.id === studentId)?.status === status)
        return register;
      await act(() => new Promise((done) => setTimeout(done, 20)));
    }
    throw new Error(`The ${status} mark was never saved.`);
  }

  it.each([
    ["a class", classRegister],
    ["a group, by who runs it", () => groupRegister("runner")],
    ["a group, by the office", () => groupRegister("office")],
  ])("saves only the marks changed here, in %s", async (_, open) => {
    const { school, path, read, take } = await open();
    const { date, entries } = await read();
    await take(
      date,
      entries.map((e) => ({ studentId: e.student.id, status: "present" })),
    );
    await renderApp(path, school);
    const [first, second] = [entries[0]!, entries[1]!];
    await findGroup(nameOf(second));
    // Someone else marks the first student absent; this screen still shows present.
    await take(date, [{ studentId: first.student.id, status: "absent" }]);
    await click(await findButton("Late", await findGroup(nameOf(second))));
    await click(await findButton("Save: 1 not present"));
    const saved = await savedOnce(read, second.student.id, "tardy");
    expect(saved.entries.find((e) => e.student.id === first.student.id)?.status).toBe("absent");
  });

  it("sends a save waiting offline, and then the one made after it", async () => {
    const { school, path, read } = await groupRegister("runner");
    school.queue.setOwner(DEMO.teacher);
    const { entries } = await read();
    const [first, second] = [entries[0]!, entries[1]!];
    await renderApp(path, school);
    await click(await findButton("Absent", await findGroup(nameOf(first))));
    school.network.offline = true;
    await click(await findButton("Save: 1 not present"));
    await waitFor(() => school.queue.pending().length === 1, "the first save to wait");
    await click(await findButton("Late", await findGroup(nameOf(second))));
    await click(await findButton("Save: 2 not present"));
    await waitFor(() => school.queue.pending().length === 2, "both saves to wait");
    school.network.offline = false;
    await act(() => school.queue.flush());
    const saved = await read();
    expect(saved.entries.map((e) => e.status)).toEqual(["absent", "tardy", "present"]);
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
