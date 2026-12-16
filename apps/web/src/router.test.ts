import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// Issue 444: a page imported statically, or a module the bundler can't prune, puts every screen
// back in the first download. Each would pass every other test, so this check catches them.
it("imports module pages only on demand", () => {
  const staticImports = [
    ...read("./router.tsx").matchAll(/^import \{([^}]*)\} from "@school-os\/module-/gm),
  ].flatMap(([, names = ""]) => names.split(",").map((n) => n.trim()));
  expect(staticImports.filter((name) => !name.startsWith("preload"))).toEqual([]);
});

it("marks every module free of side effects, so unused pages drop out of the first download", () => {
  const modules = readdirSync(new URL("../../../modules", import.meta.url));
  const withSideEffects = modules.filter(
    (m) => JSON.parse(read(`../../../modules/${m}/package.json`)).sideEffects !== false,
  );
  expect(withSideEffects).toEqual([]);
});
