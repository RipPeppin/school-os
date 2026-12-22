import { expect, test, type Page } from "@playwright/test";

/**
 * Signs `page` in as a fake person through the server's development picker, as View as does; the
 * session cookie lands in the page's context. `language` is this device's choice before the page loads.
 */
export async function signIn(page: Page, personId: string, language = "en") {
  // The resize journey changes this teacher's saved language, which every page they have open follows.
  if (personId === "staff-arabic")
    expect(test.info().title, "staff-arabic is only for the resize journey").toContain("resizes");
  const origin = new URL(test.info().project.use.baseURL ?? "").origin;
  const res = await page.request.post("/auth/dev/sign-in", {
    data: { personId },
    headers: { origin },
  });
  expect(res.status(), await res.text()).toBe(200);
  await page.addInitScript((lng) => localStorage.setItem("language", lng), language);
}
