import { expect, type Page } from "@playwright/test";
import {
  CLASS_LIST,
  csv,
  GRADES,
  importAll,
  importClassWithTeacher,
  STUDENTS,
} from "./import-files.ts";
import { open, test, toast, toastGone } from "./people.ts";

// What can still change after a quarter closes (issue 893). The choices are the whole school's, so this
// runs alone and puts them back. The fake school's today is Dec 9: Quarter 1 ended on Oct 23.
test.describe.configure({ timeout: 180_000 });

test("the principal lets teachers correct a closed quarter and lets it follow new rules, then takes both back", async ({
  as,
}) => {
  const principal = await as("staff-principal");
  const office = await as("staff-office");
  const { fileId, sectionId, teacherId } = await importClassWithTeacher(office, principal);
  const id = `${fileId}-S`;
  const email = `closed.${fileId.toLowerCase()}@example.com`;
  await importAll(
    office,
    "Students and families",
    csv(STUDENTS, `${id},Zayd,${fileId},5,Rima,${fileId},${email},212-555-0142`),
    1,
  );
  await importAll(office, "Class lists", csv(CLASS_LIST, `${fileId},${id}`));
  await open(principal, "/import");
  await importAll(
    principal,
    "Grades",
    csv(
      GRADES,
      `${fileId},${id},${fileId}-a,Sketch one,Homework,10,2026-10-06,10,`,
      `${fileId},${id},${fileId}-b,Colour test one,Tests,10,2026-10-13,5,`,
    ),
  );

  const section = principal.getByRole("main").getByRole("region", { name: "Closed quarters" });
  const pick = (name: string) => section.getByRole("radio", { name, exact: true });
  const save = section.getByRole("button", { name: "Save closed quarters" });
  await open(principal, "/school-settings");
  await expect(pick("Closed quarters keep their grades")).toBeChecked();
  await expect(pick("People the school picks")).toBeChecked();
  await expect(save).toBeDisabled();
  // What saving does is there before saving.
  await pick("The class's teachers").check();
  await expect(section.getByRole("status")).toHaveText(
    /Every teacher can then correct closed quarters in their own classes/,
  );
  await pick("Closed quarters change too").check();
  await expect(section.getByRole("status")).toContainText(
    "The next time someone changes a class's grading rules, its closed quarters follow them.",
  );
  await save.click();
  await expect(toast(principal, "Saved")).toBeVisible();
  await expect(save).toBeDisabled();

  const teacher = await as(teacherId, { refused: 400 });
  const row = teacher.getByRole("row").filter({ hasText: fileId });
  const score = teacher.getByRole("textbox", { name: "Colour test one" });
  const openQuarter = async (page: Page) => {
    await open(page, `/classes/${sectionId}/grades`);
    await page.getByRole("combobox", { name: "Grading period" }).click();
    await page.getByRole("option", { name: "Quarter 1" }).click();
    await expect(row).toBeVisible();
  };
  await openQuarter(teacher);
  await expect(teacher.getByText(/^Quarter 1 is closed\. You can still correct/)).toBeVisible();
  // (30 + 20) / 70, then a test of 9: (30 + 36) / 70.
  await expect(row).toContainText("71.4%");
  await score.fill("9");
  await score.press("Enter");
  await expect(row).toContainText("94.3%");

  // Her rules now reach the closed quarter, and the editor says so before she saves: (60 + 18) / 80.
  await teacher.getByRole("button", { name: "Grading rules" }).click();
  const rules = teacher.getByRole("dialog", { name: "Grading rules" });
  await expect(rules.getByText(/closed quarters change too: Quarter 1/)).toBeVisible();
  for (const [n, weight] of ["60", "20", "20"].entries())
    await rules.getByRole("listitem").nth(n).getByLabel("Weight (%)").fill(weight);
  await expect(rules.getByText(/in every quarter, closed ones too/)).toBeVisible();
  await rules.getByRole("button", { name: "Save rules" }).click();
  await expect(toast(teacher, "Grading rules saved")).toBeVisible();
  await expect(row).toContainText("97.5%");

  // Back to how the school starts: no grade moves, and her closed quarter is locked again. She had the
  // rules open, still saying that closed quarters change: her save is held until she has read the new effect.
  await teacher.getByRole("button", { name: "Grading rules" }).click();
  await expect(rules.getByText(/closed quarters change too: Quarter 1/)).toBeVisible();
  await pick("Closed quarters keep their grades").check();
  await pick("People the school picks").check();
  await expect(section.getByRole("status")).toContainText("keep the averages they show now");
  await save.click();
  await expect(save).toBeDisabled();
  for (const [n, weight] of ["20", "20", "60"].entries())
    await rules.getByRole("listitem").nth(n).getByLabel("Weight (%)").fill(weight);
  await rules.getByRole("button", { name: "Save rules" }).click();
  const asked = rules.getByRole("group", { name: /This changed after you opened it/ });
  await expect(asked).toContainText("Closed quarters keep their grades: Quarter 1.");
  await expect(rules.getByText(/closed quarters change too/)).toHaveCount(0);
  await toastGone(teacher, "Grading rules saved");
  await asked.getByRole("button", { name: "Save mine in place of the other version" }).click();
  await expect(toast(teacher, "Grading rules saved")).toBeVisible();
  await openQuarter(teacher);
  await expect(teacher.getByText(/^Quarter 1 is closed, so its grades are locked/)).toBeVisible();
  await expect(row).toContainText("97.5%");
  await expect(score).toHaveAttribute("readonly", "");

  // Two principals at once: one tries a choice, takes it back and saves the other choice. That leaves alone
  // what the second principal chose meanwhile.
  await pick("The class's teachers").check();
  await save.click();
  await expect(save).toBeDisabled();
  await open(principal, "/school-settings");
  const second = await as("staff-principal");
  await open(second, "/school-settings");
  const theirs = second.getByRole("main").getByRole("region", { name: "Closed quarters" });
  const theirSave = theirs.getByRole("button", { name: "Save closed quarters" });
  await pick("People the school picks").check();
  await pick("The class's teachers").check();
  await expect(save).toBeDisabled();
  await pick("Closed quarters change too").check();
  await theirs.getByRole("radio", { name: "No one", exact: true }).check();
  await theirSave.click();
  await expect(theirSave).toBeDisabled();
  await save.click();
  await expect(save).toBeDisabled();
  await open(second, "/school-settings");
  await expect(theirs.getByRole("radio", { name: "No one", exact: true })).toBeChecked();
  await expect(
    theirs.getByRole("radio", { name: "Closed quarters change too", exact: true }),
  ).toBeChecked();
  await theirs
    .getByRole("radio", { name: "Closed quarters keep their grades", exact: true })
    .check();
  await theirs.getByRole("radio", { name: "People the school picks", exact: true }).check();
  await theirSave.click();
  await expect(theirSave).toBeDisabled();

  // The office can't open the settings.
  await open(office, "/school-settings");
  await expect(office.getByRole("region", { name: "Closed quarters" })).toHaveCount(0);
  await expect(
    office.getByText("Only staff who may change school settings can open this page."),
  ).toBeVisible();
});
