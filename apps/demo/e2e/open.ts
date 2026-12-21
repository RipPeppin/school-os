import { expect, type Page } from "@playwright/test";

/** The app inside the demo's frame. */
export const appIn = (page: Page) => page.frameLocator("iframe");

/** Opens the demo at `path` and waits for the app's first screen. */
export async function openDemo(page: Page, path = "/") {
  await page.goto(path);
  await expect(appIn(page).getByRole("main").getByRole("heading").first()).toBeVisible({
    timeout: 45_000,
  });
}

/** Every address the browser asks for outside the demo's own. The demo promises there are none. */
export function outsideRequests(page: Page) {
  const outside: string[] = [];
  page.context().on("request", (request) => {
    const { origin, protocol } = new URL(request.url());
    if (protocol.startsWith("http") && origin !== "http://localhost:4392")
      outside.push(request.url());
  });
  return outside;
}
