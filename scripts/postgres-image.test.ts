// compose.yaml (production) and CI must run the same PostgreSQL image; `pnpm db:up` reads compose.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const images = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8").match(/(?<=image: )postgres:\S+/g);

test("CI runs the PostgreSQL image compose.yaml pins", () => {
  const [pinned] = images("compose.yaml") ?? [];
  expect(pinned).toMatch(/^postgres:\d+\.\d+-alpine@sha256:[0-9a-f]{64}$/);
  expect(new Set(images(".github/workflows/ci.yml"))).toEqual(new Set([pinned]));
});
