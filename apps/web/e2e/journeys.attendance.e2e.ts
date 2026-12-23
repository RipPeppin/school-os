import { randomInt } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// Staff never mark their own child (#119), and the rest of the class still gets saved (#804). The
// 4th grade teacher's daughter Sofia is in their Math 4 class, which no other journey looks at.
test.describe.configure({ timeout: 90_000 });

test("a teacher saves the register but not their own child's mark, which the office sets", async ({
  as,
}) => {
  const register = "/classes/section-21/attendance";

  const teacher = await as("staff-homeroom-4");
  await open(teacher, register);
  const main = teacher.getByRole("main");
  const own = main.getByRole("listitem").filter({ hasText: "Sofia Zaman" });
  await expect(own).toContainText("The office marks this child.");
  await expect(own.getByRole("button")).toHaveCount(0);
  await main.getByRole("button", { name: "Save: everyone present" }).click();
  await expect(toast(teacher, "Attendance saved")).toBeVisible();
  await open(teacher, register);
  await expect(main.getByText("Already taken today.")).toBeVisible();

  const office = await as("staff-office");
  await open(office, "/");
  const home = office.getByRole("main");
  await expect(home.getByRole("heading", { name: "Still needs a mark" })).toBeVisible();
  await expect(home.getByText("Everyone is here today.")).toHaveCount(0);
  await home.getByRole("link", { name: /^Mark ?: Sofia Zaman$/ }).click();
  const sofia = office.getByRole("group", { name: "Sofia Zaman" });
  await expect(office.getByText("Not marked yet. Check, then save.")).toBeVisible();
  await sofia.getByRole("button", { name: "Late" }).click();
  await office.getByRole("button", { name: "Save: 1 not present" }).click();
  await expect(toast(office, "Attendance saved")).toBeVisible();

  await open(office, "/");
  await expect(home.getByRole("heading", { name: "Today's absences" })).toBeVisible();
  // The list itself may stay for a child in a group, from the journey below.
  await expect(home.getByRole("link", { name: /^Mark ?: Sofia Zaman$/ })).toHaveCount(0);
});

