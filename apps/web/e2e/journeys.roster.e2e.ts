import { expect, type Page } from "@playwright/test";
import { open, test } from "./people.ts";

// A class and its people (issue 595). It only reads, in classes whose students no other test changes.
// journeys.imports.e2e.ts puts students in a class and shows an empty one; journeys.roles.e2e.ts gives a
// teaching assistant one class.
test.describe.configure({ timeout: 90_000 });

const course = "Islamic Studies 9–12"; // Ustadh Bilal Rashid; 15 students
const people = "/classes/section-57/people";

const table = (page: Page) => page.getByRole("main").getByRole("table");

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
