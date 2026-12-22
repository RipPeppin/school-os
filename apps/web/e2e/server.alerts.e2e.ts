import { expect, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// Emergency alerts (issue 595). An alert puts an urgent notice on every family's Home, where the
// parallel journeys look for their own, so these run in the `server` project, one at a time.
// Texts go to a sender that sends nothing in development (apps/server/src/alerts.ts).
test.describe.configure({ timeout: 90_000 });

/** The principal deletes a notice this test made from Home. */
async function deleteNotice(principal: Page, title: string) {
  await principal
    .getByRole("region", { name: "Announcements" })
    .getByRole("button", { name: title })
    .click();
  const notice = principal.getByRole("dialog", { name: title });
  await notice.getByRole("button", { name: "Delete", exact: true }).click();
  await notice.getByRole("button", { name: "Delete for everyone" }).click();
  await expect(toast(principal, "Deleted")).toBeVisible();
  await expect(notice).toHaveCount(0);
}

test("the principal tests, sends and closes an emergency alert; families see it, others don't and can't send one", async ({
  as,
}) => {
  const title = "Journey: burst pipe in the gym";
  const message = `${title}. Pick up your children at the front gate.`;
  const allClear = "Journey: the pipe is fixed";
  const principal = await as("staff-principal");
  const parent = await as("guardian-demo-1"); // Nadia, a parent of three
  const teacher = await as("staff-math"); // Sara, no child at the school
  const office = await as("staff-office");
  const attention = parent.getByRole("region", { name: "Needs your attention" });

  // Principal: from Home, writes the alert and first sends a test, which only the sender gets.
  await open(principal, "/");
  await principal.getByRole("link", { name: "Send emergency alert" }).click();
  await principal.getByRole("button", { name: "Write my own" }).click();
  const box = principal.getByRole("textbox", { name: "Message" });
  await expect(box).toHaveValue("");
  await expect(principal.getByRole("button", { name: "Review and send" })).toBeDisabled();
  await box.fill(message);
  await principal.getByRole("button", { name: "Send a test to me" }).click();
  await expect(toast(principal, "Test sent to your phone.")).toBeVisible();
  await open(parent, "/");
  await expect(attention).toBeVisible();
  await expect(parent.getByText(title)).toHaveCount(0);

  // Reviews who it reaches, goes back once to fix the wording, and sends it.
  await principal.getByRole("button", { name: "Review and send" }).click();
  await expect(principal.getByRole("heading", { name: "Send this alert?" })).toBeVisible();
  await expect(principal.getByText(message)).toBeVisible();
  await principal.getByRole("button", { name: "Back to edit" }).click();
  await box.fill(`${message} Thank you.`);
  await principal.getByRole("button", { name: "Review and send" }).click();
  await expect(principal.getByText(`${message} Thank you.`)).toBeVisible();
  const reach = await principal
    .getByText(/^This goes to \d+ phones in \d+ families\.$/)
    .innerText();
  const phones = /\d+/.exec(reach)?.[0] ?? "";
  expect(Number(phones)).toBeGreaterThan(0);
  await principal.getByRole("button", { name: `Send to ${phones} phones` }).click();
  await expect(principal.getByRole("heading", { name: "Alert sent" })).toBeVisible();

  // Parent: it leads Home, above everything about the child.
  await open(parent, "/");
  await expect(attention.getByRole("listitem").first()).toContainText(`${message} Thank you.`);

  // A teacher with no child here isn't sent it. The office sees it but can't send one.
  await open(teacher, "/");
  await expect(teacher.getByText(title)).toHaveCount(0);
  await expect(teacher.getByRole("link", { name: "Send emergency alert" })).toHaveCount(0);
  await open(office, "/");
  await expect(office.getByRole("link", { name: "Send emergency alert" })).toHaveCount(0);
  for (const blocked of [office, teacher]) {
    await open(blocked, "/alerts");
    await expect(blocked.getByText("Only the principal can send emergency alerts.")).toBeVisible();
    await expect(blocked.getByRole("main").getByRole("textbox")).toHaveCount(0);
    await expect(blocked.getByRole("main").getByRole("button")).toHaveCount(0);
  }

  // Principal: Home says it is still open until the all clear goes out.
  await principal.getByRole("link", { name: "Back to home" }).click();
  await expect(principal.getByText(/^Today's alert is still open/)).toContainText(title);
  await principal.getByRole("link", { name: "Write “All clear”" }).click();
  await expect(box).toHaveValue(/All clear\. The situation is over/);
  await box.fill(`${allClear}. School is open.`);
  await principal.getByRole("button", { name: "Review and send" }).click();
  await principal.getByRole("button", { name: `Send to ${phones} phones` }).click();
  await expect(principal.getByRole("heading", { name: "Alert sent" })).toBeVisible();
  await open(parent, "/");
  await expect(attention.getByText(allClear, { exact: true })).toBeVisible();
  await open(principal, "/");
  await expect(principal.getByText(/^Today's alert is still open/)).toHaveCount(0);

  // Deleting both notices clears the parent's Home for the tests that follow.
  await deleteNotice(principal, allClear);
  await deleteNotice(principal, title);
  await open(parent, "/");
  await expect(attention).toBeVisible();
  await expect(parent.getByText(title)).toHaveCount(0);
  await expect(parent.getByText(allClear)).toHaveCount(0);
});

test("on an Arabic phone the principal sends the closure alert and a parent reads it in Arabic", async ({
  as,
}) => {
  const title = "Cedar Hill: لا دوام اليوم";
  const principal = await as("staff-principal", { phone: true, language: "ar" });
  const parent = await as("guardian-demo-1", { phone: true, language: "ar" });
  const attention = parent.getByRole("region", { name: "يحتاج إلى انتباهك" });
  await open(parent, "/");
  await expect(attention).toBeVisible();
  await expect(parent.getByText(title)).toHaveCount(0);

  await open(principal, "/");
  await principal.getByRole("link", { name: "أرسل تنبيه طوارئ" }).click();
  await expect(principal.getByRole("textbox", { name: "الرسالة" })).toHaveValue(
    new RegExp(`^${title}\\. أبقوا أبناءكم في البيت`),
  );
  await principal.getByRole("button", { name: "راجع وأرسل" }).click();
  await principal.getByRole("button", { name: /^أرسل إلى/ }).click();
  await expect(principal.getByRole("heading", { name: "أُرسل التنبيه" })).toBeVisible();
  await open(parent, "/");
  await expect(attention.getByRole("listitem").first()).toContainText(title);

  // Deleting the notice clears the parent's Home for the tests that follow.
  await open(principal, "/");
  await principal
    .getByRole("region", { name: "الإعلانات" })
    .getByRole("button", { name: title })
    .click();
  const notice = principal.getByRole("dialog", { name: title });
  await notice.getByRole("button", { name: "حذف", exact: true }).click();
  await notice.getByRole("button", { name: "حذف للجميع" }).click();
  await expect(notice).toHaveCount(0);
  await open(parent, "/");
  await expect(attention).toBeVisible();
  await expect(parent.getByText(title)).toHaveCount(0);
});
