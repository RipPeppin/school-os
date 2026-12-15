import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { groupIcons } from "./feature-icons.ts";
import { parseFeatures } from "./features.ts";

const markdown = readFileSync(new URL("../../../../docs/features.md", import.meta.url), "utf8");

test("reads every feature group in docs/features.md, with its status", () => {
  const { core, modules } = parseFeatures(markdown);
  expect(core[0]?.title).toBe("Platform");
  expect(modules.map((group) => group.title)).toContain("Islamic calendar");
  const all = [...core, ...modules].flatMap((group) => group.features);
  expect(all.length).toBeGreaterThan(100);
  expect(all.some((feature) => feature.working)).toBe(true);
  expect(all.every((feature) => feature.name && feature.description)).toBe(true);
  expect(all.some((feature) => feature.description.includes("]("))).toBe(false);
});

test("refuses a row without a status", () => {
  const broken =
    "## Core\n\n### Platform\n\n| Feature | What it does | Status |\n|---|---|---|\n| A | B | Soon |\n";
  expect(() => parseFeatures(broken)).toThrow(/Working or Planned/);
});

test("gives every feature group its own icon", () => {
  const { core, modules } = parseFeatures(markdown);
  const ids = [...core, ...modules].map((group) => group.id);
  expect(ids.filter((id) => !groupIcons[id])).toEqual([]);
  const icons = ids.map((id) => groupIcons[id]);
  expect(new Set(icons).size).toBe(icons.length);
});
