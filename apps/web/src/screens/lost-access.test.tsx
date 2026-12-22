// @vitest-environment happy-dom-server
// Someone loses access while a page is open: what they may no longer see leaves the screen, and an
// outage never shows an old list as current (issue 732).
import { act } from "react";
import { expect, it } from "vitest";
import {
  buttons,
  choose,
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

const GRACE = "Grace Okafor";
/** Retries as slow as the app's, or slower: renderApp has none. */
const slowRetries = { queries: { retry: 3, retryDelay: 60_000 } };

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

describeServer("losing access while a page is open", () => {
  it("drops the cover list when its refresh is refused", async () => {
    const { school, takeBack } = await covered("Arabic 8");
    const { queryClient } = await renderApp("/cover", school);
    await click(await findButton(/^Take cover back: Grace Okafor, Arabic 8/));
    await findText("Take back cover for Arabic 8?");

    school.network.refuse = "core/covers";
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => !queryText("Arabic 8") && !queryText(GRACE), "the names to go");
    expect(buttons(/^Take cover back/)).toEqual([]);
    expect(queryText("No one is covering a class now")).toBe(false);
    school.network.refuse = undefined;
    await takeBack();
  });

  it("says the cover list couldn't load after a grant, never that no one covers", async () => {
    const school = fakeSchool(DEMO.office);
    await renderApp("/cover", school);
    await findText("No one is covering a class now");
    await choose("Class", "Chemistry, room Room 205");
    await choose("Substitute", GRACE);
    school.network.fail = "core/covers";
    await click(await findButton("Grant cover"));
    await findText(/^Done\. Grace Okafor can take Chemistry/);
    const retry = await findButton("Try again");
    expect(queryText("No one is covering a class now")).toBe(false);

    school.network.fail = undefined;
    await click(retry);
    await findButton(/^Take cover back: Grace Okafor, Chemistry/);
    for (const c of await school.client.core.covers())
      await school.client.core.takeCoverBack({ id: c.id });
  });

  it("closes the register after a refused save, even when the class can't be checked", async () => {
    const { school, section, takeBack } = await covered("English 8");
    school.viewAs("staff-homeroom-1");
    school.queue.setOwner("staff-homeroom-1");
    const { queryClient } = await renderApp(`/classes/${section.id}/attendance`, school);
    const save = await findButton(/^Save: /);
    school.viewAs(DEMO.office);
    await takeBack();
    school.viewAs("staff-homeroom-1");

    school.network.fail = "core/roster";
    // The app retries an outage for seconds. The register must not wait for that.
    queryClient.setDefaultOptions(slowRetries);
    await click(save);
    await findText(/^Attendance wasn't saved/);
    await waitFor(() => !buttons(/^Save: /).length, "the register to close");
    await findButton("Try again");
    expect(buttons("Absent")).toEqual([]);
  });
});
