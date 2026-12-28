import { expect, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// News leaves Home when it is old (issue 771). It changes the school's number of days, so it runs
// alone and puts that back. The server's clock starts on Wednesday, December 9; the fake school's
// storm notice is urgent and from November 18, 21 days before.
test.describe.configure({ timeout: 180_000 });

const storm = /Early dismissal: storm warning/;
const news = (page: Page) => page.getByRole("region", { name: "Announcements" });

async function keepFor(principal: Page, days: string) {
  await open(principal, "/school-settings");
  await principal.getByRole("combobox", { name: "News stays on Home for" }).click();
  await principal.getByRole("option", { name: days, exact: true }).click();
  await expect(toast(principal, "Saved")).toBeVisible();
}

test("old news leaves Home and stays under All news, for every role", async ({ as }) => {
  for (const personId of [
    "guardian-demo-1",
    "student-demo-10",
    "student-demo-k5",
    "staff-math",
    "staff-office",
    "staff-principal",
  ]) {
    const page = await as(personId);
    await open(page, "/");
    await expect(page.getByRole("main").getByText(storm)).toHaveCount(0);
    await page.getByRole("link", { name: "See all news" }).click();
    await expect(page.getByRole("heading", { name: "All news", level: 1 })).toBeVisible();
    // Weeks later it looks like other news: no longer marked urgent.
    const old = page.getByRole("main").getByRole("button", { name: storm });
    await expect(old).toBeVisible();
    await expect(old).not.toHaveAccessibleName(/Urgent/);
    const titles = await page.getByRole("main").getByRole("listitem").allTextContents();
    const at = (title: string) => titles.findIndex((text) => text.includes(title));
    expect(at("conferences this Friday")).toBeLessThan(at("Winter break"));
    expect(at("Winter break")).toBeLessThan(at("storm warning"));
    await old.click();
    await expect(page.getByRole("dialog").getByText(/All students went home safely/)).toBeVisible();
    await page.context().close();
  }

  // A link to it still opens it, on a phone in Arabic too, where the list reads the same.
  const phone = await as("guardian-demo-1", { phone: true, language: "ar" });
  await open(phone, "/?announcement=ann-storm");
  await expect(phone.getByRole("button", { name: storm })).toBeVisible();
  await open(phone, "/");
  await phone.getByRole("link", { name: "عرض كل الأخبار" }).click();
  await expect(phone.getByRole("heading", { name: "كل الأخبار", level: 1 })).toBeVisible();
  await expect(phone.getByRole("button", { name: storm })).toBeVisible();
});

test("the sender picks the last day, and the school changes how long news stays", async ({
  as,
}) => {
  const title = "Journey: rainy day arrival";
  const principal = await as("staff-principal");
  const parent = await as("guardian-demo-1");

  // Posting says when it leaves Home: the school's 14 days, or the day the sender picks.
  await open(principal, "/");
  await principal.getByRole("button", { name: "New announcement" }).click();
  const form = principal.getByRole("dialog", { name: "New announcement" });
  await expect(form.getByText(/^Leaves Home after Tuesday, December 22/)).toBeVisible();
  await form.getByRole("combobox", { name: "Send to" }).click();
  await principal.getByRole("option", { name: "Whole school", exact: true }).click();
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Message").fill("Come in by the side door.");
  const lastDay = form.getByLabel("Last day on Home (optional)");
  await lastDay.fill("2026-12-08");
  await form.getByRole("button", { name: "Post" }).click();
  await expect(form.getByText("Pick today or a later day.")).toBeVisible();
  await lastDay.fill("2026-12-11");
  await expect(form.getByText(/^Leaves Home after Friday, December 11/)).toBeVisible();
  await form.getByRole("button", { name: "Post" }).click();
  await expect(toast(principal, "Posted")).toBeVisible();
  await open(parent, "/");
  await expect(parent.getByRole("button", { name: new RegExp(title) })).toBeVisible();

  // Editing shows the day and changes it, and readers don't see the notice marked as edited.
  await news(principal)
    .getByRole("button", { name: new RegExp(title) })
    .click();
  await principal.getByRole("button", { name: "Edit announcement" }).click();
  const edit = principal.getByRole("dialog", { name: "Edit announcement" });
  await expect(edit.getByLabel("Last day on Home (optional)")).toHaveValue("2026-12-11");
  await edit.getByLabel("Last day on Home (optional)").fill("2026-12-10");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect(edit).toHaveCount(0);
  await open(parent, "/");
  await expect(parent.getByRole("button", { name: new RegExp(title) })).not.toContainText("edited");

  await open(principal, "/news");
  await principal.getByRole("button", { name: new RegExp(title) }).click();
  const notice = principal.getByRole("dialog", { name: title });
  await notice.getByRole("button", { name: "Delete", exact: true }).click();
  await notice.getByRole("button", { name: "Delete for everyone" }).click();
  await expect(toast(principal, "Deleted")).toBeVisible();

  // The school keeps news for 3 days: the notice from December 2 leaves Home, and the form says the
  // new day. Back at 14 days, it is there again.
  const teacher = await as("staff-math");
  const winter = news(teacher).getByRole("button", { name: /Winter break: December 21/ });
  await open(teacher, "/");
  await expect(winter).toBeVisible();
  await keepFor(principal, "3 days");
  await open(teacher, "/");
  await expect(
    news(teacher).getByRole("button", { name: /conferences this Friday/ }),
  ).toBeVisible();
  await expect(winter).toHaveCount(0);
  await open(principal, "/");
  await principal.getByRole("button", { name: "New announcement" }).click();
  await expect(form.getByText(/^Leaves Home after Friday, December 11/)).toBeVisible();
  await form.getByRole("button", { name: "Cancel" }).click();
  await keepFor(principal, "14 days");
  await open(teacher, "/");
  await expect(winter).toBeVisible();
});

test("a parent goes through older news a page at a time with the keyboard", async ({ as }) => {
  const teacher = await as("staff-math");
  const parent = await as("guardian-demo-1");
  const headers = { origin: new URL(teacher.url()).origin };
  const ids: string[] = [];
  try {
    // One more than a page beside the seeded ones, so the oldest needs the button.
    for (let i = 1; i <= 30; i++) {
      const answer = await teacher.request.post("/api/announcements", {
        headers,
        data: {
          title: `Journey: older news ${i}`,
          body: "Bring a pencil.",
          audience: { scope: "section", sectionId: "section-49" },
        },
      });
      expect(answer.ok(), await answer.text()).toBe(true);
      const { id }: { id: string } = await answer.json();
      ids.push(id);
    }
    await open(parent, "/news");
    const rows = parent.getByRole("main").getByRole("listitem");
    await expect(rows).toHaveCount(30);
    await expect(parent.getByRole("button", { name: storm })).toHaveCount(0);
    const older = parent.getByRole("button", { name: "Show older news" });
    await older.focus();
    await parent.keyboard.press("Enter");
    await expect(parent.getByRole("button", { name: storm })).toBeVisible();
    // The last page: the button is gone, and the first notice it brought has the focus.
    await expect(older).toHaveCount(0);
    await expect(rows.nth(30).getByRole("button")).toBeFocused();
  } finally {
    for (const id of ids) await teacher.request.delete(`/api/announcements/${id}`, { headers });
  }
});
