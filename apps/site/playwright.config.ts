import { defineConfig } from "@playwright/test";

// The built site (dist/) served by `astro preview`, checked page by page (e2e/accessibility.e2e.ts).
// Build first: `pnpm --filter @school-os/site build`; `pnpm --filter @school-os/site test` does both.
const port = 4391;
const origin = `http://localhost:${port}`;

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  forbidOnly: !!process.env["CI"],
  fullyParallel: true,
  reporter: "list",
  use: { baseURL: origin, locale: "en-US" },
  projects: [
    { name: "light", use: { colorScheme: "light" } },
    { name: "dark", use: { colorScheme: "dark" } },
  ],
  webServer: {
    command: `astro preview --port ${port}`,
    url: origin,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
