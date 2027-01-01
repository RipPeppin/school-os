// `pnpm ticket <command>`: see docs/agents/issue-tracker.md#claiming-with-pnpm-ticket.
import { execFileSync } from "node:child_process";
import { basename, dirname } from "node:path";
import { parseArgs } from "node:util";
import { github } from "./gh.ts";
import {
  attachPr,
  board,
  claim,
  heartbeat,
  HISTORY_FORMAT,
  LEASE_HOURS,
  readHistory,
  reap,
  release,
  TicketError,
  type Board,
  type Deps,
  type History,
  type Lease,
  type Overlap,
  type Related,
} from "./ticket.ts";

const USAGE = `Usage: pnpm ticket <command> [--json]
  next [--map <n>]                 ready, unclaimed tickets, active claims and open PRs
  status                           active and expired claims, overlaps, ready tickets
  claim <n> --scope <paths...> --same-job "<answer>"
                                   claim a ticket for ${LEASE_HOURS} hours
  heartbeat <n>                    renew your claim
  pr <n> <url>                     attach your pull request to your claim
  release <n> [--reason "..."]     release your claim
  reap                             release claims that expired with no open PR
Exit codes: 0 done, 1 error, 2 already claimed, 3 lost a claim race,
4 answer --same-job first.`;

const out = (text: string) => process.stdout.write(`${text}\n`);
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    scope: { type: "string", multiple: true },
    "same-job": { type: "string" },
    map: { type: "string" },
    reason: { type: "string" },
    json: { type: "boolean" },
  },
});
const [command, ...rest] = positionals;

function issueArg(): number {
  const n = Number(rest[0]);
  if (!Number.isInteger(n) || n <= 0) throw new TicketError(`Give an issue number.\n${USAGE}`);
  return n;
}

const top = git("rev-parse", "--show-toplevel");
const deps: Deps = {
  github,
  // One worktree per thread, so its folder names the agent. Only the last two parts are posted.
  agent: process.env["TICKET_AGENT"] ?? `${basename(dirname(top))}/${basename(top)}`,
  branch: git("branch", "--show-current"),
  now: () => new Date(),
};

const leaseLine = (l: Lease) =>
  `#${l.issue}  ${l.agent}  ${l.branch}  until ${l.expiresAt}${l.pr ? `  ${l.pr}` : ""}\n    scope: ${l.scope.join(" ")}`;
const overlapLine = (o: Overlap) => `${o.a} and ${o.b}: ${o.paths.join(" ")}`;
const ASK = `Not claimed yet. First answer: is this the same job as something that exists?
Look above, then in the code and in open and closed tickets and pull requests, and claim again with
  --same-job "<the job in plain words>. Uses <module or pull request>"   or
  --same-job "<the job in plain words>. None found"
For a bug: name the module that owns the rule, and fix it there, not in the screen that showed it.
How to look: docs/branch-workflow.md#same-job`;

/** Merged pull requests that touched these paths in the last 90 days. */
function history(scope: string[]): History {
  return readHistory(
    git(
      "log",
      "origin/main",
      "--first-parent",
      "--since=90 days ago",
      HISTORY_FORMAT,
      "--",
      ...scope,
    ),
  );
}

function printBefore(related: Related[], past: History) {
  for (const r of related)
    out(`Same parent, in progress: #${r.issue} ${r.title} (${r.where}). Is it the same job?`);
  out(
    `${past.merged} merged pull requests touched these files in 90 days, ${past.fixes} of them fixes.${past.newest.length > 0 ? " Newest:" : ""}`,
  );
  for (const title of past.newest) out(`  ${title}`);
}

const section = (title: string, lines: string[]) =>
  out(`${title}\n${lines.length > 0 ? lines.map((l) => `  ${l}`).join("\n") : "  none"}`);

function printBoard(b: Board, frontierFirst: boolean) {
  const frontier = () =>
    section(
      "Ready tickets",
      b.frontier.map((i) => `#${i.number}  ${i.title}`),
    );
  if (frontierFirst) frontier();
  section("Active claims", b.live.map(leaseLine));
  section("Expired claims (pnpm ticket reap)", b.expired.map(leaseLine));
  section(
    "Open pull requests",
    b.pullRequests.map((p) => `#${p.number}  ${p.title}\n    touches: ${p.modules.join(" ")}`),
  );
  section("Overlaps", b.overlaps.map(overlapLine));
  if (!frontierFirst) frontier();
}

function run(): number {
  const emit = (result: unknown, text: () => void) =>
    values.json ? out(JSON.stringify(result, null, 2)) : text();
  switch (command) {
    case "next":
    case "status": {
      const map = values.map === undefined ? undefined : Number(values.map);
      if (map !== undefined && !Number.isInteger(map))
        throw new TicketError("--map takes the map issue's number.");
      const b = board(deps, map);
      emit(b, () => printBoard(b, command === "next"));
      return 0;
    }
    case "claim": {
      const scope = [...(values.scope ?? []), ...rest.slice(1)]
        .flatMap((path) => path.split(","))
        .map((path) => path.trim())
        .filter((path) => path !== "");
      if (scope.length === 0)
        throw new TicketError("Declare what you will touch: --scope <paths...>");
      const past = history(scope);
      const result = claim(deps, issueArg(), scope, values["same-job"]);
      switch (result.kind) {
        case "claimed":
          emit({ ...result, history: past }, () => {
            out(`Claimed #${result.lease.issue} until ${result.lease.expiresAt}.`);
            for (const w of result.warnings) out(`Warning: overlaps ${overlapLine(w)}`);
            printBefore(result.related, past);
          });
          return 0;
        case "refused":
          if (result.reason === "same_job_unanswered") {
            emit({ ...result, history: past }, () => {
              printBefore(result.related, past);
              out(ASK);
            });
            return 4;
          }
          emit(result, () =>
            out(
              result.reason === "open_pr"
                ? `Refused: open pull request ${result.pr} already closes this issue.`
                : `Refused: ${leaseLine(result.lease)}`,
            ),
          );
          return 2;
        case "race_lost":
          emit(result, () => out(`Lost the race; claimed first by ${leaseLine(result.winner)}`));
          return 3;
      }
    }
    case "heartbeat":
      heartbeat(deps, issueArg());
      emit({ ok: true }, () => out(`Renewed for ${LEASE_HOURS} hours.`));
      return 0;
    case "pr": {
      const url = rest[1];
      if (url === undefined)
        throw new TicketError("Give the pull request URL: pnpm ticket pr <n> <url>");
      attachPr(deps, issueArg(), url);
      emit({ ok: true }, () => out("Attached."));
      return 0;
    }
    case "release":
      release(deps, issueArg(), values.reason ?? "released");
      emit({ ok: true }, () => out("Released."));
      return 0;
    case "reap": {
      const reaped = reap(deps);
      emit({ reaped }, () =>
        out(
          reaped.length > 0 ? `Reaped ${reaped.map((n) => `#${n}`).join(" ")}` : "Nothing to reap.",
        ),
      );
      return 0;
    }
    case undefined:
    case "help":
      out(USAGE);
      return 0;
    default:
      out(USAGE);
      return 1;
  }
}

try {
  process.exitCode = run();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
