import { expect, test } from "@playwright/test";
import { site } from "../src/data/site.ts";

test("a visitor opens a school task as the right person in the demo", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/features/");
  const main = page.getByRole("main");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  expect(await main.evaluate((element) => element.scrollWidth)).toBe(320);
  await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
  for (const [name, path] of [
    ["Open the gradebook as a teacher", "classes/section-36/grades?as=staff-math"],
    ["Read messages as a parent", "inbox?as=guardian-demo-1"],
    ["Check the calendar as a student", "calendar?as=student-demo-7"],
    ["Review permissions as a principal", "permissions?as=staff-principal"],
  ] as const) {
    await expect(main.getByRole("link", { name })).toHaveAttribute("href", site.demoUrl + path);
  }

  // Keep the journey local, including the hand-off to the demo.
  const hub = site.demoUrl + "staff-hub?as=staff-math";
  await page.route(site.demoUrl + "**", (route) => route.fulfill({ body: "Demo" }));
  await main.getByRole("link", { name: "Families and staff" }).press("Enter");
  await expect(main.getByRole("heading", { name: "Families and staff" })).toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(main.getByRole("link", { name: "Check grades as a parent" })).toBeFocused();
  await main.getByRole("link", { name: "Open Staff Hub as a teacher" }).click();
  await expect(page).toHaveURL(hub);
});

test("planned tools lead to details, and the full list still links to every group", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/features/");
  const main = page.getByRole("main");
  await main.getByRole("link", { name: "Planned features" }).click();
  const planned = main.getByRole("region", { name: "Planned features" });
  await expect(planned).toBeInViewport();
  await expect(planned.locator('a:not([href^="#"])')).toHaveCount(0);
  await planned.getByRole("link", { name: "Switching modules on or off" }).click();
  const switches = main.getByRole("listitem").filter({ hasText: "Module switches per school" });
  await expect(switches).toBeInViewport();
  await expect(switches).toContainText("Planned");
  await main.getByRole("link", { name: "Back to feature list" }).first().click();
  const groups = main.getByRole("navigation", { name: "Feature groups" });
  await groups.getByRole("link", { name: "Gradebook" }).click();
  await expect(page).toHaveURL(/#gradebook$/);
  await expect(main.locator("#gradebook")).toBeInViewport();
  expect(
    await main
      .locator('a[href^="#"]')
      .evaluateAll((links) =>
        links
          .map((link) => link.getAttribute("href"))
          .filter((href) => href && !document.getElementById(href.slice(1))),
      ),
  ).toEqual([]);
});
