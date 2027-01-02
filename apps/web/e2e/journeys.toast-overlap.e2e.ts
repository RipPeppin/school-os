import { expect } from "@playwright/test";
import { open, test } from "./people.ts";
import { surveys as en } from "../src/locales/en/surveys.ts";
import { surveys as ar } from "../src/locales/ar/surveys.ts";
import { shell as arShell } from "../src/locales/ar/shell.ts";
import { shell as enShell } from "../src/locales/en/shell.ts";
import { announcements } from "../src/locales/en/announcements.ts";

for (const language of ["en", "ar"] as const) {
  for (const width of [375, 1280]) {
    test(`a server error leaves the survey panel usable in ${language} at ${width}px`, async ({
      as,
    }) => {
      const text = language === "ar" ? ar : en;
      const shell = language === "ar" ? arShell : enShell;
      const page = await as("staff-principal", { language, phone: width === 375, refused: 500 });
      await page.setViewportSize({ width, height: 700 });
      await open(page, "/surveys");
      await page.getByRole("button", { name: text.new, exact: true }).click();
      const form = page.getByRole("dialog", { name: text.new });
      await form.getByLabel(text.titleLabel).fill("Toast geometry test");
      await form.getByRole("button", { name: text.audience.staff, exact: true }).click();
      await form
        .getByLabel(text.lastDay)
        .fill(new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10));
      await form.locator("#survey-text-0").fill("Can you read the error?");
      let attempts = 0;
      await page.route("**/rpc/surveys/create", (route) => {
        attempts++;
        return route.fulfill({ status: 500, json: {} });
      });
      const submit = form.getByRole("button", { name: text.sendSurvey });
      await submit.click();
      const inline = form.getByText(text.notSaved);
      const report = page.locator('[data-slot="toast"]').filter({
        hasText: shell.feedback.error.title,
      });
      await expect(report).toBeVisible();
      await expect(inline).toBeInViewport({ ratio: 1 });
      // Compare the positions even if modal layering currently happens to let the click through.
      const footer = form.locator('[data-slot="sheet-footer"]');
      await expect
        .poll(
          async () => {
            const reportBox = await report.boundingBox();
            const footerBox = await footer.boundingBox();
            return !!reportBox && !!footerBox && reportBox.y >= footerBox.y + footerBox.height;
          },
          { timeout: 3000 },
        )
        .toBe(true);
      const title = form.getByLabel(text.titleLabel);
      if (width === 375) await title.tap({ timeout: 5_000 });
      else await title.click({ timeout: 5_000 });
      await expect(title).toBeFocused();
      await title.fill("Revised survey");
      await submit.click({ timeout: 5_000 });
      await expect.poll(() => attempts).toBe(2);
      const close = form.getByRole("button", { name: shell.common.close, exact: true });
      if (width === 375) await close.tap({ timeout: 5_000 });
      else await close.click({ timeout: 5_000 });
      await expect(form).toBeHidden();
    });
  }
}

test("a failed announcement keeps its dialog usable and can be reported on a phone", async ({
  as,
}) => {
  const page = await as("staff-principal", { phone: true, refused: 500 });
  await open(page, "/");
  await page.getByRole("button", { name: "New announcement", exact: true }).tap();
  const form = page.getByRole("dialog", { name: "New announcement" });
  const title = form.getByLabel("Title");
  await title.fill("School update");
  await form.getByLabel("Message").fill("The library is open.");
  await form.getByRole("combobox", { name: "Send to" }).tap();
  await page.getByRole("option", { name: "All staff", exact: true }).tap();
  await page.route("**/rpc/announcements/create", (route) =>
    route.fulfill({ status: 500, json: {} }),
  );
  const post = form.getByRole("button", { name: "Post", exact: true });
  await post.tap();
  await expect(form.getByText(announcements.notPosted)).toBeVisible();
  const report = page.getByRole("button", { name: enShell.feedback.error.report, exact: true });
  await expect(report).toBeInViewport({ ratio: 1 });
  await title.tap({ timeout: 5_000 });
  await expect(title).toBeFocused();
  await report.tap({ timeout: 5_000 });
  await expect(page.getByRole("dialog", { name: "Send feedback" })).toBeVisible();
});
