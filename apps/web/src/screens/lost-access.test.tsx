// @vitest-environment happy-dom-server
// Someone loses access while a page is open: what they may no longer see leaves the screen, and an
// outage never shows an old list as current (issue 732).
import { createApiUtils } from "@school-os/contract/react";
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

  it("keeps an open class, with text being written in it, through an outage", async () => {
    const school = fakeSchool(DEMO.teacher);
    const section = (await school.client.core.sections({})).find((s) => s.courseName === "Math 7")!;
    const { queryClient } = await renderApp(`/classes/${section.id}/attendance`, school);
    await findButton(/^Save: /);
    school.network.fail = "core/roster";
    await act(() => queryClient.invalidateQueries());
    expect(buttons(/^Save: /)).toHaveLength(1);
    expect(queryText("Try again")).toBe(false);
  });
});
