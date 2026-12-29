// Which jobs of .github/workflows/ci.yml a pull request needs, printed as JSON
// (docs/branch-workflow.md#what-a-merge-runs). `check` then decides the required check of that name.
// No packages: CI runs both without an install.
import { execFileSync } from "node:child_process";
import { isDocsOnly } from "./cold-review/cold-review.ts";

export const JOBS = ["test", "e2e", "e2e-server", "screens", "site", "demo", "image"] as const;
type Job = (typeof JOBS)[number];

const allBut = (...skipped: Job[]) => JOBS.filter((job) => !skipped.includes(job));

/**
 * First match wins. Leave a job out only when it cannot read the file. A path not listed here needs no job
 * when it is plain docs, and all of them otherwise.
 */
const RULES: [RegExp, readonly Job[]][] = [
  // scripts/screenshots/shots.test.ts checks the pictures it shows.
  [/^README\.md$/, ["test"]],
  // Vitest files and snapshots: no build or browser check runs them, and the image leaves the tests out.
  // Tailwind does scan every file in apps/ for class names, but a class the app uses is in the app's own code.
  [/\.test\.tsx?$|\/__snapshots__\/[^/]+\.snap$/, ["test"]],
  // Tools agents run by hand, and the workflows that aren't this one. Not cold-review: this file uses its docs list.
  [/^scripts\/(ticket|worktrees)\//, ["test"]],
  [/^\.github\/workflows\/(?!ci\.yml$)/, ["test"]],
  [/^apps\/site\/(src|e2e|public|worker)\//, ["test", "site"]],
  // Browser checks: the file names each Playwright project matches in apps/web/playwright.config.ts.
  [/^apps\/web\/e2e\/(journeys|layout|accessibility|speed)[^/]*\.e2e\.ts$/, ["test", "e2e"]],
  [/^apps\/web\/e2e\/server[^/]*\.e2e\.ts$/, ["test", "e2e-server"]],
  // The website counts the modules by their package.json and shares nothing else with the app.
  [/^modules\/[^/]+\/package\.json$/, JOBS],
  [/^(apps\/(web|server|demo|help)|modules|packages\/(contract|fake-data))\//, allBut("site")],
];

/** `paths` holds the old and the new name of a renamed file. No paths means something went wrong: run them all. */
export function jobsFor(paths: string[]): Job[] {
  if (paths.length === 0) return [...JOBS];
  const needed = new Set(
    paths.flatMap(
      (path) =>
        RULES.find(([pattern]) => pattern.test(path))?.[1] ?? (isDocsOnly([path]) ? [] : JOBS),
    ),
  );
  return JOBS.filter((job) => needed.has(job));
}

/** Why the required check fails, or nothing. `needs` is what GitHub says of the jobs that ran before it. */
export function problems(
  needs: Record<string, { result: string; outputs?: Record<string, string> }>,
): string[] {
  const { changes, ...results } = needs;
  if (changes?.result !== "success") return ["The list of jobs to run failed."];
  const needed: unknown = JSON.parse(changes.outputs?.["jobs"] ?? "");
  if (!Array.isArray(needed)) return ["The list of jobs to run is not a list."];
  return JOBS.flatMap((job) => {
    const result = results[job]?.result ?? "missing";
    const fine = result === "success" || (result === "skipped" && !needed.includes(job));
    return fine ? [] : [`${job}: ${result}`];
  });
}

/** Every path a pull request into main changes, or none for any other run (a push to main, a run by hand). */
function changedPaths(): string[] {
  if (process.env["GITHUB_EVENT_NAME"] !== "pull_request") return [];
  // Into another branch, the diff leaves out that branch's own changes, and the green checks stay on the
  // commit when the pull request is pointed at main later.
  if (process.env["GITHUB_BASE_REF"] !== "main") return [];
  // A pull request checks out its merge commit: parent 1 is main, so HEAD^1..HEAD is the change.
  const args = ["diff", "--name-only", "--no-renames", "-z", "HEAD^1", "HEAD"];
  return execFileSync("git", args, { encoding: "utf8" })
    .split("\0")
    .filter((path) => path !== "");
}

if (import.meta.main) {
  if (process.argv[2] === "check") {
    const found = problems(JSON.parse(process.env["NEEDS"] ?? ""));
    console.log(found.join("\n") || "Every job this change needs passed.");
    if (found.length > 0) process.exitCode = 1;
  } else {
    console.log(JSON.stringify(jobsFor(changedPaths())));
  }
}
