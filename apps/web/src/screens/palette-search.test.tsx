// @vitest-environment happy-dom-server
// Students and classes in the palette (issue 476): found on the server, gone once it closes.
import { act } from "react";
import { expect, it } from "vitest";
import {
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findText,
  renderApp,
  type,
  waitFor,
} from "../testing/app.tsx";

const field = () =>
  waitFor(
    () => document.querySelector<HTMLInputElement>("[role=dialog] [role=combobox]"),
    "the search field",
  );
const option = (text: string) =>
  waitFor(
    () =>
      [...document.querySelectorAll<HTMLElement>("[role=dialog] [role=option]")].find((o) =>
        o.textContent?.includes(text),
      ),
    text,
  );

describeServer("searching people and classes in the palette (issue 476)", () => {
  it("finds a parent's child, opens their home page, and keeps nothing once closed", async () => {
    const school = fakeSchool(DEMO.parent);
    const [child] = (await school.client.core.me({})).students;
    const name = `${child!.givenName} ${child!.familyName}`;
    const { router, queryClient } = await renderApp("/", school);
    const opener = await findButton(/Search or jump to/);
    await click(opener);
    await type(await field(), name);
    const found = await option(name);
    expect(found.closest("[role=group]")?.textContent).toContain("Students");

    await act(async () => found.click());
    await waitFor(
      () => router.state.location.searchStr === `?student=${child!.id}`,
      "the child's home page",
    );
    await waitFor(() => !document.querySelector("[role=dialog]"), "the palette to close");
    await waitFor(
      () =>
        queryClient
          .getQueryCache()
          .findAll({ queryKey: [["core", "find"]] })
          .every((q) => q.state.data === undefined),
      "no search results cached",
    );
    const stored = [localStorage, sessionStorage]
      .flatMap((store) => Object.keys(store).map((key) => store.getItem(key)))
      .join(" ");
    expect(stored).not.toContain(child!.givenName);

    // Opening it again starts empty.
    await click(opener);
    expect((await field()).value).toBe("");
  });

  it("finds a student for the office and opens their class's people", async () => {
    const { router } = await renderApp("/", DEMO.office);
    await click(await findButton(/Search or jump to/));
    await type(await field(), "Abdur-Rahman");
    const found = await option("Abdur-Rahman");
    expect(found.closest("[role=group]")?.textContent).toContain("Students");
    await click(found);
    await waitFor(
      () => /^\/classes\/[^/]+\/people$/.test(router.state.location.pathname),
      "their class's people",
    );
    await findText("Abdur-Rahman", document.querySelector("main")!);
  });

  it("finds a teacher's class by name and opens it", async () => {
    const { router } = await renderApp("/", DEMO.teacher);
    await click(await findButton(/Search or jump to/));
    await type(await field(), "Geometry");
    await act(async () => (await option("Geometry")).click());
    await waitFor(
      () => /^\/classes\/[^/]+$/.test(router.state.location.pathname),
      "the Geometry class",
    );
    expect(router.state.location.pathname).toMatch(/^\/classes\/section-\d+$/);
  });

  it("says the search failed, not that no one matched, when the server can't answer", async () => {
    const school = fakeSchool(DEMO.principal);
    school.network.refuse = "core/find";
    await renderApp("/", school);
    await click(await findButton(/Search or jump to/));
    await type(await field(), "Maryam");
    const failed = await findText("Couldn't search. Check your connection and try again.");
    expect(failed.textContent).not.toContain("No results");
  });

  it("clears a linked answer and stays put when permission is refused on open", async () => {
    const school = fakeSchool(DEMO.teacher);
    const { router, queryClient } = await renderApp("/", school);
    await click(await findButton(/Search or jump to/));
    await type(await field(), "Who teaches Math 8?");
    const result = await option("Sara Mansour");
    school.network.refuse = "core/answer";
    await click(result);
    await findText("Couldn't search. Check your connection and try again.");
    expect(document.querySelector("[role=dialog]")?.textContent).not.toContain("Sara Mansour");
    expect(router.state.location.pathname).toBe("/");
    await type(await field(), "Geometry");
    await option("Geometry");
    await waitFor(
      () =>
        queryClient
          .getQueryCache()
          .findAll({ queryKey: [["core", "answer"]] })
          .every((q) => q.state.data === undefined),
      "no earlier answer remains cached",
    );
  });
});
