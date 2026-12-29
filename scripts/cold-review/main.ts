// `pnpm cold-review`: see docs/branch-workflow.md#cold-verifier. The workflow runs `check`.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { checkAll, CONTEXT, record, type Repo } from "./cold-review.ts";

const USAGE = `Usage: pnpm cold-review <PR> <reviewed commit, all 40 characters> <PASS|FIX> <notes.md>`;

// execFileSync passes arguments without a shell, so names and notes can't run anything.
const run = (command: string, ...args: string[]) =>
  execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 256 * 1024 * 1024,
  });
const api = (path: string, ...args: string[]) =>
  run("gh", "api", `repos/{owner}/{repo}/${path}`, ...args).trim();

const isSha = (text: string | undefined) => text !== undefined && /^[0-9a-f]{40}$/.test(text);

const repo: Repo = {
  changedPaths: (sha) => {
    // Fetched as data, never checked out. --no-renames lists a moved file under both names.
    run("git", "fetch", "--quiet", "origin", sha);
    const names = ["--no-renames", "--name-only", "-z"];
    // --merge-base fails on a history with two starting points; `main...sha` would silently pick one.
    const result = run("git", "diff", "--merge-base", ...names, "origin/main", sha);
    // Also what its commits touched and undid: it reverts that work once another branch brings it to main.
    const commits = run("git", "log", "-c", "--format=", ...names, `origin/main..${sha}`);
    return `${result}\0${commits}`.split("\0").filter((path) => path !== "");
  },
  status: (sha) => {
    const [state = "", creator = ""] = api(
      `commits/${sha}/statuses?per_page=100`,
      "--jq",
      `[.[] | select(.context == "${CONTEXT}")][0] | "\\(.state // "") \\(.creator.type // "")"`,
    ).split(" ");
    return { state, byPerson: creator === "User" };
  },
  openHeads: () =>
    api("pulls?state=open&per_page=100", "--paginate", "--jq", ".[].head.sha")
      .split("\n")
      .filter((sha) => isSha(sha)),
  pullRequest: (pr) => {
    const [head = "", state = "", base = ""] = api(
      `pulls/${pr}`,
      "--jq",
      '[.head.sha, .state, .base.ref] | join(" ")',
    ).split(" ");
    return { head, state, base };
  },
  comment: (pr, body) => api(`issues/${pr}/comments`, "-f", `body=${body}`, "--jq", ".html_url"),
  setStatus: (sha, state, description, url) => {
    api(
      `statuses/${sha}`,
      ...["-f", `state=${state}`, "-f", `context=${CONTEXT}`, "-f", `description=${description}`],
      ...(url === undefined ? [] : ["-f", `target_url=${url}`]),
    );
  },
};

try {
  const [first, sha, verdict, notes, ...extra] = process.argv.slice(2);
  if (first === "check" && sha === undefined) {
    if (!checkAll(repo)) process.exitCode = 1;
  } else if (
    first !== undefined &&
    /^[1-9]\d*$/.test(first) &&
    sha !== undefined &&
    isSha(sha) &&
    (verdict === "PASS" || verdict === "FIX") &&
    notes !== undefined &&
    extra.length === 0
  ) {
    console.log(record(repo, Number(first), sha, verdict, readFileSync(notes, "utf8")));
  } else throw new Error(USAGE);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
