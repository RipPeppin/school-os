import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // `@vitest-environment happy-dom-server` (the web app's screen tests) loads this file.
  resolve: {
    alias: {
      "vitest-environment-happy-dom-server": fileURLToPath(
        new URL("apps/web/src/testing/happy-dom-server.ts", import.meta.url),
      ),
    },
  },
  test: { globalSetup: ["apps/server/src/postgres-setup.ts"] },
});
