import { expect, type Locator, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// Teacher Home (issue 766). The server's clock starts at 10:00 on Wednesday, December 9, when Sara's
// Math 8 is on. No other journey takes Math 8's register or opens what this one opens.
test.describe.configure({ timeout: 120_000 });

const needs = (page: Page) => page.getByRole("region", { name: "Needs you" });
const countdown = (page: Page) => page.getByRole("region", { name: "Math 8" });

/** Shows the rows behind "Show all", if more wait than fit, until `row` is there. */
async function showAll(page: Page, row: Locator) {
  const more = needs(page).getByRole("button", { name: /^Show all/ });
  await expect(row.or(more).first()).toBeVisible();
  if (await more.isVisible()) await more.click();
}

test("a teacher takes attendance from Home and opens exactly what waits for them", async ({
  as,
}) => {
  const page = await as("staff-math");
  await open(page, "/");

  // The class that is on now, how long is left, and the clock can be put away for good.
  await expect(countdown(page).getByText("Now", { exact: true })).toBeVisible();
  await expect(countdown(page).getByText(/^\d+ minutes left$/)).toBeAttached();
  await countdown(page).getByRole("button", { name: "Hide clock" }).click();
  await open(page, "/");
  await expect(countdown(page).getByText(/minutes left/)).toHaveCount(0);
  await countdown(page).getByRole("button", { name: "Show clock" }).click();
  await expect(countdown(page).getByText(/minutes left/)).toBeAttached();

  // The page's one main button. Saved, it settles into a quiet line with "Change".
  await page.getByRole("link", { name: "Take attendance: Math 8" }).click();
  await page.getByRole("button", { name: "Save: everyone present" }).click();
  await expect(toast(page, "Attendance saved")).toBeVisible();
  await open(page, "/");
  await expect(countdown(page).getByText("Attendance taken")).toBeVisible();
  await expect(countdown(page).getByRole("link", { name: "Change: Math 8" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Take attendance: Math 8" })).toHaveCount(0);
  await expect(needs(page).getByRole("link", { name: /Math 8: attendance/ })).toHaveCount(0);
  // An earlier class that still misses its register is a row that opens it. Sara took hers already.
  await expect(needs(page).getByRole("link", { name: /attendance not taken/ })).toHaveCount(0);
  const colleague = await as("staff-english");
  await open(colleague, "/");
  await needs(colleague)
    .getByRole("link", { name: /^English 6: attendance not taken/ })
    .click();
  await expect(colleague).toHaveURL(/\/classes\/section-32\/attendance$/);

  // A family's row says who wrote, and opens that conversation.
  await open(page, "/");
  const family = needs(page)
    .getByRole("link", { name: / · Parent/ })
    .first();
  const words = (await family.locator("bdi").textContent()) ?? "";
  await family.click();
  await expect(page).toHaveURL(/\/inbox\?c=/);
  await expect(page.getByRole("article").getByText(words)).toBeVisible();

  // A Staff Hub mention opens that message.
  await open(page, "/");
  const mention = needs(page).getByRole("link", {
    name: /^Imran Siddiqui · Staff Hub.*does Wednesday the 16th work/,
  });
  await showAll(page, mention);
  await mention.click();
  await expect(page).toHaveURL(/\/staff-hub\?topic=demo-tests-six&message=/);
  await expect(
    page.getByRole("main").getByText("does Wednesday the 16th work for math?").first(),
  ).toBeVisible();

  // Grading is one line that opens the oldest work.
  await open(page, "/");
  const grading = needs(page).getByRole("link", {
    name: /pieces of work to grade.*Linear equations/,
  });
  await showAll(page, grading);
  await grading.click();
  await expect(page.getByRole("heading", { name: "Grade: Linear equations" })).toBeVisible();
});

test("on a phone the main button stays at the bottom of the screen", async ({ as }) => {
  const page = await as("staff-science", { phone: true });
  await open(page, "/");
  const button = page.getByRole("link", { name: /^Take attendance: / });
  await expect(button).toBeInViewport();
  await page.mouse.wheel(0, 4000);
  await expect(button).toBeInViewport();
  const box = await button.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  // Just above the bottom menu (issue 840).
  const bar = await page.getByRole("navigation", { name: "Menu" }).boundingBox();
  const gap = (bar?.y ?? 0) - ((box?.y ?? 0) + (box?.height ?? 0));
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(24);
});

// Student Home (issue 770), in Science 8, which no other journey gives work to.
test("a student turns in missing work and today's work from Home, and sees only the next week", async ({
  as,
}) => {
  const teacher = await as("staff-science");
  const sectionId = "section-43"; // Science 8
  const studentId = "student-20";
  const call = async (method: string, path: string, data?: object) => {
    const answer = await teacher.request.fetch(`/api${path}`, { method, ...(data && { data }) });
    expect(answer.status(), path).toBe(200);
    return answer.json();
  };
  const { categories }: { categories: { id: string }[] } = await call(
    "GET",
    `/sections/${sectionId}/assignments`,
  );
  const setWork = async (title: string, dueAt: string, submission: string, missing = false) => {
    const { lineItem }: { lineItem: { id: string } } = await call("POST", "/assignments", {
      sectionId,
      categoryId: categories[0]?.id,
      title,
      kind: "homework",
      description: "",
      dueAt,
      pointsPossible: 10,
      submission,
      attachments: [],
    });
    if (missing)
      await call("PUT", `/assignments/${lineItem.id}/results/${studentId}`, {
        score: null,
        status: "missing",
      });
  };
  await setWork("Home: older report", "2026-12-07T15:00:00", "online", true);
  await setWork("Home: paper drawing", "2026-12-08T15:00:00", "paper", true);
  await setWork("Home: due today", "2026-12-09T15:00:00", "online");
  await setWork("Home: within the week", "2026-12-16T15:00:00", "online");
  await setWork("Home: after the week", "2026-12-17T15:00:00", "online");

  const page = await as(studentId);
  await open(page, "/");
  const row = (title: string) => needs(page).getByRole("link", { name: new RegExp(title) });
  const week = page.getByRole("region", { name: "Coming up" });

  // What is due today, then missing work, newest first. Only what can still come in here says so.
  await showAll(page, row("Home: older report"));
  const mine = needs(page).getByRole("link", { name: /Home: / });
  await expect(mine).toHaveText([/due today.*Due today/, /paper drawing/, /older report/]);
  await expect(row("Home: older report")).toContainText("Missing");
  await expect(row("Home: older report")).toContainText("You can still turn this in.");
  await expect(row("Home: paper drawing")).toContainText(
    "Ask your teacher if you can still turn this in.",
  );
  await expect(row("Home: paper drawing")).not.toContainText("You can still");

  // The next week by day, without today's work, and a way to the rest.
  await expect(week.getByRole("link", { name: /Home: within the week/ })).toBeVisible();
  await expect(week.getByRole("link", { name: /Home: (after|due today|older|paper)/ })).toHaveCount(
    0,
  );
  await expect(page.getByRole("region", { name: "Recent grades" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Announcements" })).toBeVisible();

  // Each opens the work itself, and leaves the list only once it is turned in.
  for (const title of ["Home: due today", "Home: older report"]) {
    await showAll(page, row(title));
    await row(title).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await open(page, "/");
    await showAll(page, row(title));
    await row(title).click();
    await page.getByLabel("Your answer").fill("Here it is.");
    await page.getByRole("button", { name: "Turn in" }).click();
    await expect(page.getByText(/^Turned in \w/)).toBeVisible();
    await open(page, "/");
    await showAll(page, row("Home: paper drawing"));
    await expect(row(title)).toHaveCount(0);
  }

  // The calendar holds what comes after the week.
  await week.getByRole("link", { name: "See the whole calendar" }).click();
  await expect(page).toHaveURL(/\/calendar/);

  // The same on a phone in Arabic.
  const phone = await as(studentId, { phone: true, language: "ar" });
  await open(phone, "/");
  await expect(phone.getByRole("region", { name: /^بانتظارك/ })).toContainText(
    "اسأل معلمك هل يمكنك تسليمه الآن.",
  );
  await expect(phone.getByRole("region", { name: "قريبًا" })).toContainText("Home: within the week");
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
