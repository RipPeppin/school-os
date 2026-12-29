import { expect, type Page } from "@playwright/test";

import { open, test } from "./people.ts";

// Classes for families (issue 800): missing work first, one child at a time, in place of Grades.

const main = (page: Page) => page.getByRole("main");
const group = (page: Page, name: string) => main(page).getByRole("region", { name });
const percents = async (page: Page, name: string) =>
  (await group(page, name).getByRole("listitem").allInnerTexts()).map((row) =>
    row.includes("Not graded yet") ? Infinity : Number(/(\d+(?:\.\d+)?)%/.exec(row)?.[1]),
  );
const menu = (page: Page, size: "computer" | "phone") =>
  size === "phone"
    ? page.getByRole("navigation", { name: "Menu" })
    : page.getByRole("navigation").first();

for (const size of ["computer", "phone"] as const) {
  test(`a student reads which class to work on first (${size}, issue 800)`, async ({ as }) => {
    const page = await as("student-demo-10", { phone: size === "phone" });
    await open(page, "/");
    await expect(page.getByRole("link", { name: "Grades", exact: true })).toHaveCount(0);
    await menu(page, size).getByRole("link", { name: "Classes" }).click();
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("Your classes");
    await expect(main(page).getByRole("heading", { level: 2 })).toHaveText([
      "Missing work",
      "Everything turned in",
    ]);
    for (const name of ["Missing work", "Everything turned in"]) {
      const shown = await percents(page, name);
      expect(shown.length).toBeGreaterThan(0);
      expect(shown).toEqual(shown.toSorted((a, b) => a - b));
    }
    const missing = group(page, "Missing work").getByRole("listitem");
    for (const row of await missing.all()) await expect(row).toContainText(/\d+ missing/);
    await expect(group(page, "Everything turned in")).not.toContainText("missing");
    // The class, the letter, the percent and the teacher, all in the row that opens the class.
    const row = missing.filter({ hasText: "World History" });
    await expect(row).toContainText(/[A-F]/);
    await expect(row).toContainText(/\d%\s·\s\S+ \S+/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await row.getByRole("link").click();
    await expect(page).toHaveURL(/\/classes\/section-55\/student\/student-demo-10$/);
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("World History");
  });

  test(`a parent keeps the same child on Home and Classes (${size}, issue 800)`, async ({ as }) => {
    const page = await as("guardian-demo-1", { phone: size === "phone" });
    await open(page, "/classes");
    const child = main(page)
      .getByRole("group", { name: "Choose a child" })
      .getByRole("button", { name: /Layla/ });
    await child.click();
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("Layla's classes");
    await expect(page).toHaveURL(/\/classes\?student=student-demo-10$/);
    await menu(page, size).getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL(/\/\?student=student-demo-10$/);
    await expect(child).toHaveAttribute("aria-pressed", "true");
    await menu(page, size).getByRole("link", { name: "Classes" }).click();
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("Layla's classes");
    // From inside a class too.
    await main(page)
      .getByRole("link", { name: /World History/ })
      .click();
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("World History");
    await menu(page, size).getByRole("link", { name: "Classes" }).click();
    await expect(page).toHaveURL(/\/classes\?student=student-demo-10$/);
    await page.reload();
    await expect(child).toHaveAttribute("aria-pressed", "true");
  });
}
