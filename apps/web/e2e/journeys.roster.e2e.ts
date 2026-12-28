import { expect, type Page } from "@playwright/test";
import { open, test } from "./people.ts";

// A class and its people (issue 595). It only reads, in classes whose students no other test changes.
// journeys.imports.e2e.ts puts students in a class and shows an empty one; journeys.roles.e2e.ts gives a
// teaching assistant one class.
test.describe.configure({ timeout: 90_000 });

const course = "Islamic Studies 9–12"; // Ustadh Bilal Rashid; 15 students
const people = "/classes/section-57/people";

const table = (page: Page) => page.getByRole("main").getByRole("table");
/** A column of the class list, top to bottom: 0 the family names, 1 the given names. */
const column = (page: Page, i: number) => table(page).locator(`tbody tr td:nth-child(${i + 1})`);

/** The names in a column without the initials and the custody tag beside them. */
const names = async (page: Page, i: number) =>
  (await column(page, i).allInnerTexts()).map((text) =>
    text
      .trim()
      .split("\n")
      .at(i ? 0 : -1),
  );

test("a teacher finds a student in a class by sorting and by name, and is sent to the office about custody", async ({
  as,
}) => {
  const teacher = await as("staff-islamic");
  const main = teacher.getByRole("main");
  await open(teacher, "/");
  await teacher.getByRole("link", { name: "Classes", exact: true }).first().click();
  // Only the classes he teaches.
  await expect(main.getByRole("link", { name: "Islamic Studies 8", exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: "Math 8", exact: true })).toHaveCount(0);
  await main.getByRole("link", { name: course, exact: true }).click();
  await main
    .getByRole("navigation", { name: `${course} pages` })
    .getByRole("link", { name: "People" })
    .click();

  // By family name first; a press on a heading sorts by it, and another turns it round.
  await expect(main.getByText("15 students", { exact: true })).toBeVisible();
  await expect(column(teacher, 0).first()).toContainText("Aziz");
  await expect(column(teacher, 0).last()).toContainText("Zaman");
  const givenName = table(teacher).getByRole("button", { name: "Given name" });
  await givenName.click();
  await expect(table(teacher).getByRole("columnheader", { name: "Given name" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  const sorted = await names(teacher, 1);
  expect(sorted).toEqual(sorted.toSorted((a, b) => (a ?? "").localeCompare(b ?? "")));
  await givenName.click();
  await expect(column(teacher, 1).first()).toContainText("Yusuf");

  // By part of a name, in any case; a name nobody has says so, and clearing it brings everyone back.
  const filter = main.getByRole("searchbox", { name: "Filter by name" });
  await filter.fill("johns");
  await expect(main.getByText("1 of 15 students")).toBeVisible();
  const safiya = table(teacher).getByRole("row").filter({ hasText: "Safiya" });
  // There is a court order on file. He sees only where to ask.
  await expect(safiya).toContainText("Custody: ask the office");
  await expect(main.getByText(/court|pickup/i)).toHaveCount(0);
  await filter.fill("nobody");
  await expect(main.getByText("No students match that name.")).toBeVisible();
  await filter.fill("");
  await expect(main.getByText("15 students", { exact: true })).toBeVisible();

  // Back to all the classes.
  await main
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Classes" })
    .click();
  await expect(main.getByRole("heading", { name: "Your classes" })).toBeVisible();
});

test("the office and the principal open any class's people; another teacher, a student in it and a parent can't", async ({
  as,
}) => {
  for (const id of ["staff-office", "staff-principal"]) {
    const page = await as(id);
    await open(page, people);
    await expect(page.getByRole("main").getByText("15 students", { exact: true })).toBeVisible();
    await expect(table(page).getByRole("row").filter({ hasText: "Layla" })).toBeVisible();
  }
  // Layla is in this class, and Nadia is her mother: classmates' names aren't theirs to see.
  for (const id of ["staff-homeroom-3", "student-demo-10", "guardian-demo-1", "staff-billing"]) {
    const page = await as(id);
    const main = page.getByRole("main");
    await open(page, people);
    await expect(main.getByRole("heading", { name: "Class not found" })).toBeVisible();
    await expect(table(page)).toHaveCount(0);
    await main.getByRole("link", { name: "Go to your classes" }).click();
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(
      id === "guardian-demo-1" ? /'s classes$/ : "Your classes",
    );
  }
});

test("on an Arabic phone a teacher finds a student in the class", async ({ as }) => {
  const teacher = await as("staff-islamic", { phone: true, language: "ar" });
  const main = teacher.getByRole("main");
  await open(teacher, "/classes");
  await main.getByRole("link", { name: course, exact: true }).tap();
  await main.getByRole("link", { name: "الطلاب", exact: true }).tap();
  await main.getByRole("searchbox", { name: "تصفية حسب الاسم" }).fill("Safiya");
  await expect(main.getByText("1 من 15 طالب")).toBeVisible();
  await expect(table(teacher).getByRole("row").filter({ hasText: "Safiya" })).toContainText(
    "حضانة: راجِع الإدارة",
  );
});
