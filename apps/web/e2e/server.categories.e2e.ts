import { expect, type Page } from "@playwright/test";
import { importClassWithTeacher } from "./import-files.ts";
import { open, test, toast, toastGone } from "./people.ts";

// The school's standard grade categories and who may change a class's own (issue 861). They are the
// whole school's, so this runs alone and puts them back.
test.describe.configure({ timeout: 180_000 });

test("the principal sets the school's categories: a new class starts with them, and teachers can be left out", async ({
  as,
}) => {
  const principal = await as("staff-principal");
  const office = await as("staff-office");
  const main = principal.getByRole("main");
  const section = main.getByRole("region", { name: "Grade categories" });
  const row = (n: number) => section.getByRole("listitem").nth(n);
  const mayChange = section.getByRole("checkbox", {
    name: "Let teachers change the categories of their own classes",
  });
  const names = (page: Page) =>
    page.getByRole("dialog", { name: "Grading rules" }).getByLabel("Category");

  await open(principal, "/school-settings");
  await expect(row(0).getByLabel("Category")).toHaveValue("Homework");
  await expect(section.getByText(/classes you already have keep their categories/)).toBeVisible();
  await expect(mayChange).toBeChecked();
  await row(1).getByLabel("Category").fill("Projects");
  await row(1).getByLabel("Weight (%)").fill("20");
  await row(2).getByLabel("Weight (%)").fill("50");
  await expect(section.getByText("Total: 100%")).toBeVisible();
  await section.getByRole("button", { name: "Save categories" }).click();
  await expect(toast(principal, "Saved")).toBeVisible();

  const { sectionId, teacherId } = await importClassWithTeacher(office, principal);
  const teacher = await as(teacherId);
  const rules = teacher.getByRole("dialog", { name: "Grading rules" });
  const openRules = async (id = sectionId) => {
    await open(teacher, `/classes/${id}/grades`);
    await teacher.getByRole("button", { name: "Grading rules" }).click();
  };
  await openRules();
  await expect(names(teacher)).toHaveCount(3);
  await expect(names(teacher).nth(1)).toHaveValue("Projects");

  // The switch is turned off while her editor is open: her change is refused, and she is told why.
  await open(principal, "/school-settings");
  await expect(row(1).getByLabel("Category")).toHaveValue("Projects");
  await mayChange.click();
  await expect(toast(principal, "Saved")).toBeVisible();
  await expect(mayChange).not.toBeChecked();
  await names(teacher).first().fill("Practice");
  await rules.getByRole("button", { name: "Save rules" }).click();
  await expect(rules.getByText(/your school no longer lets you change/)).toBeVisible();

  // Opened again, she sees the categories and still changes the other rules.
  await openRules();
  await expect(rules.getByText(/Your school sets the categories/)).toBeVisible();
  await expect(rules.getByRole("button", { name: "Add category" })).toHaveCount(0);
  await rules.getByLabel("Projects (20%)").fill("1");
  await rules.getByRole("button", { name: "Save rules" }).click();
  await expect(toast(teacher, "Grading rules saved")).toBeVisible();

  // The office can't open the settings.
  await open(office, "/school-settings");
  await expect(
    office.getByText("Only staff who may change school settings can open this page."),
  ).toBeVisible();

  // Back to how the school starts.
  await toastGone(principal, "Saved");
  await mayChange.click();
  await expect(mayChange).toBeChecked();
  await expect(toast(principal, /^Saved$/)).toBeVisible();
  await row(1).getByLabel("Category").fill("Quizzes");
  await row(1).getByLabel("Weight (%)").fill("30");
  await row(2).getByLabel("Weight (%)").fill("40");
  await toastGone(principal, "Saved");
  await section.getByRole("button", { name: "Save categories" }).click();
  await expect(toast(principal, /^Saved$/)).toBeVisible();
  await principal.reload();
  await expect(row(1).getByLabel("Category")).toHaveValue("Quizzes");
});
