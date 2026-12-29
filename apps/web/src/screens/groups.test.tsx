// @vitest-environment happy-dom-server
import { PersonId } from "@school-os/contract";
import { expect, it } from "vitest";
import {
  buttons,
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findText,
  queryText,
  renderApp,
  waitFor,
} from "../testing/app.tsx";

describeServer("group pages", () => {
  it("says there is no family to write to, not why, once all contact is stopped", async () => {
    const school = fakeSchool(DEMO.principal);
    const classes = await school.client.messaging.recipients();
    const one = classes.flatMap((c) => c.students).find((s) => s.guardians.length > 0)!;
    const studentId = PersonId.parse(one.student.id);
    const group = await school.client.groups.save({
      name: "Quiet club",
      kindId: "activity",
      ownerId: PersonId.parse(DEMO.principal),
      staffIds: [],
      studentIds: [studentId],
      schedule: null,
    });
    school.viewAs(DEMO.office);
    for (const { id } of one.guardians)
      await school.client.students.setNoContact({
        studentId,
        guardianId: PersonId.parse(id),
        on: true,
        reason: "Order on file",
        was: null,
      });
    school.viewAs(DEMO.principal);
    await renderApp(`/groups/${group.id}`, school);
    await findText("There is no family to write to here.");
    expect(queryText("Message the families")).toBe(false);
    expect(queryText("Order on file")).toBe(false);
  });

  it.each([
    ["attendance/groupToday", /^(Take|Change) attendance: Soccer team$/],
    ["messaging/groupRecipients", "Message the families"],
  ])("says so when %s fails, keeps the rest of the page and tries again", async (call, button) => {
    await fakeSchool(DEMO.principal).client.groups.allowAttendance({ allowed: true });
    const school = fakeSchool(DEMO.teacher);
    await school.client.groups.setAttendance({ id: "group-soccer", on: true });
    school.network.broken = call;
    await renderApp("/groups/group-soccer", school);
    const again = await findButton("Try again");
    await findText("Next meeting");
    expect(buttons(button)).toHaveLength(0);
    school.network.broken = undefined;
    await click(again);
    await findButton(button);
    expect(buttons("Try again")).toHaveLength(0);
  });

  /** A group that meets all Wednesday, so it is the meeting on now, with Maryam in it. */
  const earlyBirds = (name: string) =>
    fakeSchool(DEMO.principal).client.groups.save({
      name,
      kindId: "activity",
      ownerId: PersonId.parse(DEMO.teacher),
      staffIds: [],
      studentIds: [PersonId.parse("student-demo-k5")],
      schedule: { days: [3], startsAt: 0, endsAt: 1439 },
    });

  it("opens from the teacher's countdown", async () => {
    const { id } = await earlyBirds("Early birds");
    const { router } = await renderApp("/", DEMO.teacher);
    await click(await findButton("Early birds"));
    await waitFor(() => document.querySelector("h1")?.textContent === "Early birds", "its page");
    expect(router.state.location.pathname).toBe(`/groups/${id}`);
  });

  it("opens from its announcement", async () => {
    const { id } = await earlyBirds("Early swimmers");
    await fakeSchool(DEMO.principal).client.announcements.create({
      title: "Bring water",
      body: "It will be warm.",
      audience: { scope: "group", groupId: id, to: "families" },
    });
    const { router } = await renderApp("/", DEMO.parent);
    await click(await findButton(/Bring water/));
    await click(await findButton("Open group: Early swimmers"));
    await waitFor(() => document.querySelector("h1")?.textContent === "Early swimmers", "its page");
    expect(router.state.location.pathname).toBe(`/groups/${id}`);
  });

  // Last: the language picked here is saved on the principal's account.
  it("doesn't call the kinds unsaved after only the language changed", async () => {
    const { router } = await renderApp("/groups/settings", DEMO.principal);
    await findButton("Save kinds");
    await click(await findButton("Language: English"));
    await click(await findButton("العربية"));
    await click(await findButton("المجموعات", document.querySelector("main")!));
    await findButton("مجموعة جديدة");
    expect(router.state.location.pathname).toBe("/groups");
  });
});
