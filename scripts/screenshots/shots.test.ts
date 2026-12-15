import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { SHOTS } from "./shots.ts";

const files = SHOTS.map((shot) => shot.file);

test("every screenshot gets its own file", () => {
  expect(new Set(files).size).toBe(files.length);
});

test("the README shows only screenshots that `pnpm screenshots` makes", () => {
  const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
  const used = [...readme.matchAll(/docs\/images\/screenshots\/([\w.-]+)/g)].map((m) => m[1]);
  expect(used.length).toBeGreaterThan(0);
  for (const file of used) expect(files).toContain(file);
});
