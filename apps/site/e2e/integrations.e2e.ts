import { expect, test } from "@playwright/test";
import { site } from "../src/data/site";

test("the guide fits a narrow phone with double-size text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/integrations/");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const main = page.getByRole("main");
  await expect(main).toHaveJSProperty("scrollWidth", 320);
  const title = main.getByRole("heading", { level: 1 });
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("a teacher checks what a Classroom import does and opens the setup instructions", async ({
  page,
}) => {
  await page.goto("/integrations/");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  const contents = page.getByRole("navigation", { name: "On this page" });
  await expect(contents.getByRole("link", { name: "Imports" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/integrations/#imports");
  const imports = page.getByRole("region", { name: "Bring records into school-os" });
  await expect(imports.getByText(/one-time import/)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(imports.getByRole("link", { name: /CSV/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(imports.getByRole("link", { name: /Classroom/ })).toBeFocused();
  const install = `${site.repoUrl}/blob/main/docs/deploy.md`;
  await page.route(install, (route) => route.fulfill({ body: "Installation" }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${install}#sign-in-setup`);
});

test("a school compares calendar subscriptions, file exports, demo limits and plans on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/integrations/");
  const contents = page.getByRole("navigation", { name: "On this page" });
  await contents.getByRole("link", { name: "Planned" }).click();
  const planned = page.getByRole("region", { name: "Planned connections" });
  await expect(planned.getByText(/Ongoing Google Classroom sync.*Google Drive/)).toBeInViewport();
  await contents.getByRole("link", { name: "Demo" }).click();
  await expect(page.getByText(/cannot connect to your Google account/)).toBeInViewport();
  await contents.getByRole("link", { name: "Exports" }).click();
  await expect(page.getByText(/OneRoster 1.2.*Repeat the upload/)).toBeInViewport();
  await contents.getByRole("link", { name: "Calendar" }).click();
  await expect(page.getByText(/private feed link/)).toBeInViewport();
  const help = `${site.helpUrl}add-to-your-calendar/`;
  await page.route(help, (route) => route.fulfill({ body: "Calendar help" }));
  await page.getByRole("link", { name: "Add school dates to your calendar" }).click();
  await expect(page).toHaveURL(help);
});
