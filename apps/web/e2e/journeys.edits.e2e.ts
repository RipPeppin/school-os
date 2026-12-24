import { expect, type Locator, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// Two people change one thing at once (issue 983): the later save is told, and its writer chooses
// whose version stays.
test.describe.configure({ timeout: 120_000 });

const CHANGED = /This changed after you opened it/;

/** Loading theirs takes away the button that was pressed: the next Tab must still start the form. */
async function expectFocusHeld(dialog: Locator) {
  await expect(dialog.locator(":focus")).toHaveCount(1);
  await dialog.page().keyboard.press("Tab");
  await expect(dialog.getByRole("textbox").first()).toBeFocused();
}
const THEIRS = "Drop mine and load the other version";
const MINE = "Save mine in place of the other version";

test("two staff edit one announcement: the draft outlives the dialog and the teacher chooses", async ({
  as,
}) => {
  const title = `Journey: two editors ${crypto.randomUUID().slice(0, 8)}`;
  const teacher = await as("staff-math", { refused: 400 });
  const principal = await as("staff-principal");
  const path = "/classes/section-49/announcements";
  const notice = (page: Page) => page.getByRole("button", { name: new RegExp(title) });
  const edit = async (page: Page) => {
    await open(page, path);
    await notice(page).click();
    await page.getByRole("button", { name: "Edit announcement" }).click();
    return page.getByRole("dialog", { name: "Edit announcement" });
  };

  await open(teacher, path);
  await teacher.getByRole("button", { name: "New announcement" }).click();
  const post = teacher.getByRole("dialog", { name: "New announcement" });
  await post.getByLabel("Title").fill(title);
  await post.getByLabel("Message").fill("Bring a calculator.");
  await post.getByRole("button", { name: "Post", exact: true }).click();
  await expect(notice(teacher)).toBeVisible();

  const mine = await edit(teacher);
  await mine.getByLabel("Message").fill("The teacher's words");
  const theirs = await edit(principal);
  await theirs.getByLabel("Title").fill(`${title} moved`);
  await theirs.getByLabel("Message").fill("The principal's words");
  await theirs.getByRole("button", { name: "Save", exact: true }).click();
  await expect(toast(principal, "Saved")).toBeVisible();

  // Closed and reloaded, the draft is still over what it was typed on.
  const again = await edit(teacher);
  await expect(again.getByLabel("Message")).toHaveValue("The teacher's words");
  await again.getByRole("button", { name: "Save", exact: true }).press("Enter");
  const told = again.getByRole("group", { name: CHANGED });
  await expect(told).toBeFocused();
  await told.getByRole("button", { name: THEIRS }).click();
  await expect(again.getByLabel("Message")).toHaveValue("The principal's words");
  await expectFocusHeld(again);
  // Typed on theirs, closed and reopened: every box is from the version it saves over.
  await again.getByLabel("Message").fill("Fixed by the teacher");
  await again.getByRole("button", { name: "Cancel" }).click();
  const reopened = await edit(teacher);
  await expect(reopened.getByLabel("Title")).toHaveValue(`${title} moved`);
  await expect(reopened.getByLabel("Message")).toHaveValue("Fixed by the teacher");
  await reopened.getByRole("button", { name: "Save", exact: true }).click();
  await expect(reopened).toHaveCount(0);

  await open(principal, path);
  await notice(principal).click();
  await expect(principal.getByRole("dialog")).toContainText("Fixed by the teacher");
  await principal.getByRole("button", { name: "Delete" }).click();
  await principal.getByRole("button", { name: "Delete for everyone" }).click();
  await expect(notice(principal)).toHaveCount(0);
});

test("two people edit one staff group: the older editor saves its own over the newer", async ({
  as,
}) => {
  const name = `Journey duty ${crypto.randomUUID().slice(0, 8)}`;
  const first = await as("staff-principal", { refused: 400 });
  const second = await as("staff-principal");
  const dialog = (page: Page) => page.getByRole("dialog");
  const edit = async (page: Page, of: string) => {
    await open(page, "/permissions");
    await page.getByRole("button", { name: `Edit ${of}` }).click();
  };
  const rename = async (page: Page, to: string) => {
    await dialog(page).getByLabel("Group name").fill(to);
    await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  };

  await open(first, "/permissions");
  await first.getByRole("button", { name: "New group" }).click();
  await rename(first, name);
  await expect(dialog(first)).toHaveCount(0);

  await edit(first, name);
  await edit(second, name);
  await rename(second, `${name} B`);
  await expect(dialog(second)).toHaveCount(0);
  await rename(first, `${name} A`);
  const told = dialog(first).getByRole("group", { name: CHANGED });
  await expect(told).toBeFocused();
  await told.getByRole("button", { name: THEIRS }).click();
  await expect(dialog(first).getByLabel("Group name")).toHaveValue(`${name} B`);
  await expectFocusHeld(dialog(first));
  await edit(second, `${name} B`);
  await rename(second, `${name} C`);
  await expect(dialog(second)).toHaveCount(0);
  await rename(first, `${name} A`);
  await told.getByRole("button", { name: MINE }).click();
  await expect(dialog(first)).toHaveCount(0);

  await edit(second, `${name} A`);
  await dialog(second).getByRole("button", { name: "Delete group" }).click();
  await expect(dialog(second)).toHaveCount(0);
});
