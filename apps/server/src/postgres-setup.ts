// Vitest global setup, run once in the main process before any test file. Without
// CONTROL_DATABASE_URL it points the PostgreSQL suites at the `pnpm db:up` server when one answers;
// with neither it warns here, because Vitest hides console output from skipped suites in workers,
// or fails when apps/server has changed against origin/main.
import { spawnSync } from "node:child_process";
import { Client } from "pg";

const DB_UP_URL = "postgres://postgres:postgres@localhost:5432/school_os_control";

export default async function setup() {
  if (process.env["CONTROL_DATABASE_URL"] || process.env["CI"]) return;
  if (await answers(DB_UP_URL)) {
    // Workers start after this and inherit the environment.
    process.env["CONTROL_DATABASE_URL"] = DB_UP_URL;
    return;
  }
  // Changed server code must not pass on skipped suites; frontend-only work may skip them.
  const changed = changedServerFiles();
  if (changed.length) {
    throw new Error(
      "No PostgreSQL, but these server files differ from origin/main, " +
        "so their suites can't be skipped:\n" +
        `  ${changed.join("\n  ")}\n` +
        `Run \`pnpm db:up\`, or set CONTROL_DATABASE_URL (default ${DB_UP_URL}), ` +
        "then run the tests again.",
    );
  }
  // Not log.ts: this is a message for the developer's terminal, not a server log line.
  process.stderr.write(
    "\n!!! Server suites SKIPPED: no PostgreSQL, so server changes are NOT tested. !!!\n" +
      `!!! Run \`pnpm db:up\`, or set CONTROL_DATABASE_URL (default ${DB_UP_URL}). !!!\n`,
  );
}

/** apps/server files changed against origin/main: committed, staged, unstaged or new. */
function changedServerFiles(): string[] {
  const git = (...args: string[]) => {
    const run = spawnSync("git", args, { encoding: "utf8" });
    return run.status === 0 ? run.stdout.split("\n").filter(Boolean) : [];
  };
  // shortcut: without an origin/main ref (a fresh clone of a fork) nothing counts as changed.
  const base = git("merge-base", "origin/main", "HEAD")[0];
  if (!base) return [];
  return [
    ...new Set([
      ...git("diff", "--name-only", base, "--", "apps/server"),
      ...git("ls-files", "--others", "--exclude-standard", "--", "apps/server"),
    ]),
  ];
}

async function answers(target: string) {
  const server = new URL(target);
  server.pathname = "/postgres";
  const client = new Client({ connectionString: server.toString(), connectionTimeoutMillis: 2000 });
  try {
    await client.connect();
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}
