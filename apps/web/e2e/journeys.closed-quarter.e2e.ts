import { expect, type Page } from "@playwright/test";
import {
  CLASS_LIST,
  csv,
  family,
  GRADES,
  importAll,
  importClassWithTeacher,
  STUDENTS,
} from "./import-files.ts";
import { open, test, toast } from "./people.ts";

// A closed quarter keeps the grading rules it had (issue 897). The class, its teacher, student and
// parent are this test's own. The fake school's today is Dec 9: Quarter 1 ended on Oct 23.
test.describe.configure({ timeout: 180_000 });

test("a teacher changes a weight: the open quarter moves and the closed one stays, for the parent too @staffing", async ({
  as,
}) => {
  const f = family();
  const office = await as("staff-office");
  const principal = await as("staff-principal");
  const { fileId, sectionId, teacherId } = await importClassWithTeacher(office, principal);
  await importAll(
    office,
    "Students and families",
    csv(STUDENTS, `${f.id(1)},Layth,${f.name},5,Rima,${f.name},${f.email("rima")},${f.phone}`),
    1,
  );
  await importAll(office, "Class lists", csv(CLASS_LIST, `${fileId},${f.id(1)}`));
  // Homework 10/10 and a test 5/10 in each quarter.
  const grade = (id: string, category: string, due: string, score: number) =>
    `${fileId},${f.id(1)},${f.id(id)},${id},${category},10,${due},${score},`;
  await open(principal, "/import");
  await importAll(
    principal,
    "Grades",
    csv(
      GRADES,
      grade("Sketch one", "Homework", "2026-10-06", 10),
      grade("Colour test one", "Tests", "2026-10-13", 5),
      grade("Sketch two", "Homework", "2026-12-01", 10),
      grade("Colour test two", "Tests", "2026-12-03", 5),
    ),
  );
  const teacher = await as(teacherId);
  const recipients: {
    section: { id: string };
    students: { student: { id: string }; guardians: { id: string }[] }[];
  }[] = await (await teacher.request.get("/api/me/recipients")).json();
  const layth = recipients.find((c) => c.section.id === sectionId)?.students[0];
  const studentId = layth?.student.id ?? "no student";
  const parent = await as(layth?.guardians[0]?.id ?? "no parent");

  const quarter = async (page: Page, label: string, from: string, to: string) => {
    await page.getByRole("combobox", { name: label }).click();
    await page.getByRole("option", { name: to }).click();
    await expect(page.getByRole("combobox", { name: label })).toHaveText(to);
    await expect(page.getByRole("columnheader").filter({ hasText: from })).toHaveCount(0);
  };
  const row = teacher.getByRole("row").filter({ hasText: f.name });
  const keeps = teacher.getByText(/^Quarter 1 is closed and keeps the rules it had/);
  /** A family's grades screen has only today's quarter, so the closed one comes from what it may ask. */
  const parentSees = async (now: string, closed: number) => {
    await open(parent, "/grades");
    await expect(parent.getByRole("main").getByText(now).first()).toBeVisible();
    const grades: { section: { id: string }; percent: number }[] = await (
      await parent.request.get(`/api/students/${studentId}/grades?gradingPeriodId=q1`)
    ).json();
    expect(grades.find((g) => g.section.id === sectionId)?.percent).toBe(closed);
  };

  // (30 + 20) / 70 in both quarters, and nothing to say about the closed one yet.
  await open(teacher, `/classes/${sectionId}/grades`);
  await expect(row).toContainText("71.4%");
  await quarter(teacher, "Grading period", "Sketch two", "Quarter 1");
  await expect(row).toContainText("71.4%");
  await expect(keeps).toHaveCount(0);
  await parentSees("71.4%", 71.4);

  await teacher.getByRole("button", { name: "Grading rules" }).click();
  const rules = teacher.getByRole("dialog", { name: "Grading rules" });
  await expect(rules.getByText("Closed quarters keep their grades: Quarter 1.")).toBeVisible();
  const weight = (n: number) => rules.getByRole("listitem").nth(n).getByLabel("Weight (%)");
  await weight(0).fill("60");
  await weight(1).fill("20");
  await weight(2).fill("20");
  await expect(
    rules.getByText(/averages change in every quarter that is still open/),
  ).toBeVisible();
  await rules.getByRole("button", { name: "Save rules" }).click();
  await expect(toast(teacher, "Grading rules saved")).toBeVisible();

  // The closed quarter stays and says which rules it used; the open one is (60 + 10) / 80.
  await expect(keeps).toHaveText(
    "Quarter 1 is closed and keeps the rules it had: Homework (30%), Quizzes (30%), and Tests (40%). Late work: 0% off per day. Missing work: 0%.",
  );
  await expect(row).toContainText("71.4%");
  await quarter(teacher, "Grading period", "Sketch one", "Quarter 2");
  await expect(row).toContainText("87.5%");
  await expect(keeps).toHaveCount(0);
  await parentSees("87.5%", 71.4);

  // Late work can't go in a category Quarter 1 didn't have, and the form says so.
  await teacher.getByRole("button", { name: "Grading rules" }).click();
  await rules.getByRole("button", { name: "Add category" }).click();
  await rules.getByRole("listitem").nth(3).getByRole("textbox", { name: "Category" }).fill("Mural");
  await weight(3).fill("10");
  await rules.getByRole("listitem").nth(2).getByRole("textbox", { name: "Category" }).fill("Exams");
  await rules.getByRole("button", { name: "Save rules" }).click();
  await expect(rules).toHaveCount(0);
  const late = await as(teacherId, { refused: 400 });
  await open(late, `/classes/${sectionId}/assignments`);
  await late.getByRole("button", { name: "New assignment" }).click();
  const form = late.getByRole("dialog", { name: "New assignment" });
  await form.getByLabel("Title").fill("Wall plan");
  await form.getByLabel("Due", { exact: true }).fill("2026-10-20T15:00");
  await form.getByRole("combobox", { name: "Category" }).click();
  await late.getByRole("option", { name: "Mural" }).click();
  await form.getByRole("button", { name: "Save assignment" }).click();
  await expect(form.getByText(/in a category added after that quarter closed/)).toBeVisible();
  await form.getByRole("combobox", { name: "Category" }).click();
  await late.getByRole("option", { name: "Homework" }).click();
  await form.getByRole("button", { name: "Save assignment" }).click();
  await expect(toast(late, "Assignment saved")).toBeVisible();

  // On a phone, in Arabic: the rules name the closed quarter, and the closed quarter names its rules.
  const phone = await as(teacherId, { phone: true, language: "ar" });
  await open(phone, `/classes/${sectionId}/grades`);
  await phone.getByRole("button", { name: "قواعد التقييم" }).tap();
  const arabicRules = phone.getByRole("dialog", { name: "قواعد التقييم" });
  await expect(arabicRules.getByText(/الأرباع المغلقة كما هي: Quarter 1/)).toBeVisible();
  await arabicRules.getByRole("button", { name: "إلغاء" }).tap();
  await quarter(phone, "الفترة الدراسية", "Sketch two", "Quarter 1");
  const arabicKeeps = phone.getByText(/Quarter 1\u2069 مغلق ويحتفظ بالقواعد التي كانت له/);
  await expect(arabicKeeps).toContainText("Tests\u2069 (40%)");
  // The column above the test says the same name, though the category is Exams now.
  await expect(phone.getByRole("columnheader", { name: "Colour test one" })).toContainText("Tests");
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
