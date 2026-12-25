import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import * as z from "zod";
import { open, test, toast } from "./people.ts";

// An event over Calendar (issue 819). Each test makes its own events on a February day no other
// journey uses, so none depends on what else a shared list holds.

/** A call to the server as the person `page` is signed in as, to set the scene. */
async function call(page: Page, path: string, input: object = {}): Promise<unknown> {
  const response = await page.request.post(`/rpc/${path}`, {
    headers: { origin: new URL(page.url()).origin },
    data: { json: input },
  });
  expect(response.status(), await response.text()).toBe(200);
  return z.object({ json: z.unknown() }).parse(await response.json()).json;
}
const Saved = z.object({ id: z.string() });
const shared = async (page: Page, title: string, day: string, change: object = {}) =>
  Saved.parse(
    await call(page, "calendar/saveSchoolEvent", {
      title,
      kind: "event",
      startsAt: `${day}T17:00:00`,
      endsAt: `${day}T18:00:00`,
      allDay: false,
      audience: { scope: "school" },
      ...change,
    }),
  ).id;

/** The Agenda from `day`: every event is a row there, however many share a day. */
async function agenda(page: Page, day: string) {
  await open(page, `/calendar?date=${day}`);
  await page.getByRole("button", { name: "Agenda", exact: true }).click();
}
const row = (page: Page, title: string) => page.getByRole("main").getByText(title, { exact: true });
const popup = (page: Page) => page.getByRole("dialog");

