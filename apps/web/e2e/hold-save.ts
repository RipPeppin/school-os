import type { Page } from "@playwright/test";

/** A slow connection: the server makes the next `procedure` save, and its answer waits for `release`. */
export async function holdSave(page: Page, procedure: string) {
  let release = () => {};
  let reportSaved = (_status: number) => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const saved = new Promise<number>((resolve) => {
    reportSaved = resolve;
  });
  await page.route(
    `**/rpc/${procedure}`,
    async (route) => {
      const response = await route.fetch();
      reportSaved(response.status());
      await gate;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  return { saved, release };
}
