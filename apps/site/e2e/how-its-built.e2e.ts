import { expect, test } from "@playwright/test";

for (const width of [320, 1280]) {
  test(`how-its-built at ${width}px links to performance evidence and the test plan`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/how-its-built/");
    const main = page.getByRole("main");
    await expect(main.getByRole("figure")).toContainText("PostgreSQL");
    const jump = main.getByRole("link", { name: "See performance tests and results" });
    await jump.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/how-its-built\/#performance$/);
    const performance = main.getByRole("region", { name: "Performance on school hardware" });
    await expect(performance.getByRole("heading", { level: 2 })).toBeInViewport();
    await expect(performance.getByRole("link", { name: "task limits" })).toHaveAttribute(
      "href",
      /docs\/usability\.md#pilot-speed-bar$/,
    );
    await expect(performance.getByRole("table")).toHaveAccessibleName(/p95/);
    await expect(performance.getByRole("link", { name: /dated results/ })).toHaveAttribute(
      "href",
      /docs\/development\.md#load-tests$/,
    );
    await expect(performance.getByRole("link", { name: /test plan/ })).toHaveAttribute(
      "href",
      /docs\/benchmark-protocol\.md$/,
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });
}
