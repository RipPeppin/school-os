// Node loader hook: apps/server's `pg` is the demo's PGlite stand-in while the seed runs.
import { registerHooks } from "node:module";

registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "pg"
      ? { url: new URL("../src/server/pg.ts", import.meta.url).href, shortCircuit: true }
      : next(specifier, context),
});
