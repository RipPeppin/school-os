// @vitest-environment happy-dom-server
// What the memo page says about an item whose week passed without it going out (issue 858).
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
  waitFor,
} from "../testing/app.tsx";

describeServer("an old memo item", () => {
  it("shows one true state, names its week, and says when approving doesn't send it", async () => {
    const clock = await import("../../../server/src/clock.ts");
    const school = fakeSchool(DEMO.principal);
    const add = (heading: string, day?: string) =>
      school.client.memo.add({
        weekOf: "2026-11-30",
        heading,
        body: "Text.",
        audience: { scope: "school", to: "both" },
        ...(day && { when: { kind: "day", day } }),
      });
    await school.client.memo.setSettings({ check: false });
    const role = await school.client.core.saveRole({
      name: "Memo writer",
      abilities: ["contributeToMemo"],
      confirmed: true,
    });
    await school.client.core.giveRole({
      roleId: role.id,
      personId: DEMO.teacher,
      scope: { kind: "school" },
    });
    clock.setNow("2026-12-02T15:00:00Z");
    school.viewAs(DEMO.teacher);
    await add("Old bake sale");
    await add("Thursday forms", "2026-12-10");
    school.viewAs(DEMO.principal);
    clock.setNow("2026-12-09T15:00:00Z");

    await renderApp("/memo", school);
    const passed = "The week of Monday, November 30 has passed and this didn’t go out.";
    await findText(passed);
    const old = [...document.querySelectorAll("li")].find((li) =>
      li.textContent?.includes("Old bake sale"),
    );
    expect(old?.textContent).not.toContain("Goes in the memo");
  });

  // Approving puts it in this week's memo, which its date keeps it out of.
  it("says an approved item that is held won't be sent", async () => {
    const school = fakeSchool(DEMO.principal);
    await school.client.memo.setSettings({ check: true });
    await renderApp("/memo", school);
    const card = await waitFor(
      () =>
        [...document.querySelectorAll("li")].find((li) =>
          li.textContent?.includes("Thursday forms"),
        ),
      "the card",
    );
    await click(await findButton("Put it in", card));
    await findText(
      "It’s in the memo for the week of Monday, December 7, but won’t be sent until its date or event changes.",
    );
    expect(queryText("Added to the memo")).toBe(false);
  });
});
