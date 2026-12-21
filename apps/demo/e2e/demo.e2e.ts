// What a visitor to the public demo does, in each browser: change something as one role, see it as
// another, come back to it, and start over. Everything runs in the page, so nothing may leave it.
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { appIn, openDemo, outsideRequests } from "./open.ts";

const title = "Demo: slope practice";

/** Picks a role in the demo bar and waits for that person's home. */
async function viewAs(page: Page, role: string, givenName: string) {
  await page.getByRole("combobox", { name: "View as" }).click();
  await page.getByRole("option", { name: role }).click();
  await expect(appIn(page).getByRole("heading", { name: new RegExp(givenName) })).toBeVisible();
}

const todo = (page: Page) =>
  appIn(page).getByRole("region", { name: "To do" }).getByRole("link", { name: title });

test("a teacher's change reaches the student, survives a refresh, and goes with Start over", async ({
  page,
}) => {
  const outside = outsideRequests(page);
  await openDemo(page);
  const app = appIn(page);
  await expect(app.getByRole("heading", { name: "Good morning, Sara" })).toBeVisible();
  await expect(page.getByText("Wednesday, December 9 · Nothing is really sent")).toBeVisible();
  await expect(app.getByRole("button", { name: "Feedback" })).toHaveCount(0);

  await openDemo(page, "/classes");
  await app.getByRole("main").getByRole("link", { name: "Math 7" }).first().click();
  await app.getByRole("link", { name: "Assignments", exact: true }).click();
  await app.getByRole("button", { name: "New assignment" }).click();
  const form = app.getByRole("dialog", { name: "New assignment" });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Due").fill("2026-12-11T15:00");
  await form.getByRole("button", { name: "Save assignment" }).click();
  await expect(app.getByRole("main").getByRole("link", { name: title }).first()).toBeVisible();

  await viewAs(page, "Student", "Abdur-Rahman");
  await expect(todo(page)).toBeVisible();
  await todo(page).click();
  // The page's own address follows the app, so a refresh opens the same screen.
  await expect(page).toHaveURL(/\/work\//);

  // Long enough for the change to be saved (SAVE_AFTER_MS and the save itself).
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(app.getByRole("heading", { name: title })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("combobox", { name: "View as" })).toHaveText("Student");

  await page.getByRole("button", { name: "Start over" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start over" }).click();
  await expect(app.getByRole("heading", { name: "Good morning, Sara" })).toBeVisible({
    timeout: 45_000,
  });
  await viewAs(page, "Student", "Abdur-Rahman");
  await expect(app.getByRole("region", { name: "To do" })).toBeVisible();
  await expect(todo(page)).toHaveCount(0);
  expect(outside).toEqual([]);
});

test("a link opens the demo as its role, and the principal and parent have their own home", async ({
  page,
}) => {
  await openDemo(page, "/?as=guardian-demo-1");
  await expect(appIn(page).getByRole("heading", { name: /Nadia/ })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "View as" })).toHaveText("Parent");
  await viewAs(page, "Principal", "Khadija");
});

test("two tabs share one school, and the second carries on when the first closes", async ({
  page,
  context,
}) => {
  await openDemo(page, "/?as=staff-math");
  const second = await context.newPage();
  await openDemo(second, "/classes");
  await expect(appIn(second).getByRole("heading", { name: "Your classes" })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.close();
  await appIn(second).getByRole("main").getByRole("link", { name: "Math 7" }).first().click();
  await expect(appIn(second).getByRole("heading", { name: "Math 7" }).first()).toBeVisible({
    timeout: 45_000,
  });
});

test("Arabic says it is a draft, and the bar passes WCAG 2.2 AA in both languages", async ({
  page,
}) => {
  await openDemo(page);
  const bar = async () => {
    const { violations } = await new AxeBuilder({ page })
      .include("header")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  };
  await bar();
  await appIn(page)
    .getByRole("button", { name: /English/ })
    .click();
  await appIn(page).getByRole("menuitemradio", { name: "العربية" }).click();
  await expect(page.getByText("ترجمة أولية")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await bar();
});

test("an upload is refused with a reason", async ({ page }) => {
  await openDemo(page, "/?as=student-demo-7");
  // The app's own upload call, from inside its frame.
  const status = await page.evaluate(async () => {
    const inside = document.querySelector("iframe")?.contentWindow;
    return (await inside?.fetch("/files", { method: "POST", body: "x" }))?.status;
  });
  expect(status).toBe(403);
  await expect(page.getByRole("status")).toContainText("Uploads are off in the demo.");
});
