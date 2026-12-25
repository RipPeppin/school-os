// @vitest-environment happy-dom-server
import { PersonId } from "@school-os/contract";
import { expect, it } from "vitest";
import {
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findText,
  queryText,
  renderApp,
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
