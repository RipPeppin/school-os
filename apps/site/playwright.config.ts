import { rmSync } from "node:fs";
import { defineConfig } from "@playwright/test";

// The built site (dist/) and its Worker, served by `wrangler dev` with a local database and no real email.
// Build first: `pnpm --filter @school-os/site build`; `pnpm --filter @school-os/site test` does both.
// Several worktrees share this PC, so a busy port can be swapped: SITE_TEST_PORT=4491.
const port = Number(process.env["SITE_TEST_PORT"] ?? 4391);
const origin = `http://localhost:${port}`;
const state = ".wrangler/e2e";
// An empty database each run. Playwright loads this file again in every test worker; only the first load clears it.
if (!process.env["TEST_WORKER_INDEX"]) rmSync(state, { recursive: true, force: true });

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  forbidOnly: !!process.env["CI"],
  fullyParallel: true,
  reporter: "list",
  use: { baseURL: origin, locale: "en-US" },
  projects: [
    { name: "light", use: { colorScheme: "light" } },
    // The form allows 5 tries a minute, so its journeys run once.
    { name: "dark", use: { colorScheme: "dark" }, testIgnore: "plans.e2e.ts" },
  ],
  webServer: {
    command: `wrangler d1 migrations apply DB --local --persist-to ${state} && wrangler dev --local --port ${port} --persist-to ${state}`,
    url: origin,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
