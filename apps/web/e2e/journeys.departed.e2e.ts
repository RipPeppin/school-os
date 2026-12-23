import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// A student leaves the school (issue 925). The host records it on the command line, as there is no
// screen for it; then the screens show who still gets news. It changes how many families a notice
// reaches, so it runs after the other journeys (@staffing).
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

/** Opens the form on Home for the whole school and reads how many families it will reach. */
async function newForSchool(principal: Page) {
  await open(principal, "/");
  await principal.getByRole("button", { name: "New announcement" }).click();
  const form = principal.getByRole("dialog", { name: "New announcement" });
  await form.getByRole("combobox", { name: "Send to" }).click();
  await principal.getByRole("option", { name: "Whole school", exact: true }).click();
  const line = form.getByText(/families will see this/);
  await expect(line).toBeVisible();
  return { form, families: Number.parseInt((await line.textContent()) ?? "", 10) };
}

async function post(principal: Page, title: string) {
  const { form, families } = await newForSchool(principal);
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Message").fill("Doors open at eight.");
  await form.getByRole("button", { name: "Post" }).click();
  await expect(toast(principal, "Posted")).toBeVisible();
  return families;
}

test("@staffing a family whose only child left gets no more school news, until the child is back", async ({
  as,
}) => {
  const gone = "Journey: assembly after they left";
  const back = "Journey: assembly after they came back";
  const principal = await as("staff-principal");
  const family = await as("guardian-10");
  const stays = await as("guardian-demo-1");
  const news = (page: Page, title: string) => page.getByRole("button", { name: new RegExp(title) });

  const before = (await newForSchool(principal)).families;
  try {
    host("set-leaving-date", "--on", "2026-12-09");
    // The child has two homes: neither family counts now.
    expect(await post(principal, gone)).toBe(before - 2);

    await open(stays, "/");
    await expect(news(stays, gone)).toBeVisible();
    await open(family, "/");
    await expect(news(family, gone)).toHaveCount(0);
  } finally {
    host("enable-person");
  }
  expect(await post(principal, back)).toBe(before);
  await open(family, "/");
  await expect(news(family, back)).toBeVisible();
});
