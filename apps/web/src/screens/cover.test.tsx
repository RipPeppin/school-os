// @vitest-environment happy-dom-server
// The Cover page when its list is refused or can't be refreshed: nothing old stays or reads as current
// (issue 732).
import { createApiUtils } from "@school-os/contract/react";
import { act } from "react";
import { expect, it } from "vitest";
import {
  choose,
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findText,
  queryText,
  renderApp,
} from "../testing/app.tsx";

const GRACE = "Grace Okafor";
const TODAYS = /^Take cover back: .*, on Wed, Dec 9$/;
/** A class covered today by Grace (staff-homeroom-1), and the way to take the cover back. */
async function covered(courseName: string) {
  const school = fakeSchool(DEMO.office);
  const { today } = await school.client.core.me();
  const section = (await school.client.core.sections({})).find((s) => s.courseName === courseName)!;
  const teacher = (await school.client.core.teachers()).find((p) => p.id === "staff-homeroom-1")!;
  const { id } = await school.client.core.grantCover({
    sectionId: section.id,
    teacherId: teacher.id,
    startsOn: today,
    endsOn: today,
  });
  return { school, section, takeBack: () => school.client.core.takeCoverBack({ id }) };
}

describeServer("the Cover page's list", () => {
  it("closes the Cover page when the person may no longer arrange cover, and opens it afresh", async () => {
    const { school, takeBack } = await covered("Arabic 8");
    school.viewAs(DEMO.principal);
    const role = await school.client.core.saveRole({
      name: "Cover helpers",
      abilities: ["viewStudents", "grantCover"],
    });
    const helper = (await school.client.core.teachers()).find((p) => p.id === DEMO.teacher)!;
    const as = async (id: string, change: () => Promise<unknown>) => {
      school.viewAs(id);
      await change();
      school.viewAs(helper.id);
    };
    const give = () =>
      as(DEMO.principal, () =>
        school.client.core.giveRole({
          roleId: role.id,
          personId: helper.id,
          scope: { kind: "school" },
        }),
      );
    await give();
    const { queryClient } = await renderApp("/cover", school);
    await choose("Class", "Chemistry, room Room 205");
    await choose("Substitute", GRACE);
    await click(await findButton("Grant cover"));
    await findText(/^Done\. Grace Okafor can take Chemistry/);
    await click(await findButton(/^Take cover back: Grace Okafor, Arabic 8/));
    await findText("Take back cover for Arabic 8?");

    await as(DEMO.principal, () =>
      school.client.core.takeRole({ roleId: role.id, personId: helper.id }),
    );
    // Only the list is asked again, as when its 30 seconds are over.
    await act(() =>
      queryClient.invalidateQueries({ queryKey: createApiUtils(school.client).core.covers.key() }),
    );
    await findText("Only the principal and office staff can arrange cover.");
    for (const gone of [GRACE, "Chemistry", "Arabic 8"]) expect(queryText(gone)).toBe(false);

    // Access returns: nothing chosen, said or asked before comes back.
    await give();
    await act(() => queryClient.invalidateQueries());
    await findButton(/^Take cover back: Grace Okafor, Arabic 8/);
    expect(queryText("Done.")).toBe(false);
    expect(queryText("Take back cover for")).toBe(false);
    expect((await findButton("Grant cover")).hasAttribute("disabled")).toBe(true);

    school.viewAs(DEMO.office);
    for (const c of await school.client.core.covers())
      await school.client.core.takeCoverBack({ id: c.id });
    await takeBack();
  });

  it("says the cover list couldn't load after a grant, never that no one covers", async () => {
    const school = fakeSchool(DEMO.office);
    await renderApp("/cover", school);
    await findText("No one is covering a class now");
    await choose("Class", "Chemistry, room Room 205");
    await choose("Substitute", GRACE);
    school.network.lost = "core/covers";
    await click(await findButton("Grant cover"));
    await findText(/^Done\. Grace Okafor can take Chemistry/);
    const retry = await findButton("Try again");
    expect(queryText("No one is covering a class now")).toBe(false);

    school.network.lost = undefined;
    await click(retry);
    await findButton(/^Take cover back: Grace Okafor, Chemistry/);
    for (const c of await school.client.core.covers())
      await school.client.core.takeCoverBack({ id: c.id });
  });

  /** Office's Cover page with two covers for Grace in one class: today's, and one for `days`. */
  async function twoCovers(
    courseName: string,
    days = { startsOn: "2027-01-11", endsOn: "2027-01-11" },
  ) {
    const { school, section, takeBack } = await covered(courseName);
    const [grant] = await school.client.core.covers();
    const other = await school.client.core.grantCover({
      sectionId: section.id,
      teacherId: grant!.teacher.id,
      ...days,
    });
    await renderApp("/cover", school);
    await findButton(TODAYS);
    const takeOtherBack = () => school.client.core.takeCoverBack({ id: other.id });
    return { school, takeBack, takeOtherBack };
  }

  it("never says in the dialog which other cover stays, as the list may be old", async () => {
    const { takeBack } = await twoCovers("Arabic 7", {
      startsOn: "2026-12-08",
      endsOn: "2026-12-10",
    });
    // The principal takes today's back elsewhere; this page still lists it.
    await takeBack();
    await click(await findButton(/^Take cover back: .*, from Tue, Dec 8 to Thu, Dec 10$/));
    const body = await findText(/^This cover ends at once\. Any other cover for this class stays/);
    const dialog = body.closest("[role=dialog]")!;
    expect(dialog.textContent).toContain("from Tue, Dec 8 to Thu, Dec 10");
    expect(dialog.textContent).not.toMatch(/Dec 9|has other cover/);
    await click(await findButton("Take cover back"));
    await findText(/^Done\. .* is taken back\.$/);
    await findText("No one is covering a class now");
  });

  it("says which other cover stays from the list as it is after taking one back", async () => {
    const { takeOtherBack } = await twoCovers("Arabic 6");
    await click(await findButton(TODAYS));
    // Someone else takes the later cover back while the question is open.
    await takeOtherBack();
    await click(await findButton("Take cover back"));
    await findText(/^Done\. .* is taken back\.$/);
    expect(queryText("has other cover")).toBe(false);
    await findText("No one is covering a class now");
  });

  it("doesn't say what other cover stays when the list can't be refreshed", async () => {
    const { school, takeOtherBack } = await twoCovers("Arabic 5");
    await click(await findButton(TODAYS));
    school.network.lost = "core/covers";
    await click(await findButton("Take cover back"));
    await findText(/^Done\. .* is taken back\.$/);
    await findButton("Try again");
    expect(queryText("has other cover")).toBe(false);

    // Once the list is back, so is the sentence.
    school.network.lost = undefined;
    await click(await findButton("Try again"));
    await findText(/^Done\. .* is taken back\. Grace Okafor has other cover/);
    await takeOtherBack();
  });
});
