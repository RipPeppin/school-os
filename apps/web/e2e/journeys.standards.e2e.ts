import { expect, type Locator } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// Curriculum standards on units and assignments (issue 607), with the sample math set the fake school
// starts with. The teacher's Geometry class has one unit already; this journey makes and deletes its own.
test.describe.configure({ timeout: 120_000 });

const units = "/classes/section-49/units";
const work = "/classes/section-49/assignments";
const child = "?student=student-demo-10";
// The codes stay in Latin letters in both languages.
const [lines, congruence, triangles] = [/^MA\.912\.GR\.1\.1/, /^MA\.912\.GR\.1\.2/, /GR\.1\.3/];
const codes = (at: Locator) => at.locator("bdi");

test("a teacher tags a unit, makes work in it with those standards ticked and unticks one; the student and parent see them", async ({
  as,
}) => {
  const run = crypto.randomUUID().slice(0, 8);
  const unit = `Journey: angles ${run}`;
  const title = `Journey: congruent triangles ${run}`;

  // The teacher tags a new unit: one standard from the class's own list, one from a search.
  const teacher = await as("staff-math");
  await open(teacher, units);
  await teacher.getByRole("button", { name: "New unit" }).click();
  await teacher.getByLabel("Unit title").fill(unit);
  const picker = teacher.getByRole("group", { name: "Curriculum standards" });
  const chosen = picker.getByRole("list", { name: "Chosen standards" });
  await picker.getByRole("button", { name: "Add standards" }).press("Enter");
  await expect(picker.getByText("3 standards for this class's subject and grade.")).toBeVisible();
  const group = picker.getByRole("list", { name: /MA\.912\.GR\.1 / });
  await expect(group.getByRole("checkbox")).toHaveCount(3);
  await group.getByRole("checkbox", { name: lines }).press("Space");
  const search = picker.getByRole("searchbox", { name: "Search all standards by code or words" });
  await search.fill("nothing like this");
  await expect(picker.getByText(/^No standard has all these words\./)).toBeVisible();
  await search.fill("side-angle-side");
  await expect(picker.getByText("1 standard found.")).toBeVisible();
  // Enter in the search box doesn't save the unit around it.
  await search.press("Enter");
  await group.getByRole("checkbox", { name: congruence }).check();
  await picker.getByRole("button", { name: "Close the list" }).click();
  await expect(chosen.getByRole("checkbox", { checked: true })).toHaveCount(2);
  await teacher.getByRole("button", { name: "Save unit" }).click();
  const card = teacher.getByRole("region", { name: unit });
  await card.getByText("2 curriculum standards").click();
  await expect(codes(card)).toHaveText(["MA.912.GR.1.1", "MA.912.GR.1.2"]);

  // On an Arabic phone, the teacher makes an assignment in the unit: both are ticked, and one goes.
  const phone = await as("staff-math", { phone: true, language: "ar" });
  await open(phone, work);
  await phone.getByRole("button", { name: "واجب جديد" }).click();
  const form = phone.getByRole("dialog", { name: "واجب جديد" });
  await form.getByLabel("العنوان").fill(title);
  await form.getByLabel("موعد التسليم").fill("2026-12-11T15:00");
  await form.getByRole("combobox", { name: "الوحدة (اختياري)" }).click();
  await phone.getByRole("option", { name: unit }).click();
  const ticks = form.getByRole("list", { name: "المعايير المختارة" });
  await expect(ticks.getByRole("checkbox", { name: lines })).toBeChecked();
  await ticks.getByRole("checkbox", { name: congruence }).tap();
  await expect(ticks.getByRole("checkbox", { name: congruence })).not.toBeChecked();
  expect(await form.evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
  await form.getByRole("button", { name: "حفظ الواجب" }).click();
  await expect(form).toBeHidden();

  // The student opens it from the unit, and reads the standard that was left on it.
  const student = await as("student-demo-10");
  await open(student, "/units");
  await student.getByRole("link", { name: /^Geometry/ }).click();
  const shown = student.getByRole("region", { name: unit });
  await shown.getByText("2 curriculum standards").click();
  await expect(codes(shown)).toHaveText(["MA.912.GR.1.1", "MA.912.GR.1.2"]);
  await shown.getByRole("link", { name: title }).click();
  const onWork = student.getByRole("region", { name: "Curriculum standards" });
  await expect(onWork.getByRole("listitem")).toHaveText([/^MA\.912\.GR\.1\.1.+lines and angles/]);
  const workPath = new URL(student.url()).pathname;

  // So does the parent, for their child.
  const parent = await as("guardian-demo-1");
  await open(parent, `/units${child}`);
  await parent.getByRole("link", { name: /^Geometry/ }).click();
  await parent.getByRole("region", { name: unit }).getByRole("link", { name: title }).click();
  await expect(parent).toHaveURL((url) => url.pathname === workPath);
  await expect(codes(parent.getByRole("region", { name: "Curriculum standards" }))).toHaveText([
    "MA.912.GR.1.1",
  ]);

  // The teacher changes the unit's standards. The assignment in it keeps its own.
  await open(teacher, units);
  await card.getByRole("button", { name: "Edit" }).click();
  await chosen.getByRole("checkbox", { name: lines }).uncheck();
  await picker.getByRole("button", { name: "Add standards" }).click();
  await group.getByRole("checkbox", { name: triangles }).check();
  await teacher.getByRole("button", { name: "Save unit" }).click();
  await card.getByText("2 curriculum standards").click();
  await expect(codes(card)).toHaveText(["MA.912.GR.1.2", "MA.912.GR.1.3"]);
  await card.getByRole("link", { name: title }).click();
  await teacher.getByText("1 curriculum standard", { exact: true }).click();
  await expect(teacher.getByRole("main").getByText("MA.912.GR.1.1")).toBeVisible();

  // Unticking the last one takes the standards off the student's page.
  await teacher.getByRole("button", { name: "Edit", exact: true }).click();
  await chosen.getByRole("checkbox", { name: lines }).uncheck();
  await teacher.getByRole("button", { name: "Save assignment" }).click();
  await expect(toast(teacher, "Assignment saved")).toBeVisible();
  await open(student, workPath);
  await expect(student.getByRole("heading", { name: title })).toBeVisible();
  await expect(onWork).toHaveCount(0);

  // Clean up: the unit goes. Assignments can't be deleted, so this one is hidden until spring.
  await teacher.getByRole("button", { name: "Edit", exact: true }).click();
  await teacher.getByLabel("Show to students on").fill("2027-05-01");
  await teacher.getByRole("button", { name: "Save assignment" }).click();
  await expect(teacher.getByRole("dialog")).toBeHidden();
  await open(teacher, units);
  await card.getByRole("button", { name: "Edit" }).click();
  await teacher.getByRole("button", { name: "Delete unit" }).click();
  await teacher.getByRole("button", { name: "Delete for good" }).click();
  await expect(card).toHaveCount(0);
});
