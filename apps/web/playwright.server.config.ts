import { defineConfig } from "@playwright/test";

// The production build (VITE_API=server) served by the real apps/server, as the Docker image runs it, on
// PostgreSQL seeded with the fake school (docs/development.md#run-it-on-the-server). The suite gets its own
// control and school databases on the shared server, so re-seeding never wipes another worktree's school.
const port = 4292;
const base = new URL(
  process.env["CONTROL_DATABASE_URL"] ??
    "postgres://postgres:postgres@localhost:5432/school_os_control",
);
const database = (name: string) => Object.assign(new URL(base), { pathname: `/${name}` }).href;
const origin = `http://localhost:${port}`;

export default defineConfig({
  testDir: "e2e",
  testMatch: "server*.e2e.ts",
  forbidOnly: !!process.env["CI"],
  // One school database: specs change shared records, so they run one at a time.
  workers: 1,
  reporter: "list",
  use: { baseURL: origin, locale: "en-US", viewport: { width: 1280, height: 800 } },
  webServer: {
    // E2E_PREBUILT=1 serves the dist/server that CI already built. Seeding first wipes the last run's changes.
    command: [
      ...(process.env["E2E_PREBUILT"] ? [] : ["vite build --outDir dist/server --emptyOutDir"]),
      "node --env-file=../server/dev.env ../server/src/db/seed.ts",
      "node --env-file=../server/dev.env ../server/src/main.ts",
    ].join(" && "),
    url: `${origin}/health`,
    env: {
      VITE_API: "server",
      CONTROL_DATABASE_URL: database("school_os_e2e_control"),
      SEED_DATABASE_URL: database("school_os_e2e"),
      SEED_HOSTNAME: "localhost",
      PORT: String(port),
      WEB_ROOT: "dist/server",
      FILE_STORAGE_DIR: "dist/e2e-files",
      TRUSTED_ORIGINS: origin,
    },
    // Always start fresh: a server left running would test an old build and old data.
    reuseExistingServer: false,
    timeout: 240_000,
  },
});
