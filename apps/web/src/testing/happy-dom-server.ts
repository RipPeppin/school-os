// The screen tests' environment (`@vitest-environment happy-dom-server`, aliased in vitest.config.ts):
// happy-dom's page, with the school-os server running in the same process (testing/app.tsx). So
// modules are transformed as on a server (happy-dom's own transform gives `import.meta.url` an http
// address, from which the server can't find its migrations), and Node's fetch classes stay: the
// server needs them, and a browser's hide the cookies that sign the client in.
import { builtinEnvironments } from "vitest/runtime";

const happyDom = builtinEnvironments["happy-dom"];

export default {
  ...happyDom,
  name: "happy-dom-server",
  viteEnvironment: "ssr" as const,
  async setup(global: typeof globalThis, options: Record<string, unknown>) {
    const node = {
      fetch: global.fetch,
      Request: global.Request,
      Response: global.Response,
      Headers: global.Headers,
      AbortController: global.AbortController,
      AbortSignal: global.AbortSignal,
    };
    const env = await happyDom.setup(global, options);
    Object.assign(global, node);
    return env;
  },
};
