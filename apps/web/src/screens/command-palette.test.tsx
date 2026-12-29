// @vitest-environment happy-dom-server
import { CalendarIcon } from "lucide-react";
import { mayInClass, navFor } from "@school-os/contract";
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
const options = (group = "") =>
  [...document.querySelectorAll(`[role=dialog] ${group} [role=option]`)]
    // Commands the search filtered out stay in the page, hidden.
    .filter((o) => !o.closest("[hidden]"))
    .map(spoken);
// The group whose heading is `name`, as an attribute selector for `options`.
const group = (name: string) => {
  const heading = [...document.querySelectorAll("[role=dialog] [role=group] > *")].find(
    (el) => el.textContent === name,
  );
  const id = heading?.closest("[role=group]")?.getAttribute("aria-labelledby");
  return id ? `[aria-labelledby="${id}"]` : "[data-no-such-group]";
};
const searchField = () =>
  waitFor(
    () => document.querySelector<HTMLInputElement>("[role=dialog] [role=combobox]"),
    "the search field",
  );

describeServer("the command palette (issue 473)", () => {
  it("discovers a new module's screen, command and record heading without a palette edit", async () => {
    manifests.push({
      id: "test-module",
      name: "Test",
      roles: ["teacher"],
      pages: [],
      permissions: [],
      events: { sends: [], receives: [] },
      nav: [
        {
          to: "/test",
          icon: CalendarIcon,
          labelKey: "nav.schoolSettings",
          hintKey: "navHint.schoolSettings",
          helpSlug: "test",
        },
      ],
      commands: [
        {
          kind: "navigate",
          to: "/test/add",
          labelKey: "palette.command.giveRole",
          keywordsKey: "palette.command.giveRoleKeywords",
          icon: CalendarIcon,
        },
      ],
      records: { class: "nav.calendar" },
    });
    try {
      await renderApp("/", DEMO.teacher);
      await findButton(/Search or jump to/);
      await press(ctrlK);
      await palette();
      expect(options(group("Go to"))).toContain(i18n.t("nav.schoolSettings"));
      expect(options(group("Actions"))).toContain(i18n.t("palette.command.giveRole"));
      await type(await searchField(), "Geometry");
      await waitFor(
        () => options(group(i18n.t("nav.calendar"))).includes("Geometry"),
        "a registered record",
      );
    } finally {
      manifests.pop();
    }
  });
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
    expect(options(group("Go to"))).toEqual(
      navFor(manifests, person).map((i) => i18n.t(i.labelKey)),
    );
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

  it("asks which class for Take attendance, and lists only the teacher's own (issue 474)", async () => {
    const school = fakeSchool(DEMO.teacher);
    const { person } = await school.client.core.me({});
    const own = (await school.client.core.sections({})).filter((s) =>
      mayInClass(person, s, "takeAttendance"),
    );
    const { router } = await renderApp("/", school);
    await findButton(/Search or jump to/);
    await press(ctrlK);
    await palette();
    await type(await searchField(), "attendance");
    await waitFor(() => options().length === 1, "one match");
    expect(options()).toEqual(["Take attendance"]);
    await press({ key: "Enter", code: "Enter" }, await searchField());
    await waitFor(() => options().length === own.length, "the teacher's classes");
    expect(own.length).toBeGreaterThan(0);
    const first = [...own].sort((a, b) => a.startsAt - b.startsAt)[0];
    expect(options()[0]?.startsWith(first?.courseName ?? "?")).toBe(true);
    await press({ key: "Enter", code: "Enter" }, await searchField());
    await waitFor(
      () => router.state.location.pathname === `/classes/${first?.id}/attendance`,
      "the class's attendance",
    );
  });

  it("offers a screen's commands only while it is open (issue 474)", async () => {
    const { router } = await renderApp("/calendar", DEMO.teacher);
    await findText("Calendar");
    await press(ctrlK);
    await palette();
    await waitFor(() => options(group("On this screen")).includes("Add event"), "Add event");
    // On this screen comes first.
    expect(options()[0]).toBe("Add event");
    await click(await findButton(/^Add event/, await palette()));
    await waitFor(() => document.querySelector("[role=dialog] form"), "the event's form");
    expect((await palette()).textContent).toContain("Add event");
    await press({ key: "Escape", code: "Escape" });
    await waitFor(() => !document.querySelector("[role=dialog]"), "the form to close");
    await act(() => router.navigate({ to: "/" }));
    await press(ctrlK);
    await palette();
    await findText("Go to");
    expect(options()).not.toContain("Add event");
  });

  it.each([
    [DEMO.principal, "Give someone a role", "/permissions", "Staff permissions"],
    [DEMO.office, "Arrange cover", "/cover", "Cover"],
    [DEMO.parent, "New message", "/inbox?compose=true", "New message"],
    ["staff-assistant", "Take attendance", "/classes/section-36/attendance", "Today's attendance"],
    [DEMO.teacher, "Open a gradebook", "/classes/section-36/grades", "Gradebook"],
  ])("takes %s who chooses %s to %s", async (id, action, path, heading) => {
    const { router } = await renderApp("/", id);
    await click(await findButton(/Search or jump to/));
    const choose = async (name: string) =>
      click(
        await waitFor(
          () =>
            [...document.querySelectorAll<HTMLElement>("[role=dialog] [role=option]")].find((o) =>
              spoken(o).startsWith(name),
            ),
          name,
        ),
      );
    await waitFor(() => options().includes(action), action);
    // An assistant takes attendance in their one class and sees no grades.
    expect(options().includes("Open a gradebook")).toBe(
      !["staff-assistant", DEMO.parent].includes(id),
    );
    await choose(action);
    if (path.startsWith("/classes/")) {
      if (id === "staff-assistant") await waitFor(() => options().length === 1, "their one class");
      await choose("Math 7");
    }
    await waitFor(
      () =>
        [...document.querySelectorAll("main :is(h1, h2)")].some((h) => h.textContent === heading),
      heading,
    );
    expect(router.state.location.href).toBe(path);
  });

  it("finds a command by its Arabic keywords (issue 474)", async () => {
    localStorage.setItem("language", "ar");
    await renderApp("/", DEMO.teacher);
    await findButton(/ابحث أو انتقل إلى/);
    await press(ctrlK);
    await palette();
    await type(await searchField(), "غياب");
    // The label doesn't hold the word, so only the Arabic keywords can match it.
    await waitFor(() => options().length === 1, "one match");
    expect(options()).toEqual(["تسجيل الحضور"]);
  });
});
