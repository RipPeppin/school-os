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
  appIn(page).getByRole("region", { name: "Coming up" }).getByRole("link", { name: title });

test("a teacher's change reaches the student, survives a refresh, and goes with Start over", async ({
  page,
}) => {
  // It starts the demo several times, and a start can take 45 seconds on a CI runner; 60 seconds is too short.
  test.slow();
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

  await page.reload();
  await expect(app.getByRole("heading", { name: title })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("combobox", { name: "View as" })).toHaveText("Student");

  await page.getByRole("button", { name: "Start over" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start over" }).click();
  await expect(app.getByRole("heading", { name: "Good morning, Sara" })).toBeVisible({
    timeout: 45_000,
  });
  await viewAs(page, "Student", "Abdur-Rahman");
  await expect(app.getByRole("region", { name: "Coming up" })).toBeVisible();
  await expect(todo(page)).toHaveCount(0);
  expect(outside).toEqual([]);
});

test("large text leaves the app most of a small phone's screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openDemo(page);
  await page.addStyleTag({ content: "html { font-size: 200% }" });
  await expect(page.locator("html")).toHaveAttribute("data-large-text", "");
  await expect(page.getByText("Nothing is really sent")).toBeInViewport();
  await expect(page.getByRole("button", { name: "Start over" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("link", { name: "Talk to us" })).toBeInViewport({ ratio: 1 });
  await expect
    .poll(async () => (await page.locator("iframe").boundingBox())?.height)
    .toBeGreaterThan(420);
});

test("a link opens the demo as its role, and the principal and parent have their own home", async ({
  page,
}) => {
  await openDemo(page, "/?as=guardian-demo-1");
  await expect(appIn(page).getByRole("heading", { name: /Nadia/ })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "View as" })).toHaveText("Parent");
  await viewAs(page, "Principal", "Khadija");
});

test("a change the app shows is saved, even when the page is refreshed at once", async ({
  page,
}) => {
  await openDemo(page, "/classes?as=staff-math");
  const app = appIn(page);
  await app.getByRole("main").getByRole("link", { name: "Math 7" }).first().click();
  await app.getByRole("link", { name: "Assignments", exact: true }).click();
  await app.getByRole("button", { name: "New assignment" }).click();
  const form = app.getByRole("dialog", { name: "New assignment" });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Due").fill("2026-12-11T15:00");
  await form.getByRole("button", { name: "Save assignment" }).click();
  const saved = app.getByRole("main").getByRole("link", { name: title }).first();
  await saved.waitFor();
  await page.reload();
  await expect(saved).toBeVisible({ timeout: 45_000 });
});

test("a page the app reloads itself stays in the frame, and there is no sign-out", async ({
  page,
}) => {
  await openDemo(page, "/classes?as=staff-principal");
  await appIn(page)
    .locator("body")
    .evaluate(() => location.reload());
  await page.waitForTimeout(500);
  await expect(appIn(page).getByRole("main").getByRole("heading").first()).toBeVisible();
  await expect(appIn(page).getByRole("button", { name: "Start over" })).toHaveCount(0);
  const account = appIn(page).getByRole("button", { name: /Khadija/ });
  if (!(await account.isVisible()))
    await appIn(page).getByRole("button", { name: "Account and theme" }).click();
  await account.click();
  await expect(appIn(page).getByRole("menuitemradio").first()).toBeVisible();
  await expect(appIn(page).getByRole("menuitem", { name: "Sign out" })).toHaveCount(0);
});

test("Start over rescues a visitor whose saved school is broken", async ({ page }) => {
  await openDemo(page);
  // A page of the same site where the demo isn't running, so nothing saves over the broken one.
  await page.goto("/sw.js");
  await page.evaluate(async () => {
    const wait = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve) =>
        request.addEventListener("success", () => resolve(request.result)),
      );
    const db = await wait(indexedDB.open("school-os-demo"));
    const saved = db.transaction("saved", "readwrite").objectStore("saved");
    const school: unknown = await wait(saved.get("school"));
    await wait(saved.put({ ...Object(school), school: new ArrayBuffer(9) }, "school"));
    db.close();
  });
  // Not while it is loading: there is nothing to delete safely yet.
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.getByRole("button", { name: "Start over" })).toBeDisabled();
  await expect(page.getByRole("heading", { name: "The demo couldn't start" })).toBeVisible({
    timeout: 45_000,
  });
  await page.getByRole("button", { name: "Start over" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start over" }).click();
  await expect(appIn(page).getByRole("heading", { name: "Good morning, Sara" })).toBeVisible({
    timeout: 45_000,
  });
});

