import { expect, type Locator, type Page } from "@playwright/test";
import { importClassWithTeacher } from "./import-files.ts";
import { open, test, toast } from "./people.ts";

// A class brought in from a spreadsheet can be graded at once (issue 861). The school's own list and
// its switch change every teacher's screen, so server.categories.e2e.ts tests them alone.
test.describe.configure({ timeout: 180_000 });

const row = (page: Page, n: number) => page.getByRole("dialog").getByRole("listitem").nth(n);

test("the office imports a class, its teacher sets work in it at once, then adjusts its categories, on a phone in Arabic too @staffing", async ({
  as,
}) => {
  const office = await as("staff-office");
  const { course, sectionId, teacherId } = await importClassWithTeacher(
    office,
    await as("staff-principal"),
  );
  const teacher = await as(teacherId);
  const main = teacher.getByRole("main");
  await open(teacher, "/classes");
  await main.getByRole("link", { name: course, exact: true }).click();
  const pages = teacher.getByRole("navigation", { name: `${course} pages` });

  // Her first assignment, with the category the school starts every class with.
  await pages.getByRole("link", { name: "Assignments" }).click();
  await teacher.getByRole("button", { name: "New assignment" }).click();
  const form = teacher.getByRole("dialog", { name: "New assignment" });
  await expect(form.getByRole("combobox", { name: "Category" })).toHaveText("Homework");
  await form.getByLabel("Title").fill("Colour wheel");
  await form.getByLabel("Due", { exact: true }).fill("2026-12-08T15:00");
  await form.getByRole("button", { name: "Save assignment" }).click();
  await expect(toast(teacher, "Assignment saved")).toBeVisible();
  await expect(main.getByRole("link", { name: "Colour wheel" })).toBeVisible();

  // Then her own categories: Homework has work, so it stays; Quizzes goes; Sketchbook is new.
  await pages.getByRole("link", { name: "Gradebook" }).click();
  await teacher.getByRole("button", { name: "Grading rules" }).click();
  const rules = teacher.getByRole("dialog", { name: "Grading rules" });
  await expect(rules.getByRole("listitem")).toHaveCount(3);
  await expect(rules.getByText("Total: 100%")).toBeVisible();
  await rules.getByRole("button", { name: "Remove Homework" }).click();
  await expect(
    rules.getByText(/^“Homework” has 1 assignment, so it can't be removed/),
  ).toBeVisible();
  await rules.getByRole("button", { name: "Remove Quizzes" }).click();
  await expect(rules.getByRole("listitem")).toHaveCount(2);
  await row(teacher, 0).getByRole("textbox", { name: "Category" }).fill("Practice");
  await expect(rules.getByText(/^You changed a weight/)).toHaveCount(0);
  await row(teacher, 0).getByLabel("Weight (%)").fill("50");
  await expect(rules.getByText(/^You changed a weight/)).toBeVisible();
  // By keyboard: the new row takes the focus.
  await rules.getByRole("button", { name: "Add category" }).press("Enter");
  await expect(row(teacher, 2).getByRole("textbox", { name: "Category" })).toBeFocused();
  await teacher.keyboard.type("practice");
  await expect(
    rules.getByText("Two categories have the same name. Change one of them."),
  ).toBeVisible();
  await row(teacher, 2).getByRole("textbox", { name: "Category" }).fill("Sketchbook");
  await row(teacher, 2).getByLabel("Weight (%)").fill("20");
  await expect(rules.getByText("Total: 110%")).toBeVisible();
  await expect(rules.getByText(/^The weights don't add up to 100%/)).toBeVisible();
  await row(teacher, 2).getByLabel("Weight (%)").fill("10");
  await expect(rules.getByText("Total: 100%")).toBeVisible();
  await rules.getByRole("button", { name: "Save rules" }).click();
  await expect(toast(teacher, "Grading rules saved")).toBeVisible();
  await expect(rules).toHaveCount(0);
  await expect(main.getByText(/Practice/).first()).toBeVisible();

  // New work offers the new list.
  await pages.getByRole("link", { name: "Assignments" }).click();
  await teacher.getByRole("button", { name: "New assignment" }).click();
  await form.getByRole("combobox", { name: "Category" }).click();
  await expect(teacher.getByRole("option")).toHaveText(["Practice", "Tests", "Sketchbook"]);

  // The same on her phone, in Arabic.
  const phone = await as(teacherId, { phone: true, language: "ar" });
  await open(phone, `/classes/${sectionId}/grades`);
  await phone.getByRole("button", { name: "قواعد التقييم" }).tap();
  const arabicRules = phone.getByRole("dialog", { name: "قواعد التقييم" });
  await expect(arabicRules.getByRole("listitem")).toHaveCount(3);
  await arabicRules.getByRole("button", { name: "إضافة فئة" }).tap();
  await row(phone, 3).getByRole("textbox", { name: "الفئة" }).fill("المشاركة");
  await row(phone, 3).getByLabel("الوزن (%)").fill("5");
  await expect(arabicRules.getByText("المجموع: 105%")).toBeVisible();
  for (const box of await arabicRules.getByRole("listitem").all()) {
    const at = await box.boundingBox();
    expect(at && at.x >= 0 && at.x + at.width <= 375).toBe(true);
  }
  await arabicRules.getByRole("button", { name: "حفظ القواعد" }).tap();
  await expect(arabicRules).toHaveCount(0);

  // The office reads the gradebook, but can't change how it counts.
  await open(office, `/classes/${sectionId}/grades`);
  await expect(office.getByRole("button", { name: "Download grades (CSV)" })).toBeVisible();
  await expect(office.getByRole("button", { name: "Grading rules" })).toHaveCount(0);
});

test("two people change one class's categories: the older editor is told and loads the other's @staffing", async ({
  as,
}) => {
  const principal = await as("staff-principal");
  const { sectionId, teacherId } = await importClassWithTeacher(
    await as("staff-office"),
    principal,
  );
  const teacher = await as(teacherId, { refused: 400 });
  for (const page of [teacher, principal]) {
    await open(page, `/classes/${sectionId}/grades`);
    await page.getByRole("button", { name: "Grading rules" }).click();
    await expect(row(page, 0).getByRole("textbox", { name: "Category" })).toHaveValue("Homework");
  }
  await row(principal, 0).getByRole("textbox", { name: "Category" }).fill("Studio work");
  await principal.getByRole("button", { name: "Save rules" }).click();
  await expect(toast(principal, "Grading rules saved")).toBeVisible();

  await row(teacher, 1).getByLabel("Weight (%)").fill("10");
  await teacher.getByRole("button", { name: "Save rules" }).click();
  const told = teacher.getByRole("group", { name: /This changed after you opened it/ });
  await expect(told).toBeFocused();
  await expect(teacher.getByRole("button", { name: "Save rules" })).toBeDisabled();
  await told.getByRole("button", { name: "Drop mine and load the other version" }).click();
  await expect(row(teacher, 0).getByRole("textbox", { name: "Category" })).toHaveValue(
    "Studio work",
  );
  await expect(row(teacher, 1).getByLabel("Weight (%)")).toHaveValue("30");
  await row(teacher, 1).getByLabel("Weight (%)").fill("10");
  await teacher.getByRole("button", { name: "Save rules" }).click();
  await expect(toast(teacher, "Grading rules saved")).toBeVisible();
});

/** Types while the app asks again in the background, as after coming back to its tab half a minute later. */
async function typeThroughRefresh(page: Page, call: RegExp, box: Locator) {
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(call, async (route) => {
    await held;
    await route.continue();
  });
  await box.fill("Prac");
  const asked = page.waitForRequest(call);
  const answered = page.waitForResponse(call);
  await page.clock.setFixedTime(Date.now() + 60 * 60_000);
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await asked;
  await page.keyboard.type("ti", { delay: 100 });
  answer();
  await answered;
  await page.keyboard.type("ce", { delay: 100 });
  await expect(box).toHaveValue("Practice");
  await expect(box).toBeFocused();
}

test("a refresh in the background leaves what someone is typing in either list alone @staffing", async ({
  as,
}) => {
  const principal = await as("staff-principal");
  const { sectionId, teacherId } = await importClassWithTeacher(
    await as("staff-office"),
    principal,
  );
  const teacher = await as(teacherId);
  await open(teacher, `/classes/${sectionId}/grades`);
  await teacher.getByRole("button", { name: "Grading rules" }).click();
  const rules = teacher.getByRole("dialog", { name: "Grading rules" });
  await typeThroughRefresh(
    teacher,
    /gradebook\/gradingRules/,
    rules.getByRole("textbox", { name: "Category" }).first(),
  );

  // The school's list: typed, never saved, so other journeys keep theirs.
  await open(principal, "/school-settings");
  const list = principal.getByRole("region", { name: "Grade categories" });
  await typeThroughRefresh(
    principal,
    /gradebook\/standardCategories/,
    list.getByRole("textbox", { name: "Category" }).first(),
  );
});
