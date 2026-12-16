import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// The app-shell service worker (apps/web/sw.js, issue 450) on the production build: the app opens with
// the network down, it caches nothing from the server's API, and a deploy replaces the cached shell.
const TEACHER = "staff-math"; // Sara Mansour, teaches Math 7
const SECTION = "section-36"; // Math 7
const NOT_SENT = "Not sent yet — saved on this device";

async function signIn(page: Page, personId: string) {
  const origin = new URL(test.info().project.use.baseURL ?? "").origin;
  const res = await page.request.post("/auth/dev/sign-in", {
    data: { personId },
    headers: { origin },
  });
  expect(res.status(), await res.text()).toBe(200);
}

/** Waits until the worker has cached the shell and controls the page. */
async function shellReady(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/** Every URL path in the page's caches. */
const cachedPaths = (page: Page) =>
  page.evaluate(async () => {
    const paths: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) paths.push(new URL(request.url).pathname);
    }
    return paths;
  });

test("after one visit the app opens offline, with the changes waiting on the device", async ({
  page,
  context,
}) => {
  await signIn(page, TEACHER);
  await page.goto(`/classes/${SECTION}/attendance`);
  const save = page.getByRole("button", { name: /^Save:/ });
  await expect(save).toBeVisible();
  await shellReady(page);

  await context.setOffline(true);
  await page.getByRole("button", { name: "Late" }).last().click();
  await save.click();
  await expect(page.getByText(NOT_SENT)).toBeVisible();

  // A reload with no network opens the app, not the browser's error page, and says why it waits.
  await page.reload();
  await expect(page.getByText("You're offline")).toBeVisible();
  await expect(page.getByText(/Changes saved on this device are kept/)).toBeVisible();

  // The connection returns: the app opens by itself with the change still waiting. The server stays
  // unreachable for it, so it is never sent and the shared records stay as they were.
  await page.route("**/rpc/attendance/take", (route) => route.abort());
  await context.setOffline(false);
  await expect(page.getByText(/^1 change will be sent/)).toBeVisible();
  await expect(save).toBeVisible();
});

test("API, sign-in and file responses never reach the cache", async ({ page }) => {
  await signIn(page, TEACHER);
  await page.goto(`/classes/${SECTION}/attendance`);
  await expect(page.getByRole("button", { name: /^Save:/ })).toBeVisible();
  await shellReady(page);
  const rpc = await page.request.get("/rpc/auth/me");
  expect(rpc.headers()["cache-control"]).toBe("private, no-store");

  const paths = await cachedPaths(page);
  expect(paths).toContain("/");
  for (const path of paths) expect(path).toMatch(/^\/(assets\/[^/]+|[^/]*)$/);
  expect(paths.filter((p) => /^\/(rpc|api|auth|files|calendar|classroom)\b/.test(p))).toEqual([]);
});

test("a deploy replaces the cached shell, and the next load never uses an old one", async ({
  page,
}) => {
  await signIn(page, TEACHER);
  await page.goto("/");
  await shellReady(page);
  const oldCache = await page.evaluate(() => caches.keys());
  expect(oldCache).toHaveLength(1);

  // Online, a load comes from the server even when the cached shell is stale.
  await page.evaluate(async (name) => {
    const cache = await caches.open(name);
    await cache.put(
      "/",
      new Response("<title>old shell</title>", { headers: { "content-type": "text/html" } }),
    );
  }, oldCache[0] ?? "");
  await page.reload();
  await expect(page.getByRole("navigation").first()).toBeVisible();
  await expect(page).not.toHaveTitle("old shell");

  // A deploy: the server now serves a different worker, which installs, drops the old cache and takes over.
  const worker = new URL("../dist/sw.js", import.meta.url);
  const original = readFileSync(worker, "utf8");
  try {
    writeFileSync(
      worker,
      `${original}\n// deploy ${Date.now()}\n`.replace(/shell-[\da-f]+/, "shell-next"),
    );
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      await registration.update();
    });
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(["shell-next"]);
  } finally {
    writeFileSync(worker, original);
  }
  await page.reload();
  await expect(page.getByRole("navigation").first()).toBeVisible();
});

test("a browser that wrongly says offline still opens the app", async ({ page }) => {
  // Chromium can report offline on a working network; only a failed call may show the notice.
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "onLine", { get: () => false }),
  );
  await signIn(page, TEACHER);
  await page.goto("/");
  await expect(page.getByRole("navigation").first()).toBeVisible();
  await expect(page.getByText("You're offline")).toBeHidden();
});

test("after a dropped call on a browser that wrongly says offline, Try again opens the app", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "onLine", { get: () => false }),
  );
  await signIn(page, TEACHER);
  // The first call to the server is dropped; the browser never fires "online" to say it is back.
  let dropped = false;
  await page.route("**/rpc/**", (route) => {
    if (dropped) return route.fallback();
    dropped = true;
    return route.abort();
  });
  await page.goto("/");
  await expect(page.getByText("You're offline")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("navigation").first()).toBeVisible();
});

test("after the app opens, a dropped call on a browser that wrongly says offline shows the notice", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "onLine", { get: () => false }),
  );
  await signIn(page, TEACHER);
  await page.goto("/");
  await expect(page.getByRole("navigation").first()).toBeVisible();
  // A screen that loads without Suspense: its first call is dropped, so its calls wait.
  let dropped = false;
  await page.route("**/rpc/attendance/**", (route) => {
    if (dropped) return route.fallback();
    dropped = true;
    return route.abort();
  });
  await page.goto(`/classes/${SECTION}/attendance`);
  await expect(page.getByText("You're offline")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: /^Save:/ })).toBeVisible();
  await expect(page.getByText("You're offline")).toBeHidden();
});
