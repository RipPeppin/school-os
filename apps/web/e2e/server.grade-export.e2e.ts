import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";
import { signIn } from "./sign-in.ts";

// The grade file handed to School Pro holds the quarter they picked (issue 367), on the real
// stack (the `server` project in playwright.config.ts).
// Quarter 1 is closed, so only the people the school picks add work and scores there (issue 893).
const PRINCIPAL = "staff-principal";
const SECTION = "section-36"; // Math 7
const STUDENT = "student-demo-7";
const STUDENT_NAME = "Abdur-Rahman Haddad-Al-Rashidi";
const TITLE = "Quarter 1 number line check";

test("the grade CSV holds the chosen quarter's work and nothing from the quarter before", async ({
  page,
}) => {
  await signIn(page, PRINCIPAL);

  // All seeded work is in Quarter 2, the school's current quarter, so give Quarter 1 a column.
  await page.goto(`/classes/${SECTION}/assignments`);
  await page.getByRole("button", { name: "New assignment" }).click();
  const form = page.getByRole("dialog", { name: "New assignment" });
  await form.getByLabel("Title").fill(TITLE);
  await form.getByLabel("Due").fill("2026-09-16T15:00");
  await form.getByLabel("Points").fill("20");
  await form.getByRole("button", { name: "Save assignment" }).click();
  // The toast and the screen-reader announcer both show it; match the toast only.
  await expect(
    page.getByRole("region", { name: "Notifications" }).getByText("Assignment saved"),
  ).toBeVisible();

  // The gradebook opens on Quarter 2, with its own columns after Student, Average and Final grade.
  await page.goto(`/classes/${SECTION}/grades`);
  const quarter = page.getByRole("combobox", { name: "Grading period" });
  const columns = page.getByRole("columnheader");
  await expect(quarter).toHaveText("Quarter 2");
  await expect(columns.nth(3)).toBeVisible();
  await expect(columns.filter({ hasText: TITLE })).toHaveCount(0);

  await quarter.click();
  await page.getByRole("option", { name: "Quarter 1" }).click();
  await expect(columns).toHaveCount(4);
  await expect(columns.nth(3)).toContainText(TITLE);
  const score = page.getByRole("textbox", { name: `${STUDENT_NAME}, ${TITLE}` });
  await score.fill("17");
  await score.press("Enter");
  // The average comes from the server, so the score is saved.
  await expect(page.getByRole("row").filter({ has: score })).toContainText("85%");
  const roster = await page.getByRole("rowheader").allTextContents();

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download grades (CSV)" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("grades-Math 7-Quarter 1.csv");

  // Every cell is quoted, and none of these names or titles holds a quote.
  const file = await readFile(await download.path(), "utf8");
  // A byte-order mark first, so Excel reads the file as UTF-8.
  expect(file.startsWith("\uFEFF")).toBe(true);
  const [header, ...rows] = file
    .slice(1)
    .split("\r\n")
    .map((line) => line.slice(1, -1).split('","'));
  // The whole file is compared, so a column or score left over from Quarter 2 fails here.
  expect(header).toEqual([
    "student_id",
    "family_name",
    "given_name",
    `${TITLE} (20)`,
    "percent",
    "letter",
  ]);
  expect(rows.map(([, family, given, ...grades]) => [`${given} ${family}`, ...grades])).toEqual(
    roster.map((name) => (name === STUDENT_NAME ? [name, "17", "85", "B"] : [name, "", "", ""])),
  );
  expect(rows.find(([id]) => id === STUDENT)).toContain("17");
});
