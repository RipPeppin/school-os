import { expect, test, type Locator, type Page } from "@playwright/test";
import { signIn } from "./sign-in.ts";

// Keyboard-only checks: every step here uses keys, never a click (docs/usability.md).

const teacher = "staff-math";

/** Opens `path` as `viewer` in English and waits for the page heading. */
async function open(page: Page, viewer: string, path = "/") {
  await signIn(page, viewer);
  await page.goto(path);
  await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();
}

/** Presses Tab until `target` has focus, as someone without a mouse would. */
async function tabTo(page: Page, target: Locator, max = 80) {
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${target.toString()}`);
}

const focused = (page: Page) => page.locator("*:focus");

test("skip link is the first Tab stop and moves focus to main", async ({ page }) => {
  await open(page, teacher);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("landmarks: one main, a navigation, one h1", async ({ page }) => {
  await open(page, teacher, "/classes");
  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(page.getByRole("navigation").first()).toBeAttached();
  await expect(page.locator("h1")).toHaveCount(1);
});

test("sidebar links work by keyboard", async ({ page }) => {
  await open(page, teacher);
  await tabTo(page, page.getByRole("link", { name: "Classes", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/classes$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("View as switcher works by keyboard, and Escape returns focus", async ({ page }) => {
  await open(page, teacher);
  const trigger = page.locator("[data-sidebar=footer] button[aria-haspopup]").first();
  await tabTo(page, trigger);
  const before = await trigger.textContent();

  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(trigger).toBeFocused();

  // Open again, move to someone else and pick them.
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press("ArrowDown");
    const item = focused(page);
    if (
      (await item.getAttribute("role")) === "menuitemradio" &&
      (await item.getAttribute("aria-checked")) === "false"
    )
      break;
  }
  await page.keyboard.press("Enter");
  await expect(trigger).not.toHaveText(before ?? "");
  // A radio menu stays open after a choice; Escape closes it.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
});

test("phone account sheet opens and closes by keyboard, focus returns", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await open(page, teacher);
  const button = page.getByRole("button", { name: "Account and theme" });
  await tabTo(page, button);
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("group", { name: "Colour theme" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(button).toBeFocused();
});

test("phone bottom menu goes to a place by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, teacher);
  const menu = page.getByRole("navigation", { name: "Menu" });
  await tabTo(page, menu.getByRole("link", { name: "Classes" }), 200);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Your classes" })).toBeVisible();
  await expect(menu.locator('[aria-current="page"]')).toHaveText("Classes");
  // Text at twice the size still fits the screen.
  await page.addStyleTag({ content: "html { font-size: 200% }" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

/** The gradebook of the teacher's first class. */
async function gradebook(page: Page) {
  await open(page, teacher, "/classes");
  const href = await page.locator('main a[href*="/classes/"]').first().getAttribute("href");
  await page.goto(`${href ?? "/classes"}/grades`);
  await expect(page.locator("[data-cell]").first()).toBeVisible();
}

test("gradebook dialog closes with Escape, focus returns to its button", async ({ page }) => {
  await gradebook(page);
  const button = page.getByRole("button", { name: "Grading rules" });
  await tabTo(page, button, 200);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Grading rules" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
});

test("gradebook: Enter saves a score and moves down the column", async ({ page }) => {
  await gradebook(page);
  const first = page.locator("[data-cell]").first();
  await first.focus();
  const cell = await first.getAttribute("data-cell");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("7");
  await page.keyboard.press("Enter");
  await expect(focused(page)).toHaveAttribute("data-cell", /.+/);
  await expect(focused(page)).not.toHaveAttribute("data-cell", cell ?? "");
  await expect(first).toHaveValue("7");
  await expect(first).toHaveAttribute("data-saving", "false");
});

test("fast grading: Ctrl+Enter saves and moves to the next student", async ({ page }) => {
  await open(page, teacher);
  await tabTo(page, page.getByRole("button", { name: /^Show all/ }), 200);
  await page.keyboard.press("Enter");
  await tabTo(page, page.getByRole("link", { name: /pieces of work to grade/ }), 200);
  await page.keyboard.press("Enter");

  const progress = page.getByText(/\d+ of \d+ graded/);
  await expect(progress).toBeVisible();
  const graded = Number(/(\d+) of/.exec((await progress.textContent()) ?? "")?.[1]);
  const score = page.getByRole("spinbutton", { name: "Score" });
  for (let i = 0; i < 2; i++) {
    // The score has focus on arrival, so a teacher types, presses Ctrl+Enter, and types again.
    await expect(score).toBeFocused();
    const student = await page.locator("main form h3").textContent();
    await page.keyboard.type(String(14 + i));
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(progress).toContainText(`${graded + i + 1} of 4 graded`);
    await expect(page.locator("main form h3")).not.toHaveText(student ?? "");
  }
});
