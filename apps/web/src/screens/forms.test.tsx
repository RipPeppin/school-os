// @vitest-environment happy-dom-server
// The forms on the shared form module (issue 982): each says what is wrong, goes to the first
// mistake and saves once.
import { expect, it } from "vitest";
import { act } from "react";
import {
  choose,
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findField,
  findText,
  renderApp,
  type,
  waitFor,
} from "../testing/app.tsx";

const described = (field: HTMLElement) =>
  (field.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");

type App = Awaited<ReturnType<typeof renderApp>>;
const saves = ({ queryClient }: App) => queryClient.getMutationCache().getAll().length;
const submit = (box: HTMLElement, times = 1) =>
  act(async () => {
    for (let i = 0; i < times; i++) box.closest("form")?.requestSubmit();
  });

describeServer("a staff link", () => {
  it("says what is wrong, saves once and opens empty again", async () => {
    const app = await renderApp("/", fakeSchool(DEMO.principal));
    await click(await findButton("Add link"));
    const title = await findField("Title");
    const address = await findField("Address");
    await click(
      await waitFor(() => title.form?.querySelector<HTMLElement>("[type=submit]"), "Add"),
    );
    expect(described(title)).toBe("Give the link a title.");
    expect(described(address)).toBe("Enter a web address that starts with https://");
    expect(document.activeElement).toBe(title);

    await type(title, "a".repeat(121));
    expect(described(title)).toBe("Use no more than 120 characters.");
    await type(title, "Field trip form");
    await type(address, "https://forms.example/trip");
    await submit(title, 2);
    await findText("Link added");
    expect(saves(app)).toBe(1);

    await click(await findButton("Add link"));
    expect((await findField("Title")).value).toBe("");
    expect(described(await findField("Title"))).toBe("");
  });
});

describeServer("an announcement", () => {
  it("says what is wrong, keeps the draft and posts once", async () => {
    const app = await renderApp("/", fakeSchool(DEMO.principal));
    await click(await findButton("New announcement"));
    const title = await findField("Title");
    const message = await findField("Message");
    await submit(title);
    expect(described(title)).toBe("Write a title.");
    expect(described(message)).toBe("Write a message.");
    expect(document.activeElement).toBe(title);

    await type(title, "a".repeat(121));
    expect(described(title)).toBe("Use no more than 120 characters.");
    await type(title, "Early pickup");
    await type(message, "School ends at noon on Friday.");
    await click(await findButton("Cancel"));
    await click(await findButton("New announcement"));
    expect((await findField("Title")).value).toBe("Early pickup");
    expect((await findField("Message")).value).toBe("School ends at noon on Friday.");

    await choose("Send to", "Whole school");
    await submit(await findField("Title"), 2);
    await waitFor(() => !document.querySelector("[role=dialog]"), "the dialog to close");
    expect(saves(app)).toBe(1);

    await click(await findButton("New announcement"));
    expect((await findField("Title")).value).toBe("");
  });
});
