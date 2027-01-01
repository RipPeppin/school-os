import { expect, type Page } from "@playwright/test";
import {
  choose,
  CLASS_LIST,
  csv,
  family,
  finished,
  importAll,
  importClassWithTeacher,
  STUDENTS,
} from "./import-files.ts";
import { holdSave } from "./hold-save.ts";
import { open, test } from "./people.ts";

// "Stop messages" for one parent and one child (issue 789), as the office, the teacher and both parents.
test.describe.configure({ timeout: 240_000 });

test("the office closes one parent's conversations about one child, and opens them again @staffing", async ({
  as,
}) => {
  const f = family();
  // Two people change it at once at the end: a conflict is met on purpose.
  const office = await as("staff-office", { refused: 409 });
  const art = await importClassWithTeacher(office, await as("staff-principal"));
  const child = (n: number, name: string, parent: string) =>
    `${f.id(n)},${name},${f.name},5,${parent},${f.name},${f.email(parent.toLowerCase())},`;
  const children = [
    [1, "Sami"],
    [2, "Lina"],
  ] as const;
  await open(office, "/import");
  await importAll(
    office,
    "Students and families",
    csv(STUDENTS, ...children.map(([n, name]) => child(n, name, "Mona"))),
    2,
  );
  await importAll(
    office,
    "Class lists",
    csv(CLASS_LIST, ...children.map(([n]) => `${art.fileId},${f.id(n)}`)),
  );
  // Again, by student ID, with a second parent.
  await office
    .getByRole("group", { name: "What to import" })
    .getByRole("button", { name: "Students and families" })
    .click();
  await choose(
    office,
    "journey.csv",
    csv(STUDENTS, ...children.map(([n, name]) => child(n, name, "Omar"))),
  );
  await office.getByRole("button", { name: "Check what will happen" }).click();
  await office.getByRole("button", { name: /^Import \d+ changes?$/ }).click();
  await finished(office);

  const teacher = await as(art.teacherId);
  // View as lists only the seeded people, so the test asks the server for the parents' IDs.
  const classes: {
    students: {
      student: { id: string; givenName: string };
      guardians: { id: string; givenName: string }[];
    }[];
  }[] = await (await teacher.request.get("/api/me/recipients")).json();
  const rows = classes.flatMap((c) => c.students);
  const parentId = (name: string) =>
    rows.flatMap((r) => r.guardians).find((p) => p.givenName === name)?.id ?? `no ${name}`;
  const samiId = rows.find((r) => r.student.givenName === "Sami")?.student.id ?? "no Sami";
  const [mother, father] = [
    await as(parentId("Mona")),
    await as(parentId("Omar"), { refused: 404 }),
  ];
  const omar = `Omar ${f.name}`;

  const compose = async (page: Page) => {
    await open(page, "/inbox?compose=true");
    const form = page.getByRole("form", { name: "New message" });
    await form.getByRole("combobox", { name: "Class" }).click();
    await page.getByRole("option", { name: art.course }).click();
    return form;
  };
  const write = async (name: string) => {
    const form = await compose(teacher);
    await form.getByRole("checkbox", { name: new RegExp(`^${name}`) }).check();
    await form.getByLabel("Subject").fill(`${name} ${f.name}`);
    await form.getByRole("textbox", { name: "Message" }).fill(`About ${name}`);
    await form.getByRole("button", { name: "Send", exact: true }).click();
    await expect(teacher.getByRole("article").getByText(`About ${name}`)).toBeVisible();
    return new URL(teacher.url()).pathname + new URL(teacher.url()).search;
  };
  const aboutSami = await write("Sami");
  await write("Lina");
  const link = (page: Page, name: string) =>
    page.getByRole("link", { name: new RegExp(`${name} ${f.name}`) });
  await open(father, "/inbox");
  await link(father, "Sami").click();
  await father.getByRole("textbox", { name: "Reply" }).fill("Thank you from Omar");
  await father.getByRole("button", { name: "Send", exact: true }).click();
  await expect(father.getByRole("article").getByText("Thank you from Omar")).toBeVisible();

  // The office reads what stops and what stays, gives a reason, and turns it on.
  await open(office, `/students/${samiId}`);
  await office.getByRole("button", { name: `Stop messages about Sami: ${omar}` }).click();
  const dialog = office.getByRole("dialog", { name: `Stop messages with ${omar} about Sami` });
  await expect(dialog.getByRole("heading", { name: "What stops" })).toBeVisible();
  await expect(dialog).toContainText("old ones too");
  await expect(dialog).toContainText("Some older messages about a brother or sister");
  await expect(dialog).toContainText("emergency alerts still reach Omar");
  await expect(dialog).toContainText("Nothing is deleted");
  const save = dialog.getByRole("button", { name: "Stop messages about Sami" });
  await save.click();
  const why = dialog.getByRole("textbox", { name: /^Reason/ });
  await expect(why).toBeFocused();
  await expect(dialog.getByText("Write a reason of at least 3 characters.")).toBeVisible();
  await why.fill("Court order on file");
  await save.click();
  await expect(dialog).toBeHidden();
  const allow = office.getByRole("button", { name: `Allow messages about Sami again: ${omar}` });
  await expect(allow).toBeFocused();
  await expect(office.getByText("Reason: Court order on file")).toBeVisible();

  // Omar: as if there were no conversation about Sami. Lina's stays.
  await open(father, "/inbox");
  await expect(link(father, "Lina")).toBeVisible();
  await expect(link(father, "Sami")).toHaveCount(0);
  await open(father, aboutSami);
  await expect(father.getByText(/^This conversation doesn't exist/)).toBeVisible();
  await expect(father.getByRole("main")).not.toContainText("contact");

  // The teacher sees only that Omar can't be written to, in the conversation and in a new message.
  const cant = `You can't write to ${omar}.`;
  await open(teacher, aboutSami);
  await expect(teacher.getByText(cant)).toBeVisible();
  await expect(teacher.getByRole("article").getByText("Thank you from Omar")).toBeVisible();
  await teacher.getByRole("textbox", { name: "Reply" }).fill("Only for Mona");
  await teacher.getByRole("button", { name: "Send", exact: true }).click();
  await expect(teacher.getByRole("article").getByText("Only for Mona")).toBeVisible();
  const form = await compose(teacher);
  await expect(form.getByRole("checkbox", { name: /^Sami/ })).toHaveAccessibleName(
    new RegExp(`Parents: Mona ${f.name}\\s*${cant}$`),
  );
  await expect(form.getByRole("checkbox", { name: /^Lina/ })).not.toHaveAccessibleName(/can't/);
  await expect(teacher.getByRole("main")).not.toContainText(/messages stopped|Court order/i);

  // Mona keeps everything.
  await open(mother, "/inbox");
  await link(mother, "Sami").click();
  await expect(mother.getByRole("article").getByText("Only for Mona")).toBeVisible();

  // Turned off, with a reason: it all comes back.
  await allow.click();
  const again = office.getByRole("dialog", {
    name: `Allow messages with ${omar} about Sami again`,
  });
  await again.getByRole("textbox", { name: /^Reason/ }).fill("The order ended");
  await again.getByRole("button", { name: "Allow messages about Sami again" }).click();
  await expect(again).toBeHidden();
  await expect(office.getByText("Reason: Court order on file")).toHaveCount(0);
  await open(father, "/inbox");
  await link(father, "Sami").click();
  await expect(father.getByRole("article").getByText("Thank you from Omar")).toBeVisible();
  await expect(father.getByRole("article").getByText("Only for Mona")).toBeVisible();

  // The principal turns it on while the office has the same pop-up open: it keeps its meaning, so
  // pressing Save there can't turn it off.
  const turnOn = async (page: Page, reason: string) => {
    await page.getByRole("button", { name: `Stop messages about Sami: ${omar}` }).click();
    const popUp = page.getByRole("dialog", { name: `Stop messages with ${omar} about Sami` });
    await popUp.getByRole("textbox", { name: /^Reason/ }).fill(reason);
    return popUp;
  };
  const late = await turnOn(office, "From the office");
  const principal = await as("staff-principal");
  await open(principal, `/students/${samiId}`);
  const first = await turnOn(principal, "From the principal");
  await first.getByRole("button", { name: "Stop messages about Sami" }).click();
  await expect(first).toBeHidden();
  const saveLate = late.getByRole("button", { name: "Stop messages about Sami" });
  // On a small phone with large text the error is below the fold, unless focus goes to it.
  await office.setViewportSize({ width: 360, height: 640 });
  await office.addStyleTag({ content: "html { font-size: 200% }" });
  for (const _ of ["once", "again"]) {
    await saveLate.focus();
    await office.keyboard.press("Enter");
    const problem = late.getByRole("alert").filter({ hasText: "Someone else changed this" });
    await expect(problem).toBeFocused();
    await expect(problem).toBeInViewport({ ratio: 1 });
    // The page behind has loaded what is set now.
    await expect(office.getByText("Reason: From the principal")).toBeAttached();
  }
  // The browser can focus the new alert without scrolling the dialog (issue 998).
  // Hold the real conflict response so we can test that behavior with the alert below the fold.
  const held = await holdSave(office, "students/setNoContact");
  await saveLate.focus();
  await office.keyboard.press("Enter");
  try {
    expect(await held.saved).toBe(409);
    await late.evaluate((popup) => {
      popup.scrollTop = 0;
      const focus = Object.getOwnPropertyDescriptors(HTMLElement.prototype).focus.value;
      if (!focus) throw new Error("Expected the native focus method.");
      HTMLElement.prototype.focus = function (this: HTMLElement, options) {
        if (this.matches('[role="alert"][tabindex="-1"]')) {
          HTMLElement.prototype.focus = focus;
          focus.call(this, { ...options, preventScroll: true });
        } else {
          focus.call(this, options);
        }
      };
    });
  } finally {
    held.release();
  }
  const conflict = late.getByRole("alert").filter({ hasText: "Someone else changed this" });
  await expect(conflict).toBeFocused();
  await expect(conflict).toBeInViewport({ ratio: 1 });
  await office.keyboard.press("Escape");
  await expect(late).toBeHidden();
  // The reason was for turning it on, so it isn't offered for allowing it again.
  await allow.click();
  await expect(again.getByRole("textbox", { name: /^Reason/ })).toHaveValue("");
});