// Issue 815. Sofia's sister Layla is in no other journey, and the group is this test's own.
test("the office marks a child in a group only their own parent runs", async ({ as }) => {
  const group = `Journey ${randomInt(100_000, 1_000_000)}: robotics`;
  const principal = await as("staff-principal");
  await open(principal, "/groups");
  const allow = principal.getByRole("checkbox", { name: "Groups can take attendance" });
  if (!(await allow.isChecked())) await allow.click();
  await expect(allow).toBeChecked();
  await principal.getByRole("button", { name: "New group", exact: true }).click();
  const form = principal.getByRole("dialog", { name: "New group", exact: true });
  await form.getByLabel("Name", { exact: true }).fill(group);
  await form.getByRole("radio", { name: "Activity", exact: true }).check();
  await form.getByLabel("Owner").selectOption({ label: "Daniel Toure" });
  for (const name of ["Layla Zaman", "Sara Bakr"]) {
    await form.getByRole("searchbox", { name: "Find: Students" }).fill(name);
    await form.getByRole("checkbox", { name: new RegExp(`^${name}`) }).check();
  }
  await form.getByRole("button", { name: "Save group" }).click();
  await expect(toast(principal, `${group} saved`)).toBeVisible();

  // Her father, who runs it, turns attendance on and saves everyone else.
  const row = (page: Page, name: string) =>
    page.getByRole("main").getByRole("listitem").filter({ hasText: name });
  const father = await as("staff-homeroom-4");
  await open(father, "/groups");
  await father.getByRole("checkbox", { name: `Take attendance in ${group}` }).click();
  await father.getByRole("link", { name: `Take attendance: ${group}` }).click();
  await expect(row(father, "Layla Zaman")).toContainText(
    "Your child. The office marks this child.",
  );
  await expect(row(father, "Layla Zaman").getByRole("button")).toHaveCount(0);
  await row(father, "Sara Bakr").getByRole("button", { name: "Absent" }).click();
  await father.getByRole("button", { name: "Save: 1 not present" }).click();
  await expect(toast(father, "Attendance saved")).toBeVisible();
  const register = new URL(father.url()).pathname;

  // The office finds Layla on Home and marks her. Nobody else in the group is listed.
  const office = await as("staff-office");
  await open(office, "/");
  const waiting = row(office, "Layla Zaman").filter({ hasText: group });
  await waiting.getByRole("link", { name: /^Mark ?: Layla Zaman$/ }).click();
  await expect(office.getByRole("heading", { name: `Attendance: ${group}` })).toBeVisible();
  await expect(office.getByText("Other students aren't listed.")).toBeVisible();
  await expect(row(office, "Sara Bakr")).toHaveCount(0);
  await row(office, "Layla Zaman").getByRole("button", { name: "Absent" }).click();
  await office.getByRole("button", { name: "Save: 1 not present" }).click();
  await expect(toast(office, "Attendance saved")).toBeVisible();
  await open(office, "/");
  await expect(office.getByRole("heading", { name: "Today's absences" })).toBeVisible();
  await expect(waiting).toHaveCount(0);

  // On an Arabic phone, the office corrects it from Groups.
  const phone = await as("staff-office", { phone: true, language: "ar" });
  await open(phone, "/groups");
  await phone.getByRole("link", { name: `أخذ الحضور: ${group}` }).tap();
  await expect(phone.getByText("ولا يظهر هنا الطلاب الآخرون.")).toBeVisible();
  await phone.getByRole("main").getByRole("button", { name: "متأخر", exact: true }).tap();
  await phone.getByRole("button", { name: "حفظ: طالب واحد غير حاضر" }).tap();
  await expect(toast(phone, "تم حفظ الحضور")).toBeVisible();

  // Her father sees the result, and still can't change it.
  await open(father, register);
  await expect(row(father, "Layla Zaman")).toContainText("Late");
  await expect(row(father, "Layla Zaman")).toContainText("The office marks this child.");
  await expect(row(father, "Layla Zaman").getByRole("button")).toHaveCount(0);

  // Someone else runs it too: the office is turned away, and that person marks her.
  await principal.getByRole("button", { name: `Edit ${group}` }).click();
  const edit = principal.getByRole("dialog", { name: `Edit ${group}` });
  await edit.getByRole("checkbox", { name: /^Hana Saleh/ }).check();
  await edit.getByRole("button", { name: "Save group" }).click();
  await expect(edit).toHaveCount(0);
  await open(office, register);
  await expect(office.getByText("You don't have permission to do that.")).toBeVisible();
  await expect(office.getByRole("main")).not.toContainText("Layla");
  const hana = await as("staff-homeroom-0");
  await open(hana, register);
  const late = row(hana, "Layla Zaman").getByRole("button", { name: "Late" });
  await expect(late).toHaveAttribute("aria-pressed", "true");
  await open(father, register);
  await expect(row(father, "Layla Zaman")).toContainText("Someone else who runs this group");

  await principal.getByRole("button", { name: `Edit ${group}` }).click();
  await edit.getByRole("button", { name: "Delete group" }).click();
  await expect(toast(principal, `${group} deleted`)).toBeVisible();
});

test("a fresh school shows today's absence to the office and the parent, with real counts", async ({
  as,
}) => {
  const parent = await as("guardian-demo-1");
  await open(parent, "/?student=student-demo-k5");
  const main = parent.getByRole("main");
  const alert = main.getByText(/was marked absent today$/);
  await expect(alert).toBeVisible();
  const name = (await alert.textContent())?.replace(" was marked absent today", "") ?? "";
  await expect(main.locator("dl > div").filter({ hasText: "Present" })).toHaveText(
    /^Present[1-9]\d*$/,
  );

  const office = await as("staff-office");
  await open(office, "/");
  const absences = office.getByRole("region", { name: "Today's absences" });
  await expect(absences.getByText(/\d+ away today/)).toBeVisible();
  await expect(absences.getByRole("listitem").filter({ hasText: name })).toBeVisible();
  await expect(absences.getByText("Everyone is here today.")).toHaveCount(0);
});
