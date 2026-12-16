import { expect, test } from "vitest";
import { parseChanges } from "./changes.ts";

const record = (date: string, subject: string, body: string, files: string[]) =>
  `\x1e${date}\x1f${subject}\x1f${body}\n\n${files.join("\n")}\n`;

const log = [
  record(
    "2026-12-16T10:04:36-05:00",
    "Merge pull request #10577 from Today20092/feat/x",
    "feat: show attendance at once",
    ["apps/web/src/main.tsx"],
  ),
  record("2026-12-15T09:00:00-05:00", "fix(grades): keep early work (#10547)", "", [
    "modules/gradebook/a.ts",
  ]),
  record("2026-12-14T09:00:00-05:00", "Merge pull request #10520 from a/b", "perf: batch saves", [
    "apps/server/src/a.ts",
  ]),
  // Left out: a test, a site-only feature, a commit with no pull request, and one too old.
  record("2026-12-16T09:50:14-05:00", "Merge pull request #10579 from a/b", "test: toasts", [
    "apps/web/e2e/a.ts",
  ]),
  record("2026-12-15T09:00:00-05:00", "Merge pull request #10488 from a/b", "feat: landing page", [
    "apps/site/src/pages/index.astro",
  ]),
  record("2026-12-15T09:00:00-05:00", "feat: a direct push", "", ["apps/web/a.ts"]),
  record("2026-08-01T09:00:00-05:00", "Merge pull request #12 from a/b", "feat: old", [
    "apps/web/a.ts",
  ]),
].join("");

test("groups the app's new and updated pull requests by week, newest first", () => {
  expect(parseChanges(log, new Date("2026-12-16T12:00:00Z"))).toEqual([
    {
      monday: "2026-12-14",
      changes: [
        { kind: "new", title: "Show attendance at once", pr: 10577 },
        { kind: "updated", title: "Keep early work", pr: 10547 },
        { kind: "updated", title: "Batch saves", pr: 10520 },
      ],
    },
  ]);
});

test("puts a Sunday in the week that started the Monday before", () => {
  const sunday = record("2026-12-13T09:00:00Z", "Merge pull request #1 from a/b", "feat: a", [
    "modules/a.ts",
  ]);
  expect(parseChanges(sunday, new Date("2026-12-16T12:00:00Z"))[0]?.monday).toBe("2026-12-07");
});

test("shows nothing when there is no history", () => {
  expect(parseChanges("", new Date())).toEqual([]);
});
