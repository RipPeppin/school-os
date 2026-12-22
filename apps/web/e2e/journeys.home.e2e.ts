import { expect, type Locator, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// Teacher Home (issue 766). The server's clock starts at 10:00 on Wednesday, December 9, when Sara's
// Math 8 is on. No other journey takes Math 8's register or opens what this one opens.
test.describe.configure({ timeout: 120_000 });

const needs = (page: Page) => page.getByRole("region", { name: "Needs you" });
const countdown = (page: Page) => page.getByRole("region", { name: "Math 8" });

/** Shows the rows behind "Show all", if more wait than fit, until `row` is there. */
async function showAll(page: Page, row: Locator) {
  const more = needs(page).getByRole("button", { name: /^Show all/ });
  await expect(row.or(more).first()).toBeVisible();
  if (await more.isVisible()) await more.click();
}

test("a teacher takes attendance from Home and opens exactly what waits for them", async ({
  as,
}) => {
  const page = await as("staff-math");
  await open(page, "/");

  // The class that is on now, how long is left, and the clock can be put away for good.
  await expect(countdown(page).getByText("Now", { exact: true })).toBeVisible();
  await expect(countdown(page).getByText(/^\d+ minutes left$/)).toBeAttached();
  await countdown(page).getByRole("button", { name: "Hide clock" }).click();
  await open(page, "/");
  await expect(countdown(page).getByText(/minutes left/)).toHaveCount(0);
  await countdown(page).getByRole("button", { name: "Show clock" }).click();
  await expect(countdown(page).getByText(/minutes left/)).toBeAttached();

  // The page's one main button. Saved, it settles into a quiet line with "Change".
  await page.getByRole("link", { name: "Take attendance: Math 8" }).click();
  await page.getByRole("button", { name: "Save: everyone present" }).click();
  await expect(toast(page, "Attendance saved")).toBeVisible();
  await open(page, "/");
  await expect(countdown(page).getByText("Attendance taken")).toBeVisible();
  await expect(countdown(page).getByRole("link", { name: "Change: Math 8" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Take attendance: Math 8" })).toHaveCount(0);
  await expect(needs(page).getByRole("link", { name: /Math 8: attendance/ })).toHaveCount(0);
  // Earlier classes are still missing theirs, and each row opens that register.
  await needs(page)
    .getByRole("link", { name: /^Math 6: attendance not taken/ })
    .click();
  await expect(page).toHaveURL(/\/classes\/section-30\/attendance$/);

  // A family's row says who wrote, and opens that conversation.
  await open(page, "/");
  const family = needs(page)
    .getByRole("link", { name: / · Parent/ })
    .first();
  const words = (await family.locator("bdi").textContent()) ?? "";
  await family.click();
  await expect(page).toHaveURL(/\/inbox\?c=/);
  await expect(page.getByRole("article").getByText(words)).toBeVisible();

  // A Staff Hub mention opens that message.
  await open(page, "/");
  const mention = needs(page).getByRole("link", {
    name: /^Imran Siddiqui · Staff Hub.*does Wednesday the 16th work/,
  });
  await showAll(page, mention);
  await mention.click();
  await expect(page).toHaveURL(/\/staff-hub\?topic=demo-tests-six&message=/);
  await expect(
    page.getByRole("main").getByText("does Wednesday the 16th work for math?").first(),
  ).toBeVisible();

  // Grading is one line that opens the oldest work.
  await open(page, "/");
  const grading = needs(page).getByRole("link", {
    name: /pieces of work to grade.*Linear equations/,
  });
  await showAll(page, grading);
  await grading.click();
  await expect(page.getByRole("heading", { name: "Grade: Linear equations" })).toBeVisible();
});

test("on a phone the main button stays at the bottom of the screen", async ({ as }) => {
  const page = await as("staff-science", { phone: true });
  await open(page, "/");
  const button = page.getByRole("link", { name: /^Take attendance: / });
  await expect(button).toBeInViewport();
  await page.mouse.wheel(0, 4000);
  await expect(button).toBeInViewport();
  const box = await button.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(700 - 24);
});

test("an assistant without message access gets no family rows", async ({ as }) => {
  const page = await as("staff-assistant");
  await open(page, "/");
  await expect(page.getByRole("link", { name: /^Take attendance ?: Math 7$/ })).toBeVisible();
  await expect(needs(page)).toHaveCount(0);
  await expect(page.getByRole("link", { name: / · Parent/ })).toHaveCount(0);
  await expect(page.locator('main a[href^="/inbox"]')).toHaveCount(0);
});
