// Vitest global setup, run once in the main process before any test file. Without
// CONTROL_DATABASE_URL it points the PostgreSQL suites at the `pnpm db:up` server. If that doesn't
// answer, the run fails, so it can't pass with those suites skipped unless someone asked for that.
import { Client } from "pg";

const DB_UP_URL = "postgres://postgres:postgres@localhost:5432/school_os_control";

export default async function setup() {
  if (process.env["CONTROL_DATABASE_URL"] || process.env["CI"]) return;
  if (process.env["SKIP_DB_TESTS"] === "1") {
    // Not log.ts: this is a message for the developer's terminal, not a server log line.
    process.stderr.write("\n!!! SKIP_DB_TESTS=1: server and screen suites are NOT tested. !!!\n");
    return;
  }
  try {
    await connect(DB_UP_URL);
  } catch (cause) {
    throw new Error(
      "PostgreSQL didn't answer, so the server and screen suites can't run. " +
        `Run \`pnpm db:up\`, or set CONTROL_DATABASE_URL (default ${DB_UP_URL}). ` +
        "To run only the other tests, set SKIP_DB_TESTS=1 and say so in your pull request.",
      { cause },
    );
  }
  // Workers start after this and inherit the environment.
  process.env["CONTROL_DATABASE_URL"] = DB_UP_URL;
}

async function connect(target: string) {
  const server = new URL(target);
  server.pathname = "/postgres";
  // A missing server refuses at once; a busy one can take seconds.
  const client = new Client({
    connectionString: server.toString(),
    connectionTimeoutMillis: 15_000,
  });
  try {
    await client.connect();
  } finally {
    await client.end().catch(() => {});
  }
}
