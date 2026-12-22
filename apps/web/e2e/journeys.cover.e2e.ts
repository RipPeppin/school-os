import { expect, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// Cover for an absent teacher (issues 595, 732). Each test covers with a teacher and a class that no
// other test looks at, and takes its cover back at the end. The fake school's today is Dec 9.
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

/** The Cover page's entries for a class. */
const entriesFor = (office: Page, course: string) =>
  office.getByRole("main").getByRole("listitem").filter({ hasText: course });

/** Takes back the class's cover for `days` by keyboard; focus ends on the result, which it returns. */
async function takeBack(office: Page, course: string, days: string) {
  const entries = entriesFor(office, course);
  const count = await entries.count();
  await entries
    .filter({ hasText: days })
    .getByRole("button", { name: /^Take cover back: / })
    .press("Enter");
  const dialog = office.getByRole("dialog", { name: `Take back cover for ${course}?` });
  await dialog.getByRole("button", { name: "Take cover back" }).press("Enter");
  await expect(dialog).toBeHidden();
  await expect(entries).toHaveCount(count - 1);
  const result = office.getByText(/^Done\. .+ is taken back\./);
  await expect(result).toBeFocused();
  return result;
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

  // The office sees today's and tomorrow's cover, not the one that ended, and what was typed stays.
  const entries = entriesFor(office, course);
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText("Grace Okafor, on Wed, Dec 9");
  await expect(entries.first()).toContainText("Arranged by");
  await expect(entries.last()).toContainText("Grace Okafor, from Thu, Dec 10 to Fri, Dec 11");
  await office.getByLabel("Last day").fill("2026-12-18");

  // Changing her mind keeps the cover and puts the keyboard back on the button.
  const button = entries.first().getByRole("button", { name: /^Take cover back: / });
  await button.press("Enter");
  const dialog = office.getByRole("dialog", { name: `Take back cover for ${course}?` });
  await expect(dialog).toContainText("It stays until you take it back too.");
  await dialog.getByRole("button", { name: "Keep cover" }).press("Enter");
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
  await expect(entries).toHaveCount(2);

  // The substitute has the register open when the office takes today's cover back.
  await open(substitute, `${classPath}/attendance`);
  await expect(late).toHaveAttribute("aria-pressed", "true");
  const result = await takeBack(office, course, "on Wed, Dec 9");
  await expect(result).toContainText("from Thu, Dec 10 to Fri, Dec 11. It stays until");
  await expect(office.getByLabel("Last day")).toHaveValue("2026-12-18");
  await main.getByRole("button", { name: /^Save: / }).click();
  await expect(toast(substitute, /^Attendance wasn't saved/)).toBeVisible();
  await expect(main.getByRole("heading", { name: "Class not found" })).toBeVisible();
  await expect(main.getByRole("group")).toHaveCount(0);
  await expectRefused();

  // The register she saved stays.
  await open(office, `${classPath}/attendance`);
  await expect(
    office.getByRole("main").getByRole("group").first().getByRole("button", { name: "Late" }),
  ).toHaveAttribute("aria-pressed", "true");

  // Then cover for the later days, which leaves none for this class.
  await open(office, "/cover");
  await takeBack(office, course, "from Thu, Dec 10 to Fri, Dec 11");
  await open(office, "/cover");
  await expect(office.getByRole("heading", { name: "Cover now and coming up" })).toBeVisible();
  await expect(entries).toHaveCount(0);

  // The principal's log says who had cover, and when, after it is gone.
  const principal = await as("staff-principal");
  await open(principal, "/permissions");
  const log = principal.getByRole("region", { name: "Recent changes" }).getByRole("listitem");
  for (const said of [
    `gave Grace Okafor cover for ${course} on Wed, Dec 9`,
    `took back Grace Okafor's cover for ${course} on Wed, Dec 9`,
    `took back Grace Okafor's cover for ${course} from Thu, Dec 10 to Fri, Dec 11`,
  ])
    await expect(log.filter({ hasText: said })).not.toHaveCount(0);
});

test("two people take back the same cover: the second is told nothing changed", async ({ as }) => {
  const course = "Arabic 8";
  const office = await as("staff-office");
  const principal = await as("staff-principal");
  await open(office, "/cover");
  await grantCover(office, course, "Grace Okafor", ["2026-12-16", "2026-12-16"]);
  await expect(entriesFor(office, course)).toHaveCount(1);
  await open(principal, "/cover");
  await expect(entriesFor(principal, course)).toHaveCount(1);

  // The office double-clicks on a slow line: one request, and the dialog waits for its answer.
  let requests = 0;
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await office.route("**/rpc/core/takeCoverBack", async (route) => {
    requests += 1;
    await answered;
    await route.continue();
  });
  await entriesFor(office, course).getByRole("button").click();
  const dialog = office.getByRole("dialog");
  await dialog.getByRole("button", { name: "Take cover back" }).dblclick();
  await expect(dialog.getByRole("button", { name: "Keep cover" })).toBeDisabled();
  await office.keyboard.press("Escape");
  await office.mouse.click(5, 5);
  await office.waitForTimeout(500);
  await expect(dialog).toBeVisible();
  answer();
  await expect(dialog).toBeHidden();
  await expect(office.getByText(/^Done\. .+ is taken back\./)).toBeFocused();
  await expect(entriesFor(office, course)).toHaveCount(0);
  expect(requests).toBe(1);

  await entriesFor(principal, course).getByRole("button").click();
  await principal.getByRole("dialog").getByRole("button", { name: "Take cover back" }).click();
  await expect(principal.getByText(/^Nothing changed: this cover had already ended/)).toBeFocused();
  await expect(entriesFor(principal, course)).toHaveCount(0);
});

test("a register taken offline is refused once cover is taken back, and the class closes", async ({
  as,
}) => {
  const course = "Islamic Studies 8";
  const office = await as("staff-office");
  const substitute = await as("staff-homeroom-1"); // Grace Okafor
  const main = substitute.getByRole("main");
  await open(office, "/cover");
  await grantCover(office, course, "Grace Okafor", ["2026-12-08", "2026-12-09"]);
  await expect(entriesFor(office, course)).toHaveCount(1);

  // She opens the class list, then takes the register without a connection.
  await open(substitute, "/classes");
  await main.getByRole("link", { name: course, exact: true }).click();
  const tabs = main.getByRole("navigation", { name: `${course} pages` });
  await tabs.getByRole("link", { name: "People" }).click();
  const student = main.getByRole("listitem").first();
  await expect(student).toBeVisible();
  const people = new URL(substitute.url()).pathname;
  await tabs.getByRole("link", { name: "Attendance" }).click();
  await expect(main.getByRole("button", { name: /^Save: / })).toBeVisible();
  const name = await main.getByRole("group").first().getAttribute("aria-labelledby");
  const studentName = await main.locator(`[id="${name}"]`).innerText();
  await substitute.context().setOffline(true);
  await main.getByRole("button", { name: /^Save: / }).click();
  await expect(toast(substitute, /^Saved on this device/)).toBeVisible();

  await takeBack(office, course, "from Tue, Dec 8 to Wed, Dec 9");
  await substitute.context().setOffline(false);

  // Without a reload: the refusal is said, and the class, its people and its register are gone.
  await expect(substitute.getByText("Some changes were not saved")).toBeVisible();
  await expect(main.getByRole("heading", { name: "Class not found" })).toBeVisible();
  await substitute.goBack();
  await expect(substitute).toHaveURL(new RegExp(`${people}$`));
  await expect(main.getByRole("heading", { name: "Class not found" })).toBeVisible();
  await expect(main.getByText(studentName)).toHaveCount(0);
  await substitute.getByRole("link", { name: "Classes", exact: true }).first().click();
  await expect(main.getByRole("link", { name: "Math 1", exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: course, exact: true })).toHaveCount(0);
});

test("a class page refused after cover is taken back closes the pages opened before it", async ({
  as,
}) => {
  const course = "Social Studies 8";
  const office = await as("staff-office");
  const substitute = await as("staff-homeroom-1"); // Grace Okafor
  const main = substitute.getByRole("main");
  await open(office, "/cover");
  await grantCover(office, course, "Grace Okafor", ["2026-12-09", "2026-12-09"]);
  await expect(entriesFor(office, course)).toHaveCount(1);

  // Not through Classes, which loads every class's register.
  await open(substitute, "/classes/section-45/people");
  const tabs = main.getByRole("navigation", { name: `${course} pages` });
  await expect(main.getByRole("row", { name: "Yilmaz Noor" })).toBeVisible();
  const people = substitute.url();
  await takeBack(office, course, "on Wed, Dec 9");

  // The refusal is the first answer about her register.
  await tabs.getByRole("link", { name: "Attendance" }).click();
  const closed = main.getByRole("heading", { name: "Class not found" });
  await expect(closed).toBeVisible();
  await substitute.goBack();
  await expect(substitute).toHaveURL(people);
  await expect(closed).toBeVisible();
  await expect(main.getByRole("row", { name: "Yilmaz Noor" })).toHaveCount(0);
});

test("a register another tab sends and has refused closes the class in this tab too", async ({
  as,
}) => {
  const course = "English 7";
  const office = await as("staff-office");
  const first = await as("staff-homeroom-1"); // Grace Okafor
  const main = first.getByRole("main");
  await open(office, "/cover");
  await grantCover(office, course, "Grace Okafor", ["2026-12-09", "2026-12-09"]);
  await expect(entriesFor(office, course)).toHaveCount(1);

  await open(first, "/classes/section-38/attendance");
  const save = main.getByRole("button", { name: /^Save: / });
  await expect(save).toBeVisible();
  const second = await first.context().newPage();
  await open(second, "/classes");
  // This tab's connection never returns, so the other tab is the one that sends.
  await first.route("**/rpc/attendance/take", (route) => route.abort("internetdisconnected"));
  await first.context().setOffline(true);
  await main.getByRole("button", { name: "Late" }).first().click();
  await save.click();
  await expect(toast(first, /^Saved on this device/)).toBeVisible();
  await takeBack(office, course, "on Wed, Dec 9");
  await first.context().setOffline(false);

  await expect(first.getByText("Some changes were not saved")).toBeVisible();
  await expect(main.getByRole("heading", { name: "Class not found" })).toBeVisible();
  await expect(save).toHaveCount(0);
  await expect(main.getByRole("group")).toHaveCount(0);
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
  await main
    .getByRole("navigation", { name: `صفحات ${course}` })
    .getByRole("link", { name: "الحضور", exact: true })
    .click();
  await expect(main.getByRole("heading", { name: "حضور اليوم" })).toBeVisible();
  await expect(main.getByRole("button", { name: "حفظ: الجميع حاضرون" })).toBeVisible();

  // The office takes it back on the phone; the register that is already open is refused.
  const entry = entriesFor(office, course);
  await entry.getByRole("button", { name: /^سحب التغطية: / }).click();
  await office
    .getByRole("dialog", { name: `أتريد سحب تغطية ${course}؟` })
    .getByRole("button", { name: "سحب التغطية" })
    .click();
  await expect(office.getByText(/^تم\. سُحبت تغطية .+ من James Whitaker/)).toBeFocused();
  await expect(entry).toHaveCount(0);
  await main.getByRole("button", { name: "حفظ: الجميع حاضرون" }).click();
  await expect(main.getByRole("heading", { name: "الفصل غير موجود" })).toBeVisible();
});
