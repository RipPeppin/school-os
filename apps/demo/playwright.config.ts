import { defineConfig, devices } from "@playwright/test";

// The built demo (dist/), served as plain files with the policy Cloudflare will send.
// Build first: `pnpm --filter @school-os/demo build`; `pnpm --filter @school-os/demo test` does both.
const origin = "http://localhost:4392";

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  forbidOnly: !!process.env["CI"],
  fullyParallel: true,
  // Each test holds a whole PostgreSQL in its page.
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    baseURL: origin,
    locale: "en-US",
    timezoneId: "America/New_York",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { viewport: { width: 1280, height: 850 } } },
    { name: "phone", testMatch: "demo.e2e.ts", use: { ...devices["Pixel 7"] } },
    { name: "firefox", testMatch: "demo.e2e.ts", use: { ...devices["Desktop Firefox"] } },
    { name: "safari", testMatch: "demo.e2e.ts", use: { ...devices["Desktop Safari"] } },
    { name: "iphone", testMatch: "demo.e2e.ts", use: { ...devices["iPhone 15"] } },
  ],
  webServer: {
    command: "vite preview",
    url: origin,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
