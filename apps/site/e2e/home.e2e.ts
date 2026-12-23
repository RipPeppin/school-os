import { expect, test } from "@playwright/test";
import { site } from "../src/data/site";

test("a principal can explore the school day or go straight to the demo", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  const header = page.getByRole("navigation", { name: "Main" });
  const footer = page.getByRole("navigation", { name: "Footer" });
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(
    "One place for the whole school day.",
  );
  await expect(main.getByRole("link").first()).toHaveAccessibleName("Try the demo");
  await expect(main.getByRole("link", { name: "Walk through a school day" })).toHaveAttribute(
    "href",
    "/how-it-works/",
  );
  for (const path of ["/how-it-works/", "/features/", "/integrations/", "/plans/", site.helpUrl]) {
    await expect(header.locator(`a[href="${path}"]`)).toBeVisible();
  }
  for (const path of ["/how-its-built/", "/privacy/", "/changes/", "/about/", "/support/"]) {
    await expect(footer.locator(`a[href="${path}"]`)).toBeVisible();
  }
  await expect(main.locator('a[href="/how-its-built/#performance"]')).toBeVisible();

  await page.route(site.demoUrl, (route) => route.fulfill({ body: "Demo" }));
  await main.getByRole("link", { name: "Try the demo" }).click();
  await expect(page).toHaveURL(site.demoUrl);
});

test("a keyboard user can dismiss the phone menu and follow a link on a short screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 300 });
  await page.goto("/");
  const menu = page.locator("summary").filter({ hasText: "Menu" });
  const nav = page.getByRole("navigation", { name: "Main" });
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "school-os home" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(menu).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(nav.getByRole("link", { name: "How it works" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(nav).toBeHidden();
  await expect(menu).toBeFocused();

  await page.keyboard.press("Space");
  const help = nav.getByRole("link", { name: "Help" });
  await help.focus();
  await expect(help).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Tab");
  await expect(nav).toBeHidden();
  await menu.press("Enter");
  await help.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(nav.getByRole("link", { name: "Plans" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/plans/");
  await menu.click();
  await expect(nav.getByRole("link", { name: "Plans" })).toHaveAttribute("aria-current", "page");
});

test("enlarged text keeps navigation and school information in reach", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const header = page.getByRole("banner");
  const sections = page.locator(
    "header, #roles, #values, #problem, #features, #status, #privacy, footer",
  );
  for (const width of [320, 375, 640, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(header.getByRole("img", { name: "school-os home" })).toBeInViewport({ ratio: 1 });
    await expect(header.locator("summary")).toBeInViewport({ ratio: 1 });
    await expect(header.getByRole("group", { name: "Colour theme" })).toBeInViewport({ ratio: 1 });
    const overflow = await sections.evaluateAll((items) =>
      items.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.id || el.tagName),
    );
    expect(overflow, `sections wider than ${width}px with doubled text`).toEqual([]);
  }
});
