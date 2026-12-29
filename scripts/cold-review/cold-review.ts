// The `cold-review` commit status (docs/branch-workflow.md#cold-verifier). No packages here or in
// main.ts: the workflow runs them from main without an install.

export const CONTEXT = "cold-review";

/** Docs (or folders of them) that a check or the website reads, so a change to one can loosen a check or publish a page. */
const READ_BY_CODE = [
  "docs/agents/feature-map.md",
  "docs/features.md",
  "docs/images/screenshots/",
  "docs/usability.md",
];

// Text and pictures in docs/, and three root files by name: server code reads GLOSSARY.md, and agents load
// others as instructions. Anything else is code, even when harmless.
const ROOT_DOCS = ["README.md", "CONTRIBUTING.md", "PRODUCT.md"];
const DOC = /^docs\/(?:[^./][^/]*\/)*[^./][^/]*\.(?:md|png|webp|jpg|svg)$/;
const AGENT_RULES = /(?:^|\/)(?:AGENTS|CLAUDE)(?:\.[^/]*)?\.md$/i;

/** `paths` holds the old and the new name of a renamed file. No paths means something went wrong: not docs. */
export const isDocsOnly = (paths: string[]) =>
  paths.length > 0 &&
  paths.every(
    (p) =>
      (ROOT_DOCS.includes(p) || DOC.test(p)) &&
      !AGENT_RULES.test(p) &&
      !READ_BY_CODE.some((read) => p.startsWith(read)),
  );

export type Verdict = "PASS" | "FIX";
type State = "pending" | "success" | "failure";

/** What the two commands need from git and GitHub. main.ts implements it; the tests fake it. */
export interface Repo {
  /** Every path that differs between `sha` and where it left main. Throws when git can't tell. */
  changedPaths(sha: string): string[];
  /** The newest `cold-review` status on `sha`, and whether a person set it, not the workflow. */
  status(sha: string): { state: string; byPerson: boolean };
  /** The head commit of every open pull request, whatever branch it goes into. */
  openHeads(): string[];
  pullRequest(pr: number): { head: string; base: string; state: string };
  /** Returns the comment's URL. */
  comment(pr: number, body: string): string;
  setStatus(sha: string, state: State, description: string, url?: string): void;
}

/** The workflow's half: green for docs, pending for the rest, and a recorded verdict stays. */
export function check(repo: Repo, sha: string): string {
  const now = repo.status(sha);
  if (now.byPerson) return "A verdict is already recorded for this commit.";
  let docs = false;
  try {
    docs = isDocsOnly(repo.changedPaths(sha));
  } catch (error) {
    // Unsure counts as code. Pending must still be set, or nothing would show on the commit.
    console.error(error);
  }
  const text = docs
    ? "Only docs changed: no cold review needed"
    : "Needs a cold review of this commit, then: pnpm cold-review <PR> <SHA> PASS <notes.md>";
  const state = docs ? "success" : "pending";
  // GitHub takes at most 1000 statuses per commit, and this runs every few minutes.
  if (now.state !== state) repo.setStatus(sha, state, text);
  return text;
}

/** Checks every open pull request. One that fails doesn't stop the others; false when any did. */
export function checkAll(repo: Repo): boolean {
  let ok = true;
  for (const sha of new Set(repo.openHeads())) {
    try {
      console.log(`${sha} ${check(repo, sha)}`);
    } catch (error) {
      console.error(sha, error);
      ok = false;
    }
  }
  return ok;
}

/** The reviewer's half: a note on the pull request, then the status on exactly the reviewed commit. */
export function record(repo: Repo, pr: number, sha: string, verdict: Verdict, notes: string) {
  const { head, base, state } = repo.pullRequest(pr);
  if (state !== "open") throw new Error(`#${pr} is ${state}.`);
  // The status sits on the commit, so a review against another branch would also count for main.
  if (base !== "main")
    throw new Error(`#${pr} goes into ${base}. Point it at main, then review it.`);
  if (sha !== head)
    throw new Error(`Reviewed ${sha}, but the head of #${pr} is now ${head}. Review that commit.`);
  if (notes.trim() === "") throw new Error("The notes are empty: write what the reviewer found.");
  const url = repo.comment(
    pr,
    `${notes.trim()}\n\n**Cold review: ${verdict}** for commit ${sha}\n`,
  );
  repo.setStatus(
    sha,
    verdict === "PASS" ? "success" : "failure",
    verdict === "PASS" ? "PASS for this commit" : "FIX: answer the findings, then review again",
    url,
  );
  return url;
}
