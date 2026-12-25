import { expect, test } from "@playwright/test";

test("browse a day, filter the timeline and jump back to an earlier week", async ({ page }) => {
  await page.goto("/changes/");
  const chart = page.getByRole("group", { name: "App changes by day" });
  await expect(chart.getByRole("button")).toHaveCount(7);
  const bar = chart.getByRole("button").last();
  await expect(bar).toHaveAccessibleName(/\d+ app changes? on .+, \d+ highlights?$/);
  await bar.press("Enter");
  await expect(bar).toHaveAttribute("aria-pressed", "true");
  const selected = page.locator("[data-row]:visible");
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute("data-row", (await bar.getAttribute("data-day")) ?? "");
  if (await bar.and(chart.getByRole("button", { name: /, 0 highlights$/ })).count()) {
    await expect(selected.getByText("No highlights for this day.")).toBeVisible();
  } else {
    await expect(selected.locator("article:visible")).toHaveCount(1);
  }
  await page.getByRole("button", { name: "Show all dates" }).click();
  await expect(bar).toBeFocused();

  const day = page
    .locator("[data-row]")
    .filter({ hasText: /Show \d+ more/ })
    .first();
  await expect(day.locator("article:visible")).toHaveCount(1);
  await day
    .locator("summary")
    .filter({ hasText: /Show \d+ more/ })
    .press("Space");
  await expect(day.locator("article:visible").nth(1)).toBeVisible();
  await day.getByText("Behind the change").first().click();
  await expect(day.getByRole("link", { name: /Pull request #/ }).first()).toBeVisible();

  const filters = page.getByRole("group", { name: "Filter timeline" });
  for (const label of ["New", "Improved", "Faster", "Fixed"]) {
    await filters.getByRole("button", { name: label, exact: true }).click();
    await expect(page.locator("article:visible").first()).toBeVisible();
    await expect(
      page.locator(`article:not([data-kind="${label.toLowerCase()}"]):visible`),
    ).toHaveCount(0);
  }
  await filters.getByRole("button", { name: "All" }).click();
  await bar.click();
  await page.getByRole("button", { name: "By category" }).click();
  const earlier = page.getByRole("navigation", { name: "Browse weeks" }).getByRole("link").last();
  const target = await earlier.getAttribute("href");
  if (!target) throw new Error("Missing week link");
  expect(target).toMatch(/^#week-\d{4}-\d{2}-\d{2}$/);
  await earlier.click();
  await expect(page.getByRole("button", { name: "Timeline" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(target)).toBeInViewport();
});

test("browse categories, compare measured server times and read the test conditions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/changes/");
  await page.getByRole("button", { name: "By category" }).click();
  await expect(page.getByRole("group", { name: "Filter timeline" })).toBeHidden();
  await page
    .getByRole("navigation", { name: "Jump to category" })
    .getByRole("link", { name: "Faster" })
    .click();
  await expect(page.locator("#category-faster")).toBeInViewport();
  for (const label of ["New", "Improved", "Faster", "Fixed"]) {
    const group = page.locator(`[data-category="${label.toLowerCase()}"]`);
    const count = await group.locator("article").count();
    expect(count).toBeGreaterThan(0);
    await expect(group.getByRole("heading", { level: 2 })).toHaveAccessibleName(
      `${label} ${count}`,
    );
    await expect(group.locator("time").first()).toBeVisible();
  }
  const chart = page
    .locator('[data-category="faster"] figure')
    .filter({ hasText: "30 students" })
    .first();
  await expect(chart).toContainText("Lower is better");
  await expect(chart).toContainText("969–1030 ms");
  await expect(chart).toContainText("372 ms");
  await page.addStyleTag({ content: "html {font-size: 200%}" });
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await chart.getByRole("link", { name: "Test conditions and results" }).click();
  await expect(page.locator("#performance")).toBeInViewport();
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("keeps week links, extra highlights and sources", async ({ page }) => {
    await page.goto("/changes/");
    await expect(page.getByText(/Your school may install the update later/)).toBeVisible();
    await expect(page.getByRole("button", { name: "By category" })).toHaveCount(0);
    await page.getByRole("navigation", { name: "Browse weeks" }).getByRole("link").last().click();
    await expect(page.locator(":target")).toBeInViewport();
    const week = page.locator(":target");
    await week
      .getByText(/Show \d+ more/)
      .first()
      .click();
    const more = week.locator("[data-rest]:visible").first();
    await more.getByText("Behind the change").first().click();
    await expect(more.getByRole("link", { name: /Pull request #/ }).first()).toHaveAttribute(
      "href",
      /\/pull\/\d+$/,
    );
  });
});
