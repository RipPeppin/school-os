import { expect, type Page } from "@playwright/test";
import { open, test } from "./people.ts";

// The Staff Hub front page (issue 748): what needs a person, the places, and the way back.
// Grace Okafor and Dina Qasim write to each other, and only about what this journey made.
// One size after the other: both use the same two people, so the same conversation.
test.describe.configure({ mode: "default", timeout: 120_000 });

const needs = (page: Page) => page.getByRole("region", { name: "Needs you" });
const places = (page: Page) => page.getByRole("navigation", { name: "Staff Hub places" });
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });

async function write(page: Page, to: string, text: string) {
  await button(page, "New message").first().click();
  const dialog = page.getByRole("dialog", { name: "New message" });
  await dialog.getByRole("searchbox", { name: "To", exact: true }).fill(to);
  await dialog.getByRole("button", { name: new RegExp(to) }).click();
  await dialog.getByRole("button", { name: "Start a private chat" }).click();
  await dialog.getByRole("textbox", { name: "Message" }).fill(text);
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("article").filter({ hasText: text })).toBeVisible();
}

async function answer(page: Page, text: string) {
  await page.getByRole("textbox", { name: /^Reply/ }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("article").filter({ hasText: text })).toBeVisible();
}

for (const phone of [false, true])
  test(`a teacher and the office see what needs them, answer or set it aside, ${phone ? "on phones" : "on computers"}`, async ({
    as,
  }) => {
    const size = phone ? "phone" : "computer";
    const ask = `Journey ${size}: do you have the spare key?`;
    const reply = `Journey ${size}: yes, it is in my drawer.`;
    const office = await as("staff-office", { phone });
    await open(office, "/staff-hub");
    await write(office, "Grace Okafor", ask);

    const teacher = await as("staff-homeroom-1", { phone });
    await open(teacher, "/staff-hub");
    const item = needs(teacher).getByRole("listitem").filter({ hasText: ask });
    await expect(item).toContainText("Wrote to you");
    // Reading it does not clear it.
    await item.getByRole("button").first().click();
    await expect(teacher.getByRole("article").filter({ hasText: ask })).toBeVisible();
    await expect(teacher).toHaveURL(/message=/);
    await open(teacher, "/staff-hub");
    await expect(item).toBeVisible();
    // No reply needed, and back again.
    await item.getByRole("button", { name: /^No reply needed/ }).click();
    await expect(item).toHaveCount(0);
    await needs(teacher).getByRole("button", { name: "Undo" }).click();
    await expect(item).toBeVisible();
    // A reply clears it.
    await item.getByRole("button").first().click();
    await answer(teacher, reply);
    await open(teacher, "/staff-hub");
    await expect(needs(teacher)).toBeVisible();
    await expect(item).toHaveCount(0);

    // The office now needs to answer the teacher, on its own front page.
    await open(office, "/staff-hub");
    const back = needs(office).getByRole("listitem").filter({ hasText: reply });
    await expect(back).toContainText("Wrote to you");
    await back.getByRole("button", { name: /^No reply needed/ }).click();
    await expect(back).toHaveCount(0);
    await office.reload();
    await expect(needs(office)).toBeVisible();
    await expect(back).toHaveCount(0);

    // A channel unfolds; a conversation opens under it; each step has a way back.
    await teacher
      .getByRole("region", { name: "Channels" })
      .getByRole("button", { name: /^All staff/ })
      .click();
    await expect(teacher).toHaveURL(/channel=/);
    if (!phone)
      await expect(places(teacher).getByRole("list", { name: "Open in All staff" })).toBeVisible();
    await teacher.getByRole("list", { name: "Conversations" }).getByRole("button").first().click();
    await expect(teacher).toHaveURL(/topic=/);
    if (phone) {
      await expect(places(teacher)).toBeHidden();
      await button(teacher, "Back").click();
      await expect(teacher).toHaveURL(/channel=/);
      await button(teacher, "Back").click();
    } else {
      await places(teacher)
        .getByRole("button", { name: /^Needs you/ })
        .click();
    }
    await expect(needs(teacher)).toBeVisible();

    // Everything the person can see, in one place.
    await button(teacher, "See all conversations").click();
    const list = teacher.getByRole("list", { name: "Conversations" });
    await expect(list).toContainText(/key|Grace|Dina/);
    for (const name of ["Unread", "Saved", "Resolved", "Open"]) {
      await button(teacher, name).click();
      await expect(button(teacher, name)).toHaveAttribute("aria-pressed", "true");
    }
  });

test("an old activity link lands on the front page", async ({ as }) => {
  const teacher = await as("staff-homeroom-1");
  await open(teacher, "/staff-hub?view=activity");
  await expect(needs(teacher)).toBeVisible();
});
