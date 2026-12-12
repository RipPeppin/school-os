import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const check = (files: string[], approved = false) => {
  const r = spawnSync("bash", ["scripts/check-sensitive-paths.sh", String(approved)], {
    input: files.map((f) => `${f}\n`).join(""),
    encoding: "utf8",
    cwd: `${import.meta.dirname}/..`,
  });
  return { passed: r.status === 0, out: r.stdout + r.stderr };
};

describe("check-sensitive-paths", () => {
  it("passes a change to ordinary files", () => {
    const { passed, out } = check([
      "modules/home/src/pages/home.tsx",
      "apps/server/src/access.test.ts",
      "apps/server/src/db/seed.ts",
      "apps/web/src/auth.ts",
      "docs/privacy.md",
      "scripts/verify-screen.mjs",
    ]);
    expect(out).toBe("No sensitive files changed.\n");
    expect(passed).toBe(true);
  });

  it.each([
    "apps/server/src/access.ts",
    "apps/server/src/auth.ts",
    "apps/server/src/exports.ts",
    "apps/server/src/db/school-schema.ts",
    "apps/server/drizzle/school/meta/_journal.json",
    ".oxlintrc.json",
    "tsconfig.json",
    "packages/ui/tsconfig.json",
    ".github/workflows/sensitive-paths.yml",
    ".github/CODEOWNERS",
    "scripts/check-sensitive-paths.sh",
    "scripts/architecture.test.ts",
    "scripts/guard/deep/rule.ts",
  ])("holds %s until it is approved", (file) => {
    const held = check(["README.md", file]);
    expect(held.passed).toBe(false);
    expect(held.out).toContain(`\n${file}\n`);
    expect(held.out).not.toContain("README.md");
    expect(check(["README.md", file], true).passed).toBe(true);
  });
});
