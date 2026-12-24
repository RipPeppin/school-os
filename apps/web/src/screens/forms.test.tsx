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

const describedFocus = () => {
  const at = document.activeElement;
  return at instanceof HTMLElement ? described(at) : "";
};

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

describeServer("a new discussion", () => {
  it("says what is wrong under each box and posts once", async () => {
    const school = fakeSchool(DEMO.teacher);
    const [section] = await school.client.core.sections({});
    const app = await renderApp(`/classes/${section!.id}/discussions`, school);
    await click(await findButton("New discussion"));
    const title = await findField("Title");
    const prompt = await waitFor(
      () => document.querySelector<HTMLElement>("[contenteditable=true]"),
      "the editor",
    );
    await submit(title);
    expect(described(title)).toBe("Give the discussion a title.");
    await findText("Write the prompt students will answer.");
    expect(described(prompt)).toBe("Write the prompt students will answer.");
    expect(document.activeElement).toBe(title);

    await type(title, "Shapes at home");
    await submit(title);
    await waitFor(() => document.activeElement === prompt, "focus on the prompt");

    // The category list is slow: Post waits for it, so a press can't be refused for a category
    // that then fills itself in and leaves no word why.
    let answer = () => {};
    school.network.heldOnly = "assignments/list";
    school.network.held = new Promise((resolve) => (answer = resolve));
    await click(
      await waitFor(
        () =>
          [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith("Graded")),
        "Graded",
      ),
    );
    const post = await findButton("Post discussion");
    expect(post.hasAttribute("disabled")).toBe(true);
    school.network.held = undefined;
    await act(async () => answer());
    await waitFor(() => !post.hasAttribute("disabled"), "the categories");
    const points = await findField("Points");
    await type(points, "10001");
    expect(described(points)).toBe("Enter 10000 or less.");
    expect(described(await findField("Due"))).toBe("Fill this in.");
    await act(async () => {
      prompt.focus();
      // The editor listens to its own document, not to the DOM's input events.
      prompt.textContent = "Which shapes can you see at home?";
      await new Promise((r) => setTimeout(r, 50));
    });
    await type(points, "5");
    await type(await findField("Due"), "2026-12-18T15:00");
    await submit(title, 2);
    await waitFor(() => !document.body.contains(title), "the form to close");
    expect(saves(app)).toBe(1);
  });
});

describeServer("the role editor", () => {
  it("says what is wrong with the name and saves once", async () => {
    const app = await renderApp("/permissions", fakeSchool(DEMO.principal));
    await click(await findButton("New role"));
    const name = await findField("Role name");
    await submit(name);
    expect(described(name)).toBe("Give the role a name.");
    expect(document.activeElement).toBe(name);

    await type(name, "a".repeat(61));
    expect(described(name)).toBe("Use no more than 60 characters.");
    await type(name, "Forms test role");
    await submit(name, 2);
    await findText("Saved Forms test role.");
    expect(saves(app)).toBe(1);
  });
});

const option = (text: string) =>
  waitFor(
    () => [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith(text)),
    text,
  );

const clickFocused = () => {
  const at = document.activeElement;
  if (!(at instanceof HTMLElement)) throw new Error("Nothing has the focus.");
  return click(at);
};