test("two tabs share one school, and the second carries on when the first closes", async ({
  page,
  context,
}) => {
  await openDemo(page, "/?as=staff-math");
  const second = await context.newPage();
  await openDemo(second, "/classes");
  await expect(appIn(second).getByRole("heading", { name: "Your classes" })).toBeVisible();
  // One signed-in person for both: picking another in one tab reopens the other as them.
  await viewAs(second, "Student", "Abdur-Rahman");
  await expect(appIn(page).getByRole("heading", { name: /Abdur-Rahman/ })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "View as" })).toHaveText("Student");
  await openDemo(second, "/classes?as=staff-math");
  await page.close();
  await appIn(second).getByRole("main").getByRole("link", { name: "Math 7" }).first().click();
  await expect(appIn(second).getByRole("heading", { name: "Math 7" }).first()).toBeVisible({
    timeout: 45_000,
  });
});

test("a saved lunch choice leaves the demo answering other screens", async ({ page }) => {
  await openDemo(page, "/lunch?as=staff-math");
  const app = appIn(page);
  // In-app navigation only: a reload would restart the demo's server and hide a stuck one.
  const open = async (name: string | RegExp) => {
    const link = app.getByRole("link", { name });
    // On a phone the places that don't fit on the bottom menu are behind More.
    if (!(await link.isVisible())) await app.getByRole("link", { name: "More" }).click();
    await link.click();
  };
  const meal = app.getByRole("main").getByRole("radio").first();
  await expect(meal).not.toBeChecked();
  await meal.click();
  // The choice is checked from what the server answers, so this means it was saved.
  await expect(meal).toBeChecked();
  await expect(meal).toBeEnabled();

  await open("Projects");
  await expect(app.getByRole("main").getByRole("listitem").first()).toBeVisible();
  await open(/^Staff Hub/);
  await expect(app.locator("[data-staff-hub]")).toBeVisible();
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

test("a webhook test is recorded as failed, because nothing leaves the demo", async ({ page }) => {
  const outside = outsideRequests(page);
  await openDemo(page, "/webhooks?as=staff-principal");
  const app = appIn(page);
  await app.getByLabel("Address (URL)").fill("https://example.com/hook");
  await app.getByRole("button", { name: "Add address" }).click();
  await app.getByRole("button", { name: "Send a test event" }).click();
  await expect(app.getByText(/^Test failed/)).toBeVisible();
  expect(outside).toEqual([]);
});

test("curriculum standards import from a file, and a link is refused, because nothing leaves the demo", async ({
  page,
}) => {
  const outside = outsideRequests(page);
  await openDemo(page, "/standards?as=staff-principal");
  const app = appIn(page);
  await app.getByRole("button", { name: "Import standards" }).click();
  await app.getByLabel("CASE link").fill("https://example.com/standards.json");
  await app.getByRole("button", { name: "Check this link" }).click();
  await expect(app.getByText("This can't be imported yet")).toBeVisible();
  await app.locator('input[type="file"]').setInputFiles({
    name: "Fiqh.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("id,code,text,subject,grade,parent_code\n,A,Text,Fiqh,5,\n"),
  });
  await app.getByRole("button", { name: "Check this file" }).click();
  await app.getByRole("button", { name: "Save", exact: true }).click();
  await expect(app.getByRole("article", { name: "Fiqh" })).toContainText("1 standard");
  expect(outside).toEqual([]);
});
