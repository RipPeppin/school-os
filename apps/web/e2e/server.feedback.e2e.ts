import { Feedback } from "@school-os/contract";
import { expect, test, type Page, type Request } from "@playwright/test";
import * as z from "zod";
import { signIn } from "./sign-in.ts";

const PARENT = "guardian-demo-1";
const origin = () => new URL(test.info().project.use.baseURL ?? "").origin;

test("a parent can retry feedback after a failed send without losing their note", async ({
  page,
  browser,
}) => {
  const query = `feedback-retry-${Date.now()}`;
  const noteText = `  Synthetic feedback retry ${Date.now()}  `;
  const noteBox = page.getByRole("textbox", { name: "Your note" });
  const send = page.getByRole("button", { name: "Send feedback" });
  const dialog = page.getByRole("dialog", { name: "Send feedback" });
  const calls: Request[] = [];

  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/rpc/feedback/send") calls.push(request);
  });
  await signIn(page, PARENT);
  await page.goto(`/inbox?test=${query}`);
  await page.getByRole("button", { name: "Feedback" }).click();
  await expect(dialog).toBeVisible();

  await noteBox.fill("   \t  ");
  await send.click();
  await expect(noteBox).toHaveValue("   \t  ");
  expect(calls).toHaveLength(0);

  let failFirst = true;
  await page.route("**/rpc/feedback/send", async (route) => {
    if (failFirst) {
      failFirst = false;
      await route.fulfill({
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
      });
      return;
    }
    await route.fallback();
  });

  await noteBox.fill(noteText);
  const failedResponse = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/rpc/feedback/send",
  );
  await send.click();
  expect((await failedResponse).status()).toBe(500);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveText(
    "Your note wasn't sent. Check your connection and try again.",
  );
  await expect(noteBox).toHaveValue(noteText);
  expect(calls).toHaveLength(1);

  const savedResponse = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/rpc/feedback/send",
  );
  await send.click();
  expect((await savedResponse).status()).toBe(200);
  expect(calls).toHaveLength(2);
  await expect(dialog).toBeHidden();
  const notifications = page.getByRole("region", { name: "Notifications" });
  await expect(notifications.getByText("Thank you")).toBeVisible();
  await expect(notifications.getByText("Your note was sent.")).toBeVisible();

  await page.getByRole("button", { name: "Feedback" }).click();
  await expect(dialog).toBeVisible();
  await expect(noteBox).toHaveValue("");

  const successfulRequest = calls.at(1);
  if (!successfulRequest) throw new Error("The successful feedback retry was not captured.");
  const rawBody: unknown = JSON.parse(successfulRequest.postData() ?? "null");
  const payload = z
    .object({ json: z.object({ page: z.string(), note: z.string() }).passthrough() })
    .parse(rawBody);
  expect(payload.json.page).toBe("/inbox");
  expect(payload.json.page).not.toContain(query);
  expect(payload.json.note).toBe(noteText.trim());

  const principal: Page = await browser.newPage();
  await signIn(principal, "staff-principal");
  const listResponse = await principal.request.post("/rpc/feedback/list", {
    data: { json: {} },
    headers: { origin: origin() },
  });
  expect(listResponse.status(), await listResponse.text()).toBe(200);
  const feedbackList: unknown = await listResponse.json();
  const listed = z.object({ json: z.array(Feedback) }).parse(feedbackList).json;
  const saved = listed.filter((entry) => entry.note === noteText.trim());
  expect(saved).toHaveLength(1);
  expect(saved[0]?.page).toBe("/inbox");
  expect(saved[0]?.personId).toBe(PARENT);
  await principal.close();
});