describeServer("a staff group", () => {
  it("goes to each missing pick in turn and saves once", async () => {
    const app = await renderApp("/permissions", fakeSchool(DEMO.principal));
    await click(await findButton("New group"));
    const name = await findField("Group name");
    await submit(name);
    expect(described(name)).toBe("Give the group a name.");
    expect(document.activeElement).toBe(name);

    await type(name, "Forms test group");
    await click(await option("Teachers of some grades"));
    await submit(name);
    await findText("Choose at least one grade.");
    const focusedList = () =>
      document.activeElement?.closest("fieldset")?.querySelector("legend")?.textContent;
    await waitFor(() => focusedList() === "Grades", "focus on a grade");
    expect(describedFocus()).toBe("Choose at least one grade.");
    await clickFocused();

    const roles = [...document.querySelectorAll("fieldset")].at(-1)!;
    await click(roles.querySelector<HTMLInputElement>("input[type=checkbox]")!);
    await click(await option("Some classes"));
    await submit(name);
    await findText("Choose at least one class.");
    await waitFor(() => focusedList() === "Classes", "focus on a class");
    await clickFocused();
    await submit(name, 2);
    await findText("Saved Forms test group.");
    expect(saves(app)).toBe(1);
  });

  it("leaves a dialog opened since alone when a slow save lands", async () => {
    const school = fakeSchool(DEMO.principal);
    const app = await renderApp("/permissions", school);
    await click(await findButton("New group"));
    await type(await findField("Group name"), "Slow group");
    let answer = () => {};
    school.network.heldOnly = "core/saveGroup";
    school.network.held = new Promise((resolve) => (answer = resolve));
    await submit(await findField("Group name"));
    await click(await findButton("Cancel"));
    await click(await findButton("New group"));
    await type(await findField("Group name"), "Typed since");
    school.network.held = undefined;
    await act(async () => answer());
    await waitFor(
      () => app.queryClient.getMutationCache().getAll()[0]?.state.status === "success",
      "the first save",
    );
    expect((await findField("Group name")).value).toBe("Typed since");
  });
});

/** Holds one procedure's answer back until `land` is called. */
function holding(school: ReturnType<typeof fakeSchool>, procedure: string) {
  let answer = () => {};
  school.network.heldOnly = procedure;
  school.network.held = new Promise((resolve) => (answer = resolve));
  return () => {
    school.network.held = undefined;
    return act(async () => answer());
  };
}
const settled = ({ queryClient }: App) =>
  waitFor(
    () => queryClient.getMutationCache().getAll()[0]?.state.status !== "pending",
    "the save to answer",
  );
const dialogGone = () =>
  waitFor(() => !document.querySelector("[role=dialog]"), "the dialog to close");

// These dialogs stay mounted when closed, so a save that lands late still finds them.
describeServer.each([
  {
    what: "an announcement",
    procedure: "announcements/create",
    opener: "New announcement",
    second: "Message",
    typed: "School ends at noon.",
    prepare: () => choose("Send to", "Whole school"),
  },
  {
    what: "a staff link",
    procedure: "links/create",
    opener: "Add link",
    second: "Address",
    typed: "https://forms.example/late",
    prepare: async () => {},
  },
])("$what saved slowly", ({ what, procedure, opener, second, typed, prepare }) => {
  const send = async (refuse?: boolean) => {
    const school = fakeSchool(DEMO.principal);
    const app = await renderApp("/", school);
    await click(await findButton(opener));
    await prepare();
    await type(await findField("Title"), `Late ${what}`);
    await type(await findField(second), typed);
    if (refuse) school.network.refuse = procedure;
    const land = holding(school, procedure);
    await submit(await findField("Title"));
    await click(await findButton("Cancel"));
    await click(await findButton(opener));
    return { app, land };
  };

  it("leaves what was typed since", async () => {
    const { app, land } = await send();
    await type(await findField("Title"), "Typed since");
    await land();
    await settled(app);
    expect((await findField("Title")).value).toBe("Typed since");
    expect((await findField(second)).value).toBe(typed);
  });

  it("saves once, then clears what nobody touched", async () => {
    const { app, land } = await send();
    await submit(await findField("Title"));
    await land();
    await dialogGone();
    expect(saves(app)).toBe(1);
    await click(await findButton(opener));
    expect((await findField("Title")).value).toBe("");
  });

  it("keeps the text of a save that failed", async () => {
    const { app, land } = await send(true);
    await land();
    await settled(app);
    expect((await findField("Title")).value).toBe(`Late ${what}`);
  });
});

describeServer("an assignment with too many attachments", () => {
  it("says so with the link box", async () => {
    const school = fakeSchool(DEMO.teacher);
    const [section] = await school.client.core.sections({});
    await renderApp(`/classes/${section!.id}/assignments`, school);
    await click(await findButton("New assignment"));
    const link = await findField("Link");
    for (let i = 0; i < 11; i++) {
      await type(link, `https://forms.example/${i}`);
      await click(await findButton("Add link"));
    }
    await submit(await findField("Title"));
    expect(described(link)).toBe("Add no more than 10 items.");
  });
});
