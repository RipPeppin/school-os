import { expect } from "@playwright/test";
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
  await home.getByRole("link", { name: /^Mark ?: Sofia Zaman · Math 4/ }).click();
  const sofia = office.getByRole("group", { name: "Sofia Zaman" });
  await expect(office.getByText("Not marked yet. Check, then save.")).toBeVisible();
  await sofia.getByRole("button", { name: "Late" }).click();
  await office.getByRole("button", { name: "Save: 1 not present" }).click();
  await expect(toast(office, "Attendance saved")).toBeVisible();

  await open(office, "/");
  await expect(home.getByRole("heading", { name: "Today's absences" })).toBeVisible();
  // The list itself may stay for a child in a group, from journeys.groups.e2e.ts.
  await expect(home.getByRole("link", { name: /^Mark ?: Sofia Zaman · Math 4/ })).toHaveCount(0);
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
