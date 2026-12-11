import { defineConfig } from "@playwright/test";

// The built app in fake-data mode. Speed bar (docs/usability.md) at desktop and phone width;
// the layout check sets its own widths.
const port = 4291;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env["CI"],
  // CI runners are given to this job alone, so use every core (the default is half).
  ...(process.env["CI"] ? { workers: "100%" } : {}),
  reporter: "list",
  use: { baseURL: `http://localhost:${port}`, locale: "en-US" },
  projects: [
    {
      name: "desktop",
      testMatch: "speed.e2e.ts",
      use: { viewport: { width: 1280, height: 800 } },
    },
    {
      name: "phone",
      testMatch: "speed.e2e.ts",
      use: { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true },
    },
    // Each screen is its own test, so the screens run side by side.
    // Keyboard checks (accessibility.e2e.ts) ride along, so `pnpm check:layout` and CI run them too.
    {
      name: "layout",
      testMatch: ["layout.e2e.ts", "accessibility.e2e.ts"],
      fullyParallel: true,
    },
    // Multi-step journeys across roles (issue 321). Each test is one page session.
    {
      name: "journeys",
      testMatch: "journeys.e2e.ts",
      fullyParallel: true,
      // A journey builds the fake school once and switches people many times; give each step room.
      expect: { timeout: 20_000 },
      use: { viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    // E2E_PREBUILT=1 serves the dist/ that `pnpm build` already made, so CI builds the app once.
    command: process.env["E2E_PREBUILT"]
      ? `vite preview --port ${port} --strictPort`
      : `vite build && vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    // Always start fresh: a server left running would test an old build.
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
