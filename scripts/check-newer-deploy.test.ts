import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

const script = resolve(import.meta.dirname, "check-newer-deploy.sh");
let dir = "";
let shas: string[] = [];

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], {
    cwd: dir,
    encoding: "utf8",
  }).trim();

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "newer-deploy-"));
  git("init", "-q");
  shas = ["old", "middle", "new"].map((name) => {
    git("commit", "-q", "--allow-empty", "-m", name);
    return git("rev-parse", "HEAD");
  });
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  git("commit", "-q", "--allow-empty", "-m", "not on main");
  shas.push(git("rev-parse", "HEAD"));
  // Stands in for GitHub: CI's list and the manual deploys, chosen by the workflow in the URL.
  writeFileSync(
    join(dir, "gh"),
    '#!/bin/sh\n[ -z "$FAIL" ] || exit 1\ncase "$2" in\n' +
      '*/ci.yml/*event=push*status=success*) echo "$PASSED" ;;\n' +
      '*/deploy-site.yml/*event=workflow_dispatch*status=success*) echo "$MANUAL" ;;\n' +
      "*) exit 1 ;;\nesac\n",
    { mode: 0o755 },
  );
});
afterAll(() => rmSync(dir, { recursive: true }));

const run = (commit: number, env: { PASSED?: number[]; MANUAL?: number; FAIL?: string }) =>
  spawnSync("bash", [script, shas[commit]!, "deploy-site.yml"], {
    cwd: dir,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}:${process.env["PATH"]}`,
      PASSED: (env.PASSED ?? []).map((i) => shas[i]).join("\n"),
      MANUAL: env.MANUAL === undefined ? "" : shas[env.MANUAL],
      FAIL: env.FAIL ?? "",
    },
  });

it.each([
  ["the newest commit deploys", 2, { PASSED: [0, 1, 2] }, ""],
  ["an older commit deploys while no newer one has passed", 1, { PASSED: [0, 1] }, ""],
  ["an older commit that finishes last is skipped", 0, { PASSED: [2, 0] }, "skip=true\n"],
  ["an older commit doesn't replace a manual deploy", 1, { PASSED: [1], MANUAL: 2 }, "skip=true\n"],
])("%s", (_, commit, env, stdout) => {
  expect(run(commit, env)).toMatchObject({ status: 0, stdout });
});

it("fails, so nothing deploys, when GitHub can't answer or the commit isn't on main", () => {
  expect(run(1, { FAIL: "1" }).status).not.toBe(0);
  expect(run(3, { PASSED: [3] }).status).not.toBe(0);
});
