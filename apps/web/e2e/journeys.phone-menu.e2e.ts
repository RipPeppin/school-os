import { expect, type Page } from "@playwright/test";

import { open, test } from "./people.ts";

// The phone's bottom menu (issue 840): each role goes to every place on it and to one page in More.

const bar = (page: Page) => page.getByRole("navigation", { name: "Menu" });
const place = (page: Page, name: string) => bar(page).getByRole("link", { name });
const heading = (page: Page) => page.getByRole("main").getByRole("heading").first();

/** Where the bar should lead, and the heading that shows it got there. */
type Place = [name: string, url: RegExp, heading: RegExp];

const home: Place = ["Home", /\/$/, /^(Good|Today)/];
const messages: Place = ["Messages", /\/inbox$/, /^Messages$/];
const staffHub: Place = ["Staff Hub", /\/staff-hub$/, /./];
const calendar: Place = ["Calendar", /\/calendar$/, /^Calendar$/];

const roles: { who: string; person: string; places: Place[]; more: Place }[] = [
  {
    who: "a parent",
    person: "guardian-demo-1",
    places: [home, ["Classes", /\/grades$/, /doing$/], messages, calendar],
    more: ["Weekly memo", /\/memo$/, /^Memo/],
  },
  {
    who: "a student",
    person: "student-demo-10",
    places: [
      home,
      ["Classes", /\/grades$/, /doing$/],
      calendar,
      ["Discussions", /\/discussions$/, /./],
    ],
    more: ["Surveys", /\/surveys$/, /^Surveys$/],
  },
  {
    who: "a teacher",
    person: "staff-math",
    places: [home, ["Classes", /\/classes$/, /^Your classes$/], messages, staffHub],
    more: ["Calendar", /\/calendar$/, /^Calendar$/],
  },
  {
    who: "the office",
    person: "staff-office",
    places: [home, messages, staffHub, calendar],
    more: ["Cover", /\/cover$/, /./],
  },
  {
    who: "the principal",
    person: "staff-principal",
    places: [home, messages, staffHub, calendar],
    more: ["School settings", /\/school-settings$/, /./],
  },
];

for (const { who, person, places, more } of roles) {
  test(`on a phone ${who} goes to every place on the bottom menu and one page in More`, async ({
    as,
  }) => {
    const page = await as(person, { phone: true });
    await open(page, "/");
    // Five places, in this order, and no other menu on the page.
    await expect(bar(page).getByRole("listitem")).toHaveText([
      ...places.map(([name]) => new RegExp(name)),
      /^More$/,
    ]);
    await expect(page.getByRole("navigation", { name: "Menu" })).toHaveCount(1);
    for (const [name, url, title] of places) {
      await place(page, name).click();
      await expect(page).toHaveURL(url);
      await expect(heading(page)).toHaveText(title);
      await expect(bar(page).locator('[aria-current="page"]')).toHaveText(new RegExp(name));
    }
    await place(page, "More").click();
    await expect(heading(page)).toHaveText("More");
    const [name, url, title] = more;
    await page.getByRole("main").getByRole("link", { name }).click();
    await expect(page).toHaveURL(url);
    await expect(heading(page)).toHaveText(title);
    // More stays marked while one of its pages is open, and leads back to its list.
    await expect(bar(page).locator('[aria-current="page"]')).toHaveText("More");
    await place(page, "More").click();
    await expect(page).toHaveURL(/\/more$/);
  });
}

test("on a phone the current place leads to its first page, and typing hides the menu", async ({
  as,
}) => {
  const page = await as("staff-math", { phone: true });
  await open(page, "/staff-hub?topic=demo-cover");
  const reply = page.getByRole("textbox", { name: /Lunch duty/ });
  await expect(reply).toBeInViewport({ ratio: 1 });
  const send = page.getByRole("button", { name: "Send", exact: true });
  const end = async () => {
    const box = await send.boundingBox();
    return (box?.y ?? 0) + (box?.height ?? 0);
  };
  const top = async () => (await bar(page).boundingBox())?.y ?? 0;
  // The reply box sits above the menu, not under it.
  await expect.poll(async () => (await top()) - (await end())).toBeGreaterThanOrEqual(0);
  await reply.click();
  await expect(bar(page)).toBeHidden();
  await reply.blur();
  await expect(bar(page)).toBeVisible();

  await place(page, "Staff Hub").click();
  await expect(page).toHaveURL(/\/staff-hub$/);

  // A page's main button sits just above the menu, and the account button still opens the rest.
  await place(page, "Messages").click();
  const compose = page.getByRole("main").getByRole("link", { name: "New message" });
  await expect(compose).toBeInViewport({ ratio: 1 });
  const box = await compose.boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(await top());
  await page.getByRole("button", { name: "Account and theme" }).click();
  const sheet = page.getByRole("dialog", { name: "Account and theme" });
  await expect(sheet.getByRole("button", { name: /Sara Mansour/ })).toBeVisible();
  await expect(sheet.getByRole("group", { name: "Colour theme" })).toBeVisible();
  await expect(sheet.getByRole("link")).toHaveCount(0);
  // Nowhere to go from under a sheet, so the menu is away.
  await expect(page.locator("[data-phone-bar]")).toBeHidden();
});