test("a parent looks at an event over the calendar and saves it to their phone", async ({ as }) => {
  const office = await as("staff-office");
  await open(office, "/calendar");
  const title = "Journey: parent concert";
  const id = await shared(office, title, "2027-02-02");

  const page = await as("guardian-demo-1", { refused: 404 });
  await agenda(page, "2027-02-02");
  await row(page, title).click();
  await expect(page).toHaveURL(new RegExp(`event=${id}&date=2027-02-02`));
  await expect(popup(page).getByRole("heading", { name: title })).toBeVisible();
  await expect(popup(page).getByText("Tuesday, February 2, 5:00 – 6:00 PM")).toBeVisible();
  await expect(popup(page).getByText("in 8 weeks")).toBeVisible();
  await expect(popup(page).getByText("Whole school")).toBeVisible();
  await expect(popup(page).getByRole("button", { name: /^(Change|Delete)/ })).toHaveCount(0);

  const download = page.waitForEvent("download");
  await popup(page).getByRole("button", { name: "Save to my phone" }).click();
  const file = await readFile(await (await download).path(), "utf8");
  expect(file).toContain(`UID:${id}@`);
  // 5 PM in New York.
  expect(file).toContain("DTSTART:20270202T220000Z");

  // Escape and Back both leave the calendar where it was, on the event that was pressed.
  await page.keyboard.press("Escape");
  await expect(popup(page)).toBeHidden();
  await expect(page).toHaveURL(/\/calendar\?date=2027-02-02$|\/calendar$/);
  await expect(page.getByRole("button", { name: new RegExp(title) })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(popup(page).getByRole("heading", { name: title })).toBeVisible();
  await page.goBack();
  await expect(popup(page)).toBeHidden();
  await expect(row(page, title)).toBeVisible();

  // A reload keeps the event over the same calendar, and the close button goes back to it.
  await row(page, title).click();
  await page.reload();
  await expect(popup(page).getByRole("heading", { name: title })).toBeVisible();
  await popup(page).getByRole("button", { name: "Close" }).click();
  await expect(row(page, title)).toBeVisible();

  // One they may not see is answered like one that isn't there.
  const theirs = z
    .array(z.object({ id: z.string() }))
    .parse(await call(page, "calendar/sections"))
    .map((s) => s.id);
  const other = z
    .array(z.object({ id: z.string() }))
    .parse(await call(office, "core/sections"))
    .find((s) => !theirs.includes(s.id))?.id;
  const hidden = await shared(office, "Journey: another class trip", "2027-02-02", {
    audience: { scope: "section", sectionId: other },
  });
  for (const unknown of [hidden, "event-never"]) {
    await page.goto(`/calendar?event=${unknown}&date=2027-02-02`);
    await expect(popup(page).getByRole("alert")).toHaveText(
      "This event isn't here. It may have been deleted, or you don't have access to it.",
    );
  }
});

test("a student changes their own event, deletes it and brings it back", async ({ as }) => {
  const page = await as("student-demo-10");
  await open(page, "/calendar");
  await call(page, "calendar/createPersonal", {
    title: "Journey: study",
    date: "2027-02-03",
    time: "16:00",
  });
  await agenda(page, "2027-02-03");
  await row(page, "Journey: study").click();
  await expect(popup(page).getByText("Only you")).toBeVisible();

  await popup(page).getByRole("button", { name: "Change" }).click();
  await expect(popup(page)).toHaveCount(1);
  await popup(page).getByLabel("Title").fill("Journey: study fractions");
  // Leaving loses nothing.
  await page.keyboard.press("Escape");
  await expect(popup(page)).toBeHidden();
  await row(page, "Journey: study").click();
  await popup(page).getByRole("button", { name: "Change" }).click();
  await expect(popup(page).getByLabel("Title")).toHaveValue("Journey: study fractions");
  await popup(page).getByRole("button", { name: "Save changes" }).click();
  await expect(
    popup(page).getByRole("heading", { name: "Journey: study fractions" }),
  ).toBeVisible();

  await popup(page).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(popup(page)).toBeHidden();
  await expect(page.getByText("Deleted “Journey: study fractions”.")).toBeVisible();
  await expect(row(page, "Journey: study fractions")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(toast(page, "“Journey: study fractions” is back.")).toBeVisible();
  await row(page, "Journey: study fractions").click();
  await expect(
    popup(page).getByRole("heading", { name: "Journey: study fractions" }),
  ).toBeVisible();
});

test("a teacher sees a test's class and what else the grade has that day", async ({ as }) => {
  const office = await as("staff-office");
  await open(office, "/calendar");
  const Sections = z.array(z.object({ id: z.string(), gradeLevel: z.number() }));
  const page = await as("staff-math");
  await open(page, "/calendar");
  const mine = Sections.parse(await call(page, "calendar/sections"))[0];
  const theirs = Sections.parse(await call(page, "calendar/otherSections")).find(
    (s) => s.gradeLevel === mine?.gradeLevel,
  );
  const exam = (title: string, sectionId: string | undefined) =>
    shared(office, title, "2027-02-04", {
      kind: "exam",
      audience: { scope: "section", sectionId },
    });
  await exam("Journey: my test", mine?.id);
  await exam("Journey: their test", theirs?.id);

  await agenda(page, "2027-02-04");
  await row(page, "Journey: my test").click();
  await expect(
    popup(page).getByRole("heading", { name: `Grade ${mine?.gradeLevel} also has this day` }),
  ).toBeVisible();
  await expect(popup(page).getByRole("listitem")).toContainText(["Journey: their test"]);
  await expect(popup(page).getByRole("button", { name: /^(Change|Delete)/ })).toHaveCount(0);
  await popup(page).getByRole("link", { name: "Open the class" }).click();
  await expect(page).toHaveURL(new RegExp(`/classes/${mine?.id}$`));
  // Back comes back to the event over the calendar.
  await page.goBack();
  await expect(popup(page).getByRole("heading", { name: "Journey: my test" })).toBeVisible();
});

test("the office changes a shared event without losing another change, and deletes it", async ({
  as,
}) => {
  const page = await as("staff-office", { refused: 400 });
  await open(page, "/calendar");
  const id = await shared(page, "Journey: book fair", "2027-02-05");
  await open(page, "/calendar?date=2027-02-05");
  await expect(page.getByRole("heading", { name: "February 2027" })).toBeVisible();
  await page.getByRole("button", { name: /Journey: book fair/ }).click();
  await popup(page).getByRole("button", { name: "Change" }).click();
  await popup(page).getByLabel("Title").fill("Journey: book fair and bake sale");

  // The principal changes it meanwhile.
  const principal = await as("staff-principal");
  await open(principal, "/calendar");
  await shared(principal, "Journey: book fair moved", "2027-02-05", { id });
  await popup(page).getByRole("button", { name: "Save changes" }).click();
  await expect(popup(page).getByRole("group", { name: /changed/i })).toBeVisible();
  await expect(popup(page).getByLabel("Title")).toHaveValue("Journey: book fair and bake sale");
  await popup(page).getByRole("button", { name: "Save mine" }).click();
  await expect(
    popup(page).getByRole("heading", { name: "Journey: book fair and bake sale" }),
  ).toBeVisible();

  await popup(page).getByRole("button", { name: "Delete for everyone" }).click();
  await expect(popup(page)).toBeHidden();
  await expect(page.getByRole("heading", { name: "February 2027" })).toBeVisible();
  await expect(
    page.getByText("Deleted “Journey: book fair and bake sale” for everyone."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /Journey: book fair/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(
    page.getByRole("button", { name: /Journey: book fair and bake sale/ }),
  ).toBeVisible();
});

test("an event fills a small phone in Arabic", async ({ as }) => {
  const office = await as("staff-office");
  await open(office, "/calendar");
  const id = await shared(office, "Journey: phone picnic", "2027-02-06");
  const page = await as("guardian-demo-1", { phone: true, language: "ar" });
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, `/calendar?event=${id}&date=2027-02-06`);
  const shown = popup(page);
  await expect(shown.getByRole("button", { name: "احفظ في هاتفي" })).toBeVisible();
  await expect(shown.getByText("المدرسة كلها")).toBeVisible();
  const box = await shown.boundingBox();
  expect(box).toMatchObject({ x: 0, y: 0, width: 320, height: 640 });
  expect(await shown.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await shown.getByRole("button", { name: "إغلاق" }).click();
  await expect(shown).toBeHidden();
  await expect(page).toHaveURL(/\/calendar$/);
});
