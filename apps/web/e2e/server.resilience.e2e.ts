// The production-hardening mechanisms (issues 219–223) in a real browser against the real server
// (playwright.resilience.config.ts): the offline queue, drafts, session expiry, error states and
// double-submit safety. `pnpm check:resilience`.
import { expect, test, type Page, type Request } from "@playwright/test";

const teacher = "staff-math";
const otherTeacher = "staff-homeroom-2";

/** The server's oRPC calls to `procedure` (such as "messaging/send") this page makes from now on. */
function rpcCalls(page: Page, procedure: string) {
  const calls: Request[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === `/rpc/${procedure}`) calls.push(r);
  });
  return calls;
}

/** Opens the teacher's first class on its attendance tab. */
async function openAttendance(page: Page) {
  await page.goto(`/classes?as=${teacher}`);
  await page.getByRole("main").getByRole("link").first().click();
  await page.getByRole("link", { name: "Attendance", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Save:/ })).toBeVisible();
}

/** Opens the teacher's first conversation. */
async function openConversation(page: Page, as = teacher) {
  await page.goto(`/inbox?as=${as}`);
  await page.getByRole("main").getByRole("listitem").getByRole("link").first().click();
  await expect(page.getByPlaceholder("Write a reply")).toBeVisible();
}

test("a change made offline waits on the device and is sent once when the connection returns", async ({
  page,
  context,
}) => {
  await openAttendance(page);
  const takes = rpcCalls(page, "attendance/take");
  const absent = page.getByRole("button", { name: "Absent" }).first();
  await absent.click();

  await context.setOffline(true);
  await page.getByRole("button", { name: "Save: 1 not present" }).click();
  await expect(page.getByText("Not sent yet — saved on this device")).toBeVisible();
  await expect(page.getByText(/1 change will be sent/)).toBeVisible();
  // The screen keeps showing the change while it waits.
  await expect(absent).toHaveAttribute("aria-pressed", "true");

  await context.setOffline(false);
  await expect(page.getByText("Not sent yet — saved on this device")).toBeHidden();
  const sent = await Promise.all(takes.map(async (r) => ({ r, res: await r.response() })));
  const delivered = sent.filter(({ res }) => res?.ok());
  expect(delivered).toHaveLength(1);
  const keys = new Set(takes.map((r) => r.headers()["idempotency-key"]));
  expect(keys.size).toBe(1);
  expect([...keys][0]).toMatch(/^[\da-f-]{36}$/);

  // The server has it: a fresh load shows the saved mark.
  await page.reload();
  await expect(page.getByRole("button", { name: "Absent" }).first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("a draft survives a reload and never shows to the next person on the device", async ({
  page,
}) => {
  const subject = `Draft ${Date.now()}`;
  const compose = async (as: string) => {
    await page.goto(`/inbox?compose=true&as=${as}`);
    return page.getByLabel("Subject");
  };

  await (await compose(teacher)).fill(subject);
  await page.reload();
  await expect(page.getByLabel("Subject")).toHaveValue(subject);

  // View as someone else on the same device: their form is empty.
  await expect(await compose(otherTeacher)).toHaveValue("");
  // The draft is still the first teacher's.
  await expect(await compose(teacher)).toHaveValue(subject);

  // Signing out wipes it from the device.
  await page.getByRole("button", { name: /Sara Mansour/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  const left = await page.evaluate(() =>
    Object.keys(localStorage).filter((k) => k.startsWith("school-os:draft:")),
  );
  expect(left).toEqual([]);
  await expect(await compose(teacher)).toHaveValue("");
});

test("an ended session shows the sign-in screen without a storm of retries", async ({
  page,
  context,
}) => {
  await page.goto(`/?as=${teacher}`);
  const messages = page.getByRole("link", { name: /^Messages/ }).first();
  await expect(messages).toBeVisible();
  const refused: string[] = [];
  page.on("response", (r) => {
    if (r.status() === 401) refused.push(r.url());
  });

  // The server ends the session: from now on it answers 401.
  await context.clearCookies();
  await messages.click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  expect(refused.length).toBeGreaterThan(0);
  const settled = refused.length;
  await page.waitForTimeout(3_000);
  expect(refused.length).toBe(settled);
  expect(settled).toBeLessThan(10);
});

test("a server error shows a message in the reader's language, and Try again recovers", async ({
  page,
}) => {
  test.setTimeout(90_000);
  let failing = true;
  await page.route("**/rpc/messaging/threads", (route) =>
    failing
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            json: {
              defined: false,
              code: "INTERNAL_SERVER_ERROR",
              status: 500,
              message: "Internal server error",
            },
          }),
        })
      : route.fallback(),
  );
  await page.goto(`/inbox?as=${teacher}`);
  // After the query's own retries give up.
  await expect(
    page.getByText("The school system had a problem. Try again in a moment."),
  ).toBeVisible({ timeout: 30_000 });

  failing = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("main").getByRole("listitem").first()).toBeVisible();
  await expect(page.getByText("The school system had a problem.")).toBeHidden();
});

test("an unknown address shows the not-found page", async ({ page }) => {
  await page.goto(`/no-such-page?as=${teacher}`);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to Home" })).toBeVisible();
});

test("a double-clicked Send sends the message once", async ({ page }) => {
  await openConversation(page);
  const sends = rpcCalls(page, "messaging/send");
  const body = `Once only ${Date.now()}`;
  await page.getByPlaceholder("Write a reply").fill(body);
  await page.getByRole("button", { name: "Send" }).dblclick();
  await expect(page.getByPlaceholder("Write a reply")).toHaveValue("");
  // The open conversation, not the inbox list, which previews the latest message too.
  const conversation = page.getByRole("article");
  await expect(conversation.getByText(body)).toHaveCount(1);
  expect(sends).toHaveLength(1);

  // And the server saved it once.
  await page.reload();
  await expect(conversation.getByText(body)).toHaveCount(1);
});
