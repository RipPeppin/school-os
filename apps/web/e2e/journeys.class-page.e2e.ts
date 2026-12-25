import { expect, type Page } from "@playwright/test";

import { open, test } from "./people.ts";

// The class page for families (issue 799), from Grades, the way a student and a parent get there.
// student-demo-10's World History has missing work and a teacher's comment in the seeded school.

async function readClass(page: Page, who: { child?: string; size: "computer" | "phone" }) {
  if (who.size === "phone") await page.setViewportSize({ width: 360, height: 700 });
  await open(page, "/grades");
  const main = page.getByRole("main");
  if (who.child) await main.getByRole("button", { name: new RegExp(who.child) }).click();
  await main.getByRole("link", { name: /World History/ }).click();
  await main.getByRole("link", { name: "Open class page" }).click();

  await expect(main.getByRole("heading", { level: 1, name: "World History" })).toBeVisible();
  await expect(main.getByRole("region", { name: "Grade", exact: true })).toContainText(
    /[A-F][+-]?.*%/,
  );
  await expect(main.getByRole("heading", { level: 2 })).toHaveText([
    "Still to turn in",
    "Scores",
    "About this class",
  ]);
  const missing = main.getByRole("region", { name: "Still to turn in" });
  await expect(missing.getByText("Missing", { exact: true })).toBeVisible();
  await expect(missing).toContainText("was due");
  await expect(missing).toContainText(
    who.child ? "It can still be turned in." : "You can still turn this in.",
  );
  const scores = main.getByRole("region", { name: "Scores" });
  await expect(scores.getByText("Excellent work!").first()).toBeVisible();
  // Each comment is signed by the person who wrote it.
  await expect(scores.getByText(/^\S+ .+: Excellent work!$/).first()).toBeVisible();
  // Nobody in a family can start a message yet (issue 650).
  await expect(main.getByText("Message teacher")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const classPage = page.url();

  // Each row opens that piece of work.
  await missing.getByRole("link", { name: /Trade routes/ }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Trade routes" })).toBeVisible();
  await page.goBack();
  await scores.getByRole("link", { name: /Ancient civilizations Test/ }).click();
  await expect(
    main.getByRole("heading", { level: 1, name: "Ancient civilizations" }),
  ).toBeVisible();
  await page.goBack();

  const about = main.getByRole("region", { name: "About this class" });
  await about.getByRole("link", { name: /Units and syllabus/ }).click();
  await expect(main.getByRole("heading", { level: 2, name: "World History" })).toBeVisible();
  await page.goBack();
  if (who.child) await expect(about.getByRole("link", { name: /Discussions/ })).toHaveCount(0);
  else {
    await about.getByRole("link", { name: /Discussions/ }).click();
    await expect(page).toHaveURL(/\/discussions\?class=section-55/);
    await page.goBack();
  }
  await expect(page).toHaveURL(classPage);

  // The path leads back to Classes, to the same child and class.
  await main.getByRole("link", { name: "Classes" }).click();
  await expect(page).toHaveURL(/\/grades\?student=student-demo-10&class=section-55/);
}

for (const size of ["computer", "phone"] as const) {
  test(`a student opens one class page and everything on it (${size}, issue 799)`, async ({
    as,
  }) => {
    await readClass(await as("student-demo-10", { phone: size === "phone" }), { size });
  });

  test(`a parent opens their child's class page (${size}, issue 799)`, async ({ as }) => {
    const page = await as("guardian-demo-1", { phone: size === "phone", refused: 404 });
    await readClass(page, { child: "Layla", size });
  });
}

test("a class the student isn't in looks like no class at all (issue 799)", async ({ as }) => {
  const page = await as("student-demo-10", { refused: 404 });
  await open(page, "/classes/section-36/student/student-demo-10");
  await expect(page.getByRole("heading", { name: "Class not found" })).toBeVisible();
});

test("a grade that moved says so on the class page and in Grades (issue 799)", async ({ as }) => {
  const page = await as("student-demo-7");
  await open(page, "/grades");
  await page
    .getByRole("main")
    .getByRole("link", { name: /English 7.*up/i })
    .click();
  await page.getByRole("link", { name: "Open class page" }).click();
  await expect(page.getByRole("region", { name: "Grade", exact: true })).toContainText(
    /Up \d+ points in two weeks/,
  );
});
