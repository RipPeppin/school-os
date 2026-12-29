import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { JOBS, jobsFor, problems } from "./ci-jobs.ts";

const app = JOBS.filter((job) => job !== "site");

it.each<[string[], readonly string[]]>([
  [["docs/privacy.md", "CONTRIBUTING.md"], []],
  [["docs/privacy.md", "README.md"], ["test"]],
  // Docs that a check or the website reads.
  [["docs/agents/feature-map.md"], JOBS],
  [["docs/usability.md"], JOBS],
  [["docs/images/screenshots/parent-grades.webp"], JOBS],
  [["AGENTS.md"], JOBS],
  [["apps/server/src/security.test.ts", "apps/server/src/__snapshots__/a.test.ts.snap"], ["test"]],
  [["scripts/ticket/main.ts", ".github/workflows/deploy-site.yml"], ["test"]],
  [[".github/workflows/ci.yml"], JOBS],
  [["scripts/ci-jobs.ts"], JOBS],
  [["scripts/cold-review/cold-review.ts"], JOBS],
  [["apps/site/src/pages/index.astro"], ["test", "site"]],
  [["apps/site/package.json"], JOBS],
  [["apps/web/e2e/journeys.home.e2e.ts"], ["test", "e2e"]],
  [["apps/web/e2e/server.alerts.e2e.ts"], ["test", "e2e-server"]],
  // Helpers that several browser checks share.
  [["apps/web/e2e/sign-in.ts"], app],
  [["apps/web/playwright.config.ts"], app],
  [["modules/home/src/pages/memo.tsx", "docs/privacy.md"], app],
  [["apps/server/src/access.ts", "apps/site/src/pages/index.astro"], JOBS],
  [["modules/new/package.json"], JOBS],
  [["packages/ui/src/styles/tokens.css"], JOBS],
  [["pnpm-lock.yaml"], JOBS],
  [["something/new.ts"], JOBS],
  [[], JOBS],
])("%j needs %j", (paths, jobs) => {
  expect(jobsFor(paths)).toEqual(jobs);
});

it("runs a job for every doc that code reads", () => {
  const root = resolve(import.meta.dirname, "..");
  const read = execFileSync("git", ["ls-files", "*.ts", "*.tsx", "*.mjs", "*.astro"], { cwd: root })
    .toString()
    .split("\n")
    .filter((file) => file !== "" && !file.startsWith("prototypes/"))
    .flatMap((file) =>
      Array.from(
        readFileSync(resolve(root, file), "utf8").matchAll(
          /(?:readFileSync\(|^import )[^\n]*?["'](?:\.\.?\/)*((?:docs\/[\w/.-]+|[A-Z]+)\.\w+)["'?]/gm,
        ),
        (match) => match[1] ?? "",
      ),
    );
  expect(read).toEqual(expect.arrayContaining(["README.md", "docs/usability.md"]));
  expect(read.filter((path) => jobsFor([path]).length === 0)).toEqual([]);
});

it("knows every job in ci.yml, and each one asks it", () => {
  const ci = readFileSync(resolve(import.meta.dirname, "../.github/workflows/ci.yml"), "utf8");
  const jobs = ci.slice(ci.indexOf("\njobs:\n")).split(/\n {2}(?=[\w-]+:\n)/);
  const names = jobs.slice(1).map((job) => job.slice(0, job.indexOf(":")));
  expect(names.toSorted()).toEqual(["changes", "check", ...JOBS].toSorted());
  for (const name of JOBS) {
    expect(jobs[names.indexOf(name) + 1]).toContain(
      `needs: changes\n    if: contains(fromJSON(needs.changes.outputs.jobs), '${name}')\n`,
    );
  }
  expect(ci).toContain(`needs: [changes, ${JOBS.join(", ")}]`);
});

it.each<[string, string[], Record<string, string>, string[]]>([
  ["all passed", [...JOBS], {}, []],
  ["one failed", [...JOBS], { e2e: "failure" }, ["e2e: failure"]],
  ["one was cancelled", [...JOBS], { demo: "cancelled" }, ["demo: cancelled"]],
  ["a needed one was skipped", [...JOBS], { image: "skipped" }, ["image: skipped"]],
  ["the rest weren't needed", ["test"], {}, []],
  ["none were needed", [], {}, []],
  ["one that wasn't needed failed", ["test"], { site: "failure" }, ["site: failure"]],
  ["the list failed", [], { changes: "failure" }, ["The list of jobs to run failed."]],
])("the required check, when %s", (_, needed, results, expected) => {
  const needs = Object.fromEntries(
    JOBS.map((job) => [job, { result: needed.includes(job) ? "success" : "skipped" }]),
  );
  for (const job of JOBS) if (results[job]) needs[job] = { result: results[job] };
  const changes = {
    result: results["changes"] ?? "success",
    outputs: { jobs: JSON.stringify(needed) },
  };
  expect(problems({ changes, ...needs })).toEqual(expected);
});

it("fails the required check's step when a job failed", () => {
  const run = (e2e: string) => {
    const needs = Object.fromEntries(JOBS.map((job) => [job, { result: "success" }]));
    const changes = { result: "success", outputs: { jobs: JSON.stringify(JOBS) } };
    return spawnSync("node", [resolve(import.meta.dirname, "ci-jobs.ts"), "check"], {
      env: { ...process.env, NEEDS: JSON.stringify({ changes, ...needs, e2e: { result: e2e } }) },
    }).status;
  };
  expect(run("success")).toBe(0);
  expect(run("failure")).toBe(1);
});

let dir = "";
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], {
    cwd: dir,
  });
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "ci-jobs-"));
  git("init", "-q");
});
afterAll(() => rmSync(dir, { recursive: true }));

it("reads the change from the merge commit, with both names of a moved file", () => {
  const write = (path: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), "the same long enough text\n".repeat(20));
  };
  const jobs = (event: string, base = "main"): unknown =>
    JSON.parse(
      execFileSync("node", [resolve(import.meta.dirname, "ci-jobs.ts")], {
        cwd: dir,
        encoding: "utf8",
        env: { ...process.env, GITHUB_EVENT_NAME: event, GITHUB_BASE_REF: base },
      }),
    );
  write("apps/web/src/a.md");
  git("add", ".");
  git("commit", "-qm", "base");
  write("docs/ü b.md");
  git("add", ".");
  git("commit", "-qm", "docs");
  expect(jobs("pull_request")).toEqual([]);
  expect(jobs("push")).toEqual(JOBS);
  // Stacked on another branch: pointed at main later, it would keep these checks.
  expect(jobs("pull_request", "feat/other")).toEqual(JOBS);
  git("mv", "apps/web/src/a.md", "docs/a.md");
  git("commit", "-qm", "move");
  expect(jobs("pull_request")).toEqual(app);
});
