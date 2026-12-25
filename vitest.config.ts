import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// These suites measure wall-clock budgets on a single PostgreSQL server. Seeding
// another database during either measurement tests the setup traffic instead.
const timed = ["apps/server/src/search-quality.test.ts", "apps/server/src/jobs.test.ts"];

export default defineConfig({
  // `@vitest-environment happy-dom-server` (the web app's screen tests) loads this file.
  resolve: {
    alias: {
      "vitest-environment-happy-dom-server": fileURLToPath(
        new URL("apps/web/src/testing/happy-dom-server.ts", import.meta.url),
      ),
    },
  },
  test: {
    globalSetup: ["apps/server/src/postgres-setup.ts", "apps/server/src/test-databases.ts"],
    projects: [
      {
        extends: true,
        test: {
          name: "app",
          include: [...configDefaults.include, ...timed.map((file) => "!" + file)],
        },
      },
      {
        extends: true,
        test: {
          name: "timing",
          include: timed,
          sequence: { groupOrder: 1 },
          fileParallelism: false,
        },
      },
    ],
    // A developer's PC shares its CPU and PostgreSQL with other threads' runs; one worker per CPU
    // thread and the default 5 s limit time out there. CI has its own machine and keeps the defaults.
    ...(process.env["CI"] ? {} : { maxWorkers: 4, testTimeout: 30_000, hookTimeout: 60_000 }),
  },
});
