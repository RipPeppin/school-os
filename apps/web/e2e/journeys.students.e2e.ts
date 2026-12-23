import { expect } from "@playwright/test";
import { open, test } from "./people.ts";

// The office finds a student and opens their page (issue 946). Nothing is changed.
test("the office searches in English and Arabic, opens a student and comes back to the search", async ({
  as,
}) => {
  const office = await as("staff-office");
  await open(office, "/");
  await office.getByRole("link", { name: "Students", exact: true }).click();
  await expect(office.getByRole("heading", { level: 1, name: "Students" })).toBeVisible();
  const search = office.getByLabel("Find a student");
  const layla = office.getByRole("main").getByRole("link", { name: /Layla Haddad/ });
  const maryam = office.getByRole("main").getByRole("link", { name: /Maryam Haddad/ });

  // A grade chip narrows the list.
  await office.getByRole("button", { name: "Grade 2", exact: true }).click();
  await expect(maryam).toBeVisible();
  await expect(layla).toHaveCount(0);
  await office.getByRole("button", { name: "Everyone", exact: true }).click();

  // A parent's name finds their children; an Arabic name finds the child.
  await search.fill("Nadia Haddad");
  await expect(layla).toBeVisible();
  await expect(maryam).toBeVisible();
  await search.fill("عبد الرحمن");
  const son = office.getByRole("main").getByRole("link", { name: /Abdur-Rahman Haddad/ });
  await expect(son).toBeVisible();
  await expect(layla).toHaveCount(0);

  await son.click();
  await expect(office.getByRole("heading", { level: 1, name: /Abdur-Rahman/ })).toBeVisible();
  await expect(office.getByRole("list", { name: "Parents and guardians" })).toContainText("Nadia");
  await expect(office.getByRole("heading", { name: "Brothers and sisters" })).toBeVisible();
  await expect(office.getByRole("heading", { name: "Classes" })).toBeVisible();

  await office.goBack();
  await expect(search).toHaveValue("عبد الرحمن");
  await expect(son).toBeFocused();

  // Writing to the family starts with them chosen.
  await son.click();
  await office.getByRole("link", { name: "Message family" }).click();
  await expect(office.getByRole("heading", { name: "New message" })).toBeVisible();
  await expect(office.getByRole("checkbox", { name: /Abdur-Rahman/ })).toBeChecked();

  // An address naming no student says so.
  const lost = await as("staff-office", { refused: 404 });
  await open(lost, "/students/student-nobody");
  await expect(lost.getByText("Student not found.")).toBeVisible();
});

test("the office reaches Students under More on a phone, in Arabic", async ({ as }) => {
  const office = await as("staff-office", { phone: true, language: "ar" });
  await open(office, "/more");
  await office
    .getByRole("main")
    .getByRole("link", { name: /^الطلاب/ })
    .click();
  await expect(office.getByRole("heading", { level: 1, name: "الطلاب" })).toBeVisible();
});

test("a teacher and a parent have no Students entry and are refused", async ({ as }) => {
  for (const who of ["staff-math", "guardian-demo-1"]) {
    const page = await as(who);
    await open(page, "/");
    await expect(page.getByRole("link", { name: "Students", exact: true })).toHaveCount(0);
    for (const path of ["/students", "/students/student-demo-7"]) {
      await open(page, path);
      await expect(
        page.getByText("Only staff who manage people can open this page."),
      ).toBeVisible();
      await expect(page.getByRole("main")).not.toContainText("Haddad");
    }
  }
});
