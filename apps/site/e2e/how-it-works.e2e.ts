import { expect, test } from "@playwright/test";

const tour = "/how-it-works/";
const demo = "https://school-os-demo.ayoub-abedrabbo.workers.dev/";
const stops = [
  ["Announcements", "principal", "?as=staff-principal"],
  ["Attendance", "teacher", "classes/section-36/attendance?as=staff-math"],
  ["Class work", "student", "work/section-36-item-8?as=student-demo-7"],
  ["Staff Hub", "teacher", "staff-hub?topic=demo-tests-six&as=staff-math"],
  ["Lunch", "principal", "lunch/manage?as=staff-principal"],
  ["Grading", "teacher", "classes/section-36/assignments/section-36-item-8?as=staff-math"],
  ["At home", "parent", "work/section-36-item-8?student=student-demo-7&as=guardian-demo-1"],
] as const;

test("a principal can walk the whole day by keyboard and return from each demo", async ({
  page,
}) => {
  // Keep CI independent of the public demo.
  await page.route(`${demo}**`, (route) => route.fulfill({ body: "Demo" }));
  await page.goto(tour);
  const main = page.getByRole("main");
  await main.getByRole("link", { name: /7:30 am Announcements/ }).focus();
  await page.keyboard.press("Enter");

  for (const [index, [, role, path]] of stops.entries()) {
    const stop = main.getByRole("article");
    await expect(stop).toBeFocused();
    await expect(stop).toContainText(`Stop ${index + 1} of 7`);
    await page.keyboard.press("Tab");
    const open = stop.getByRole("link", { name: `Try as a ${role}` });
    await expect(open).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(demo + path);
    await page.goBack();
    await expect(stop).toContainText(`Stop ${index + 1} of 7`);
    await open.focus();
    await page.keyboard.press("Tab");
    await expect(stop.getByRole("link", { name: /Next|Back to the morning/ })).toBeFocused();
    await page.keyboard.press("Enter");
  }

  await expect(main.getByRole("article")).toContainText("Stop 1 of 7");
});

test.describe("on a phone without scripts", () => {
  test.use({ javaScriptEnabled: false, hasTouch: true, viewport: { width: 320, height: 640 } });

  test("the timetable jumps to any stop and keeps its demo link", async ({ page }) => {
    await page.goto(tour);
    const main = page.getByRole("main");
    for (const [label, role, path] of stops) {
      await main
        .getByRole("listitem")
        .getByRole("link", { name: new RegExp(`[ap]m ${label}$`) })
        .tap();
      const stop = main.getByRole("article");
      await expect(stop.getByRole("heading")).toBeVisible();
      await expect(stop.getByRole("link", { name: `Try as a ${role}` })).toHaveAttribute(
        "href",
        demo + path,
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    }
  });
});
