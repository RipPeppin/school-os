import { expect, type Page, test } from "@playwright/test";

// These run against `wrangler dev` on this computer: its own D1 database and no real email.
const api = "**/api/applications";

async function openForm(page: Page) {
  await page.goto("/plans/");
  await page.getByRole("link", { name: "Apply to join" }).click();
  await expect(page.getByRole("button", { name: "Send application" })).toBeEnabled();
}

async function fill(page: Page) {
  await page.getByLabel("School's name").fill("Oak Test School");
  await page.getByLabel("Your name").fill("Test Person");
  await page.getByLabel("Your role at the school").fill("Principal");
  await page.getByLabel("Your email").fill("person@school.example");
  await page.getByLabel("About how many students?").fill("120");
  await page.getByLabel("You host it for us").check();
}

test("a visitor finds the prices from the menu and works out a year", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Plans", exact: true })
    .click();
  await expect(page).toHaveURL("/plans/");

  const students = page.getByLabel("How many students do you have?");
  const year = page.locator("#price-year");
  await expect(year).toHaveText("$2,400 a year");
  await students.focus();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("75");
  await expect(year).toHaveText("$1,800 a year");
  await students.fill("0");
  await expect(year).toHaveText("Enter a whole number from 1 to 20,000.");
});

test("the prices show without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/plans/");
  await expect(page.getByText("$150 a month minimum, billed yearly.")).toBeVisible();
  await expect(page.getByText("100 students: $2,400.")).toBeVisible();
  await expect(page.getByLabel("How many students do you have?")).toBeHidden();
  await expect(page.locator("noscript a")).toBeVisible(); // The address to write to instead.
  await context.close();
});

for (const [size, viewport] of [
  ["a computer", { width: 1280, height: 800 }],
  ["a phone", { width: 375, height: 740 }],
] as const) {
  test.describe(`on ${size}`, () => {
    test.use({ viewport });

    test("a school applies, after fixing a field it missed", async ({ page }) => {
      await openForm(page);
      await fill(page);
      const email = page.getByLabel("Your email");
      await email.fill("");
      await page.getByRole("button", { name: "Send application" }).click();
      await expect(page.getByText("Enter your email address.")).toBeVisible();
      await expect(email).toBeFocused();
      await expect(email).toHaveAttribute("aria-invalid", "true");

      await email.fill("person@school.example");
      // The real Worker answers, so this also covers the database and the daily clean-up.
      const answer = page.waitForResponse(api);
      await page.keyboard.press("Enter");
      expect((await answer).status()).toBe(201);
      await expect(page.locator("#apply-done")).toBeFocused();
      await expect(page.getByText("email you to arrange a short call")).toBeVisible();
      await expect(page.getByRole("button", { name: "Send application" })).toBeHidden();
    });

    test("a failed send keeps the answers, and a second try works", async ({ page }) => {
      await openForm(page);
      await fill(page);
      await page.getByLabel("Anything else?").fill("We start in August.");
      await page.route(api, (route) => route.fulfill({ status: 500 }), { times: 1 });
      const send = page.getByRole("button", { name: "Send application" });
      await send.click();
      await expect(page.getByRole("alert")).toContainText("Your answers are still here.");
      await expect(send).toBeFocused();
      await expect(page.getByLabel("School's name")).toHaveValue("Oak Test School");
      await expect(page.getByLabel("Anything else?")).toHaveValue("We start in August.");

      await page.route(api, (route) => route.fulfill({ status: 201, json: {} }));
      await send.click();
      await expect(page.getByText("We have your application")).toBeVisible();
    });
  });
}

test("nobody can read applications, and unknown pages still get the 404 page", async ({
  request,
}) => {
  expect((await request.get("/api/applications")).status()).toBe(405);
  const missing = await request.get("/no-such-page/");
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain("<html");
});
