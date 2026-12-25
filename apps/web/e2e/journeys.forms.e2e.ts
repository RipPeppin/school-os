import { expect, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// The shared form module (issue 982) through the assignment form.
test.describe.configure({ timeout: 120_000 });

async function holdSave(page: Page, procedure: string) {
  let release = () => {};
  let reportSaved = (_status: number) => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const saved = new Promise<number>((resolve) => {
    reportSaved = resolve;
  });
  await page.route(
    `**/rpc/${procedure}`,
    async (route) => {
      const response = await route.fetch();
      reportSaved(response.status());
      await gate;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  return { saved, release };
}

const storedDraft = (page: Page, key: string) =>
  page.evaluate((name) => localStorage.getItem(`school-os:draft:staff-math:${name}`), key);

test("a saved assignment draft clears after closing the form during the save", async ({ as }) => {
  const teacher = await as("staff-math");
  await open(teacher, "/classes/section-49/assignments");
  const add = teacher.getByRole("button", { name: "New assignment" });
  await add.click();
  const form = teacher.getByRole("dialog", { name: "New assignment" });
  const title = `Journey: held assignment ${crypto.randomUUID()}`;
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Due").fill("2026-12-11T15:00");
  const save = await holdSave(teacher, "assignments/save");
  try {
    await form.getByRole("button", { name: "Save assignment" }).click();
    expect(await save.saved).toBe(200);
    await teacher.keyboard.press("Escape");
    await expect(form).toBeHidden();
    expect(await storedDraft(teacher, "assignment:new:section-49:title")).toBe(title);
    await add.click();
    await expect(form.getByLabel("Title")).toHaveValue(title);
  } finally {
    save.release();
  }
  await expect.poll(() => storedDraft(teacher, "assignment:new:section-49:title")).toBeNull();
  await expect(form.getByLabel("Title")).toHaveValue("");

  await teacher.keyboard.press("Escape");
  await teacher.getByRole("link", { name: title, exact: true }).click();
  const edit = teacher.getByRole("button", { name: "Edit", exact: true });
  const editor = teacher.getByRole("dialog", { name: "Edit assignment" });
  await edit.click();
  const updated = `${title} revised`;
  await editor.getByLabel("Title").fill(updated);
  const update = await holdSave(teacher, "assignments/save");
  try {
    await editor.getByRole("button", { name: "Save assignment" }).click();
    expect(await update.saved).toBe(200);
    await teacher.keyboard.press("Escape");
    await expect(editor).toBeHidden();
    await edit.click();
    await expect(editor.getByLabel("Title")).toHaveValue(updated);
  } finally {
    update.release();
  }
  await expect(editor).toBeHidden();
  await edit.click();
  await expect(editor.getByLabel("Title")).toHaveValue(updated);
});

test("a field changed while an assignment saves adds no second copy and no false warning", async ({
  as,
}) => {
  const teacher = await as("staff-math");
  await open(teacher, "/classes/section-49/assignments");
  await teacher.getByRole("button", { name: "New assignment" }).click();
  const form = teacher.getByRole("dialog", { name: "New assignment" });
  const title = `Journey: changed while saving ${crypto.randomUUID()}`;
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Due").fill("2026-12-11T15:00");
  const save = await holdSave(teacher, "assignments/save");
  try {
    await form.getByRole("button", { name: "Save assignment" }).click();
    expect(await save.saved).toBe(200);
    await form.getByLabel("Due").fill("2026-12-12T15:00");
  } finally {
    save.release();
  }
  await expect(form).toBeHidden();
  const link = teacher.getByRole("link", { name: title, exact: true });
  await expect(link).toHaveCount(1);

  await link.click();
  await teacher.getByRole("button", { name: "Edit", exact: true }).click();
  const editor = teacher.getByRole("dialog", { name: "Edit assignment" });
  await editor.getByLabel("Title").fill(`${title} A`);
  const update = await holdSave(teacher, "assignments/save");
  try {
    await editor.getByRole("button", { name: "Save assignment" }).click();
    expect(await update.saved).toBe(200);
    await editor.getByLabel("Title").fill(`${title} AB`);
  } finally {
    update.release();
  }
  await expect(toast(teacher, "Assignment saved").first()).toBeVisible();
  await expect(editor.getByLabel("Title")).toHaveValue(`${title} AB`);
  await editor.getByRole("button", { name: "Save assignment" }).click();
  await expect(editor).toBeHidden();
  await expect(teacher.getByRole("heading", { name: `${title} AB` })).toBeVisible();
});

test("a posted announcement draft clears after leaving the page during the save", async ({
  as,
}) => {
  const teacher = await as("staff-math");
  await open(teacher, "/classes/section-49/announcements");
  const add = teacher.getByRole("button", { name: "New announcement" });
  await add.click();
  const form = teacher.getByRole("dialog", { name: "New announcement" });
  const title = `Journey: held notice ${crypto.randomUUID()}`;
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Message").fill("The next class starts in the library.");
  const save = await holdSave(teacher, "announcements/create");
  try {
    await form.getByRole("button", { name: "Post" }).click();
    expect(await save.saved).toBe(200);
    await teacher.keyboard.press("Escape");
    await teacher.getByRole("link", { name: "Assignments", exact: true }).click();
    await expect(teacher).toHaveURL(/\/assignments$/);
    expect(await storedDraft(teacher, "announcement:section-49:title")).toBe(title);
    await teacher.getByRole("link", { name: "Announcements", exact: true }).click();
    await add.click();
    await expect(form.getByLabel("Title")).toHaveValue(title);
  } finally {
    save.release();
  }
  await expect.poll(() => storedDraft(teacher, "announcement:section-49:title")).toBeNull();
  await expect(form.getByLabel("Title")).toHaveValue("");
  await expect(form.getByLabel("Message")).toHaveValue("");
});

test("a teacher saves an assignment with mistakes, reads what is wrong, fixes it and saves", async ({
  as,
}) => {
  const title = `Journey: forms ${crypto.randomUUID().slice(0, 8)}`;
  const teacher = await as("staff-math", { phone: true });
  await open(teacher, "/classes/section-49/assignments");
  await teacher.getByRole("button", { name: "New assignment" }).click();
  const form = teacher.getByRole("dialog", { name: "New assignment" });
  // Nobody but the class's staff sees it, so it needs no cleaning up.
  await form.getByLabel("Show to students on").fill("2027-05-01");
  await form.getByLabel("Points").fill("0");
  const save = form.getByRole("button", { name: "Save assignment" });
  await save.click();

  const name = form.getByLabel("Title");
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription("Fill this in.");
  await expect(form.getByLabel("Due")).toHaveAccessibleDescription("Fill this in.");
  await expect(form.getByLabel("Points")).toHaveAccessibleDescription(
    "Enter a number more than 0.",
  );

  await name.fill("a".repeat(201));
  await expect(name).toHaveAccessibleDescription("Use no more than 200 characters.");
  await name.fill(title);
  await form.getByLabel("Due").fill("2026-12-11T15:00");
  await form.getByLabel("Points").fill("12");
  await expect(form.locator("[aria-invalid=true]")).toHaveCount(0);
  await save.click();
  await expect(toast(teacher, "Assignment saved")).toBeVisible();
  await expect(form).toBeHidden();
  await expect(teacher.getByRole("link", { name: title })).toBeVisible();
});
