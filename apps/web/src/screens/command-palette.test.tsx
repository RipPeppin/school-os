// @vitest-environment happy-dom-server
import { navFor } from "@school-os/contract";
import { act } from "react";
import { expect, it } from "vitest";
import i18n from "../lib/i18n.ts";
import { manifests } from "../menu.ts";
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

const press = (
  init: KeyboardEventInit,
  target: Element = document.activeElement ?? document.body,
) =>
  act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
    );
  });

// Ctrl+K on an Arabic layout types "ن", so the palette must match the physical key.
const ctrlK = { key: "ن", code: "KeyK", ctrlKey: true };

const palette = () =>
  waitFor(() => document.querySelector<HTMLElement>("[role=dialog]"), "the palette");
// What a screen reader reads: the `g` sequence hints are hidden from it.
const spoken = (el: Element | null) =>
  [...(el?.childNodes ?? [])]
    .filter((n) => !(n instanceof Element && n.hasAttribute("aria-hidden")))
    .map((n) => n.textContent)
    .join("")
    .trim();
const options = () => [...document.querySelectorAll("[role=dialog] [role=option]")].map(spoken);

describeServer("the command palette (issue 473)", () => {
  it.each([
    ["teacher", DEMO.teacher],
    ["parent", DEMO.parent],
    ["principal", DEMO.principal],
  ])("lists exactly the %s's menu, and opens with Ctrl+K on an Arabic layout", async (_, id) => {
    const school = fakeSchool(id);
    const { person } = await school.client.core.me({});
    await renderApp("/", school);
    await findButton(/Search or jump to/);

    await press(ctrlK);
    const dialog = await palette();
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    expect(options()).toEqual(navFor(manifests, person).map((i) => i18n.t(i.labelKey)));
  });

  it("is a combobox over a listbox; typing narrows it and Enter goes there", async () => {
    const { router } = await renderApp("/", DEMO.teacher);
    await click(await findButton(/Search or jump to/));
    await palette();
    const input = await waitFor(
      () => document.querySelector<HTMLInputElement>("[role=dialog] [role=combobox]"),
      "the search field",
    );
    const listbox = document.getElementById(input.getAttribute("aria-controls") ?? "");
    expect(listbox?.getAttribute("role")).toBe("listbox");
    expect(document.activeElement).toBe(input);

    await type(input, "calend");
    // The best match is highlighted, and the count is announced.
    await waitFor(
      () =>
        spoken(document.getElementById(input.getAttribute("aria-activedescendant") ?? "")) ===
        "Calendar",
      "Calendar highlighted",
    );
    await findText("1 result");
    await press({ key: "Enter", code: "Enter" }, input);
    await waitFor(() => router.state.location.pathname === "/calendar", "the calendar");
    await waitFor(() => !document.querySelector("[role=dialog]"), "the palette to close");
  });

  it("closes with Escape and puts focus back on the button that opened it", async () => {
    await renderApp("/", DEMO.teacher);
    const opener = await findButton(/Search or jump to/);
    opener.focus();
    await click(opener);
    const dialog = await palette();
    await press({ key: "Escape", code: "Escape" });
    await waitFor(() => !dialog.isConnected || dialog.hidden, "the palette to close");
    await waitFor(() => document.activeElement === opener, "focus back on the opener");
    expect(document.activeElement).toBe(opener);
  });
});
