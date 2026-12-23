import { expect, test } from "@playwright/test";

const sponsor = "https://github.com/sponsors/Today20092";

test("a visitor finds how to sponsor from the footer", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Footer" })
    .getByRole("link", { name: "Support the project" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Help schools spend less time on software",
  );
  await expect(page.getByText("not a tax-deductible donation")).toBeVisible();

  // GitHub is stubbed, so the test needs no network.
  await page.route(sponsor, (route) => route.fulfill({ body: "GitHub Sponsors" }));
  await page.getByRole("link", { name: "Sponsor on GitHub" }).click();
  await expect(page).toHaveURL(sponsor);
});

test("the About page leads to the Support page, which doesn't link to itself in its list", async ({
  page,
}) => {
  await page.goto("/about/");
  await page.getByRole("main").getByRole("link", { name: "Support the project" }).click();
  await expect(page).toHaveURL("/support/");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Open Discussions" })).toHaveAttribute(
    "href",
    "https://github.com/Today20092/school-os/discussions",
  );
  await expect(main.getByRole("link", { name: "Support the project" })).toHaveCount(0);
});
