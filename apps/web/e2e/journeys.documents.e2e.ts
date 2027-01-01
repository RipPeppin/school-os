import { expect, type Page } from "@playwright/test";
import { open, test, toast, toastGone } from "./people.ts";

test("a teacher collects field trip permission for siblings and asks again after a change", async ({
  as,
}) => {
  test.slow(); // One long task from start to end: about 25 seconds on CI.
  const teacher = await as("staff-science");
  const trip = "Science museum visit";
  await open(teacher, "/documents");
  await teacher.getByRole("button", { name: "New permission slip" }).click();
  const sheet = teacher.getByRole("dialog");
  await sheet.getByRole("combobox", { name: "Class" }).click();
  await teacher.getByRole("option", { name: "Science 7" }).click();
  await sheet.getByLabel("Trip name").fill(trip);
  await sheet.getByLabel("Destination").fill("Museum of Science");
  await sheet.getByLabel("Trip date").fill("2026-12-18");
  await sheet.getByLabel("Leave at").fill("09:00");
  await sheet.getByLabel("Return at").fill("14:30");
  await sheet.getByLabel("Answer by").fill("2026-12-15");
  await sheet.getByLabel("Note").fill("Bring a packed lunch.");
  // The server saves the slip, but its answer is lost: sending again doesn't make a second one.
  await teacher.route(
    "**/rpc/documents/create",
    async (route) => {
      await route.fetch();
      await route.abort("internetdisconnected");
    },
    { times: 1 },
  );
  await sheet.getByRole("button", { name: "Send slip" }).click();
  await expect(sheet.getByText(/^We couldn't confirm this/)).toBeVisible();
  await sheet.getByRole("button", { name: "Send slip" }).click();
  await expect(sheet).toBeHidden();
  const sent = teacher.getByRole("listitem").filter({ hasText: trip });
  await expect(sent).toHaveCount(1);
  const responses = sent.getByRole("button", { name: "View responses" });
  await expect(responses).toBeVisible();

  const mother = await as("guardian-32", { phone: true, refused: 500 });
  await open(mother, "/");
  await mother.getByRole("link", { name: "Answer slip" }).click();
  async function answer(
    page: Page,
    child: string,
    allow: boolean,
    name: string,
    first?: "fails once",
  ) {
    const slip = page.getByRole("listitem").filter({ hasText: trip }).filter({ hasText: child });
    await slip.getByRole("button", { name: /^(Change answer|Answer)$/ }).click();
    const form = page.getByRole("dialog");
    await expect(form).toContainText("Bring a packed lunch.");
    await form.getByRole("radio", { name: allow ? /^Allow$/ : /^Don.t allow$/ }).check();
    await form.getByLabel("Full name").fill(name);
    const send = form.getByRole("button", { name: "Send answer" });
    await send.click();
    if (first) {
      await expect(form.getByText(/^We couldn't confirm this/)).toBeVisible();
      await expect(page.locator('[data-slot="toast"]')).toHaveCount(0);
      await send.click();
    }
    await expect(toast(page, "Answer saved").last()).toBeVisible();
    await expect(slip).toContainText(allow ? "Your answer: Allow" : "Your answer: Don’t allow");
  }
  // The server fails once: the form says so, and nothing covers its button.
  await mother.route(
    "**/rpc/documents/answer",
    (route) => route.fulfill({ status: 500, json: {} }),
    {
      times: 1,
    },
  );
  await answer(mother, "Ismail", true, "Elif Diallo", "fails once");
  await toastGone(mother, "Answer saved"); // It slides over the next child's button.
  await answer(mother, "Idris", false, "Elif Diallo");
  await open(teacher, "/documents");
  await responses.click();
  const student = (name: string) => sheet.getByRole("listitem").filter({ hasText: name });
  await expect(student("Ismail")).toContainText("Allowed");
  await expect(student("Idris")).toContainText("Not allowed");
  await sheet.getByRole("button", { name: "Remind families" }).click();
  await expect(sheet.getByRole("status")).toContainText(/Reminders sent: [1-9]/);
  await teacher.keyboard.press("Escape");

  await answer(mother, "Idris", true, "Elif Diallo");
  const father = await as("guardian-33", { phone: true });
  await open(father, "/documents");
  await answer(father, "Ismail", false, "James Diallo");
  await open(teacher, "/documents");
  await responses.click();
  await expect(student("Ismail")).toContainText("Ask the office");
  await expect(student("Idris")).toContainText("Allowed");
  await expect(sheet).not.toContainText("Elif Diallo");
  await teacher.keyboard.press("Escape");
  await sent.getByRole("button", { name: "Edit trip" }).click();
  await sheet.getByLabel("Return at").fill("15:00");
  await sheet.getByRole("button", { name: "Send updated slip" }).click();
  await expect(sheet).toBeHidden();
  await responses.click();
  await expect(student("Ismail")).toContainText("No answer yet");
  await expect(student("Idris")).toContainText("No answer yet");
  await open(mother, "/");
  await expect(mother.getByRole("link", { name: "Answer slip" })).toBeVisible();

  const principal = await as("staff-principal");
  await open(principal, "/documents");
  const rule = principal.getByRole("checkbox", { name: "Require every guardian’s approval" });
  await expect(rule).not.toBeChecked();
  await rule.click();
  await expect(toast(principal, "Permission rule saved")).toBeVisible();
  await open(principal, "/documents");
  await expect(rule).toBeChecked();
  await rule.click();
  await expect(toast(principal, "Permission rule saved")).toBeVisible();
  await expect(rule).not.toBeChecked();
});
