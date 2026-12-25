import { expect, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// Two people who may change one class's work write one quiz at once (issue 983): the later save is
// told, and its writer chooses whose questions stay.
test.describe.configure({ timeout: 120_000 });

test("two staff write one quiz: the older builder is told, loads theirs, and later saves its own", async ({
  as,
}) => {
  const title = `Journey: two builders ${crypto.randomUUID().slice(0, 8)}`;
  const teacher = await as("staff-math", { refused: 400 });
  const principal = await as("staff-principal", { refused: 400 });
  const question = (page: Page) => page.getByLabel("Question", { exact: true });
  const save = (page: Page) => page.getByRole("button", { name: "Save questions" });
  // A new quiz starts with one multiple-choice question, its first option marked right.
  const write = async (page: Page, text: string) => {
    await question(page).fill(text);
    await page.getByRole("textbox", { name: "Option 1" }).fill("Yes");
    await page.getByRole("textbox", { name: "Option 2" }).fill("No");
  };
  const told = teacher.getByRole("group", { name: /This changed after you opened it/ });

  await open(teacher, "/classes/section-49/assignments");
  await teacher.getByRole("button", { name: "New assignment" }).click();
  const form = teacher.getByRole("dialog", { name: "New assignment" });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Due").fill("2026-12-11T15:00");
  await form.getByLabel("How students turn it in").click();
  await teacher.getByRole("option", { name: "A quiz taken here" }).click();
  await form.getByRole("button", { name: "Save assignment" }).click();
  await teacher.getByRole("main").getByRole("link", { name: title }).click();
  await teacher.getByRole("main").getByRole("link", { name: "Questions" }).click();
  await expect(question(teacher)).toBeVisible();
  const path = new URL(teacher.url()).pathname;

  // The principal opens the same empty builder, and saves first.
  await open(principal, path);
  await write(principal, "The principal's question");
  await save(principal).click();
  await expect(toast(principal, "Questions saved")).toBeVisible();

  await write(teacher, "The teacher's question");
  await save(teacher).press("Enter");
  await expect(told).toBeFocused();
  await expect(save(teacher)).toBeDisabled();
  await expect(question(teacher)).toHaveValue("The teacher's question");

  await told.getByRole("button", { name: "Drop mine and load the other version" }).click();
  await expect(told).toHaveCount(0);
  await expect(question(teacher)).toHaveValue("The principal's question");
  await question(teacher).fill("Theirs, then fixed by the teacher");
  await save(teacher).click();
  await expect(toast(teacher, "Questions saved").first()).toBeVisible();

  // The principal's builder is the older one now; the teacher writes again, and saves theirs over it.
  await question(principal).fill("The principal again");
  await save(principal).click();
  const theirs = principal.getByRole("group", { name: /This changed after you opened it/ });
  await expect(theirs).toContainText("attempts already handed in keep the questions and scores");
  await theirs.getByRole("button", { name: "Save mine in place of the other version" }).click();
  await expect(theirs).toHaveCount(0);
  await open(teacher, path);
  await expect(question(teacher)).toHaveValue("The principal again");
});
