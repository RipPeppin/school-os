import { expect } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// The shared form module (issue 982) through the assignment form.
test.describe.configure({ timeout: 120_000 });

test("a teacher saves an assignment with mistakes, reads what is wrong, fixes it and saves", async ({
  as,
}) => {
  const title = `Journey: forms ${crypto.randomUUID().slice(0, 8)}`;
  const teacher = await as("staff-math", { phone: true });
  await open(teacher, "/classes/section-49/assignments");
  await teacher.getByRole("button", { name: "New assignment" }).click();
  const form = teacher.getByRole("dialog", { name: "New assignment" });
  // Nobody but the class's staff sees it, so it needs no cleaning up.
  await form.getByLabel("Show to students on").fill("2027-05-01");
  await form.getByLabel("Points").fill("0");
  const save = form.getByRole("button", { name: "Save assignment" });
  await save.click();

  const name = form.getByLabel("Title");
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription("Fill this in.");
  await expect(form.getByLabel("Due")).toHaveAccessibleDescription("Fill this in.");
  await expect(form.getByLabel("Points")).toHaveAccessibleDescription(
    "Enter a number more than 0.",
  );

  await name.fill("a".repeat(201));
  await expect(name).toHaveAccessibleDescription("Use no more than 200 characters.");
  await name.fill(title);
  await form.getByLabel("Due").fill("2026-12-11T15:00");
  await form.getByLabel("Points").fill("12");
  await expect(form.locator("[aria-invalid=true]")).toHaveCount(0);
  await save.click();
  await expect(toast(teacher, "Assignment saved")).toBeVisible();
  await expect(form).toBeHidden();
  await expect(teacher.getByRole("link", { name: title })).toBeVisible();
});
