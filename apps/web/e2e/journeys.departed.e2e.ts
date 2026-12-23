import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// A student leaves the school (issue 925). The host records it on the command line, as there is no
// screen for it; then the screens show who still gets news. It changes how many families a notice
// reaches, so it runs after the other journeys (@staffing). It counts no families: journeys beside it
// (the office's imports) add some.
const server = fileURLToPath(new URL("../../server/", import.meta.url));

/** The host's command on the journeys' own school (playwright.config.ts). */
const host = (command: string, ...more: string[]) =>
  execFileSync(
    process.execPath,
    [
      `--env-file=${server}dev.env`,
      `${server}src/admin.ts`,
      "admin",
      command,
      // guardian-10's only child, who also has a second home. No other journey looks at them.
      ...["--school", "school-cedar-hill", "--person", "student-13", "--reason", "journey"],
      ...more,
    ],
    { env: { ...process.env, CONTROL_DATABASE_URL: process.env["E2E_CONTROL_DATABASE_URL"] } },
  );

async function post(principal: Page, title: string) {
  await open(principal, "/");
  await principal.getByRole("button", { name: "New announcement" }).click();
  const form = principal.getByRole("dialog", { name: "New announcement" });
  await form.getByRole("combobox", { name: "Send to" }).click();
  await principal.getByRole("option", { name: "Whole school", exact: true }).click();
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Message").fill("Doors open at eight.");
  await form.getByRole("button", { name: "Post" }).click();
  await expect(toast(principal, "Posted")).toBeVisible();
}

test("@staffing a family whose only child left reads their records, with no more news or work, until the child is back", async ({
  as,
}) => {
  const gone = "Journey: assembly after they left";
  const back = "Journey: assembly after they came back";
  const principal = await as("staff-principal");
  const family = await as("guardian-10");
  const stays = await as("guardian-demo-1");
  const news = (page: Page, title: string) => page.getByRole("button", { name: new RegExp(title) });
  const note = family.getByRole("note").filter({ hasText: "has left the school" });
  const dueSoon = family.getByRole("heading", { name: /due soon/i });

  try {
    host("set-leaving-date", "--on", "2026-12-09");
    await post(principal, gone);

    await open(stays, "/");
    await expect(news(stays, gone)).toBeVisible();
    await open(family, "/");
    await expect(note).toBeVisible();
    await expect(dueSoon).toHaveCount(0);
    await expect(news(family, gone)).toHaveCount(0);
    // Units are closed, so the page says why and leads to the grades that are still there.
    await open(family, "/units");
    await expect(family.getByText(/has left the school, so units are closed/)).toBeVisible();
    await family.getByRole("link", { name: "See grades" }).click();
    await expect(family.getByRole("heading", { level: 1, name: /is doing/ })).toBeVisible();
  } finally {
    host("enable-person");
  }
  await post(principal, back);
  await open(family, "/");
  await expect(news(family, back)).toBeVisible();
  await expect(dueSoon).toBeVisible();
  await expect(note).toHaveCount(0);
});
