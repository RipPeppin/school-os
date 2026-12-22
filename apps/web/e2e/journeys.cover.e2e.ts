import { expect, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// Cover for an absent teacher (issue 595). The app has no way to take a grant back, so each test
// covers with a teacher and a class that no other test looks at. The fake school's today is Dec 9.
test.describe.configure({ timeout: 90_000 });

/** The office gives `substitute` the class for some days on the open Cover screen. */
async function grantCover(
  office: Page,
  course: string,
  substitute: string,
  days: [string, string],
) {
  await office.getByRole("combobox", { name: "Class" }).click();
  await office.getByRole("option", { name: new RegExp(`^${course}, room `) }).click();
  await office.getByRole("combobox", { name: "Substitute" }).click();
  await office.getByRole("option", { name: substitute }).click();
  await office.getByLabel("First day").fill(days[0]);
  await office.getByLabel("Last day").fill(days[1]);
  await office.getByRole("button", { name: "Grant cover" }).click();
}

test("the office covers a class: the substitute takes its register that day only, and nothing else", async ({
  as,
}) => {
  const course = "English 11–12";
  const classPath = "/classes/section-54";
  const office = await as("staff-office");
  const substitute = await as("staff-homeroom-1"); // Grace Okafor, teaches 1st grade
  const main = substitute.getByRole("main");
  const covered = main.getByRole("link", { name: course, exact: true });
  const expectRefused = async () => {
    await open(substitute, "/classes");
    await expect(main.getByRole("link", { name: "Math 1", exact: true })).toBeVisible();
    await expect(covered).toHaveCount(0);
    await open(substitute, `${classPath}/attendance`);
    await expect(main.getByRole("heading", { name: "Class not found" })).toBeVisible();
    await expect(main.getByRole("group")).toHaveCount(0);
  };

  // A teacher can't arrange cover, and starts without the class.
  await open(substitute, "/cover");
  await expect(
    main.getByText("Only the principal and office staff can arrange cover."),
  ).toBeVisible();
  await expect(main.getByRole("combobox")).toHaveCount(0);
  await expectRefused();

  await open(office, "/cover");
  // Cover that ended yesterday, or starts tomorrow, opens nothing today.
  for (const [days, said] of [
    [["2026-12-07", "2026-12-08"], "from Mon, Dec 7 to Tue, Dec 8"],
    [["2026-12-10", "2026-12-11"], "from Thu, Dec 10 to Fri, Dec 11"],
  ] satisfies [[string, string], string][]) {
    await grantCover(office, course, "Grace Okafor", days);
    await expect(office.getByText(`Done. Grace Okafor can take ${course} ${said}.`)).toBeVisible();
    await expectRefused();
  }

  // Days in the wrong order can't be saved.
  await office.getByLabel("Last day").fill("2026-12-09");
  await expect(office.getByText("The last day can't be before the first day.")).toBeVisible();
  await expect(office.getByRole("button", { name: "Grant cover" })).toBeDisabled();

  await grantCover(office, course, "Grace Okafor", ["2026-12-09", "2026-12-09"]);
  await expect(
    office.getByText(`Done. Grace Okafor can take ${course} from Wed, Dec 9 to Wed, Dec 9.`),
  ).toBeVisible();

  // Today: the class is on Grace's list, marked as cover, with a register and no gradebook.
  await open(substitute, "/classes");
  const row = main
    .getByRole("listitem")
    .filter({ has: substitute.getByRole("link", { name: course, exact: true }) });
  await expect(row.getByText("Cover", { exact: true })).toBeVisible();
  await expect(row.getByRole("link", { name: "Gradebook" })).toHaveCount(0);
  await covered.click();
  const tabs = main.getByRole("navigation", { name: `${course} pages` });
  await expect(tabs.getByRole("link")).toHaveText(["Attendance", "People"]);

  // She marks one student late, and it is still there from the server.
  await tabs.getByRole("link", { name: "Attendance" }).click();
  const late = main.getByRole("group").first().getByRole("button", { name: "Late" });
  await late.click();
  await main.getByRole("button", { name: "Save: 1 not present" }).click();
  await expect(toast(substitute, "Attendance saved")).toBeVisible();
  await open(substitute, `${classPath}/attendance`);
  await expect(main.getByText(/^Already taken today\./)).toBeVisible();
  await expect(late).toHaveAttribute("aria-pressed", "true");

  // The gradebook stays closed, and so does the teacher's other class.
  await open(substitute, `${classPath}/grades`);
  await expect(main.getByText("Your role doesn't include this part of the class.")).toBeVisible();
  await open(substitute, "/classes/section-53/attendance");
  await expect(main.getByRole("heading", { name: "Class not found" })).toBeVisible();
});

test("on Arabic phones the office gives cover for today and the substitute opens the register", async ({
  as,
}) => {
  const course = "Qur'an 9–12";
  const office = await as("staff-office", { phone: true, language: "ar" });
  const substitute = await as("staff-social", { phone: true, language: "ar" }); // James Whitaker
  const main = substitute.getByRole("main");
  const covered = main.getByRole("link", { name: course, exact: true });
  await open(substitute, "/classes");
  await expect(main.getByRole("heading", { name: "فصولك" })).toBeVisible();
  await expect(covered).toHaveCount(0);

  await open(office, "/cover");
  await office.getByRole("combobox", { name: "الصف" }).click();
  await office.getByRole("option", { name: new RegExp(`^${course}، غرفة `) }).click();
  await office.getByRole("combobox", { name: "المعلم البديل" }).click();
  await office.getByRole("option", { name: "James Whitaker" }).click();
  await office.getByRole("button", { name: "منح التغطية" }).click();
  await expect(office.getByText(/^تم\. يمكن لـ James Whitaker تدريس/)).toBeVisible();

  await open(substitute, "/classes");
  await expect(
    main
      .getByRole("listitem")
      .filter({ has: substitute.getByRole("link", { name: course, exact: true }) })
      .getByText("تغطية", { exact: true }),
  ).toBeVisible();
  await covered.click();
  await main.getByRole("link", { name: "الحضور", exact: true }).click();
  await expect(main.getByRole("heading", { name: "حضور اليوم" })).toBeVisible();
  await expect(main.getByRole("button", { name: "حفظ: الجميع حاضرون" })).toBeVisible();
});
