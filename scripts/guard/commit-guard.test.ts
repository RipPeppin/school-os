import { describe, expect, it } from "vitest";
import { driftWarnings, gitCommits, signsOff } from "./commit-guard.ts";

const signed = (command: string) => gitCommits(command).every(signsOff);

describe("commit guard", () => {
  it("finds git commit anywhere in a command, after global options", () => {
    expect(gitCommits("pnpm check && git -C ../x commit -s -m 'a'")).toEqual([["-s", "-m", "'a'"]]);
    expect(gitCommits("git status; git log")).toEqual([]);
    expect(gitCommits('echo "git commit"')).toEqual([]);
  });

  it("accepts -s, --signoff and short-flag groups", () => {
    expect(signed('git commit -s -m "fix: x"')).toBe(true);
    expect(signed("git commit --signoff --amend --no-edit")).toBe(true);
    expect(signed('git commit -asm "fix: x"')).toBe(true);
    expect(signed("git add . && git commit -sF msg.txt")).toBe(true);
  });

  it("rejects commits without a sign-off", () => {
    expect(signed('git commit -m "fix: x"')).toBe(false);
    expect(signed("git commit --amend --no-edit")).toBe(false);
    // `-ms`: the s is the message, not a flag.
    expect(signed("git commit -ms")).toBe(false);
    expect(signed('git commit -s -m "a" && git commit -m "b"')).toBe(false);
  });

  it("warns when a schema changes without a migration", () => {
    expect(driftWarnings(["apps/server/src/db/school-schema.ts"])).toHaveLength(1);
    expect(
      driftWarnings([
        "apps/server/src/db/school-schema.ts",
        "apps/server/drizzle/school/0007_x.sql",
      ]),
    ).toEqual([]);
  });

  it("warns when routes change without the layout check's screens", () => {
    expect(driftWarnings(["apps/web/src/router.tsx"])).toHaveLength(1);
    expect(driftWarnings(["apps/web/src/router.tsx", "apps/web/e2e/layout.e2e.ts"])).toEqual([]);
    expect(driftWarnings(["docs/development.md"])).toEqual([]);
  });
});
