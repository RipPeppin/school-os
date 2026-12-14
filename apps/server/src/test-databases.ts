// For the PostgreSQL test suites: per-run database names on the server in CONTROL_DATABASE_URL, and
// cleanup through the server's `postgres` maintenance database. A suite never needs the shared
// control database to exist, and two runs at once never share a control database or a school.
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ApiClient } from "@school-os/contract";
import { Client } from "pg";

export function suiteDatabases(suite: string) {
  const base = process.env["CONTROL_DATABASE_URL"] ?? "postgres://localhost/unset";
  const run = `${process.pid}_${Date.now().toString(36)}`;
  const names = new Set<string>();
  const on = (name: string) => {
    const u = new URL(base);
    u.pathname = `/${name}`;
    return u.toString();
  };
  return {
    /** A database for this suite and run; seed or ensureDatabase creates it. */
    url: (name: string) => {
      const db = `school_os_${suite}_${name}_${run}`;
      names.add(db);
      return on(db);
    },
    /** Drops every database `url` named, plus any extra names. */
    async drop(...extra: string[]) {
      const pg = new Client({ connectionString: on("postgres") });
      await pg.connect();
      try {
        for (const db of [...names, ...extra])
          await pg.query(`drop database if exists "${db}" with (force)`);
      } finally {
        await pg.end();
      }
    },
  };
}

/**
 * Vitest global setup, after postgres-setup.ts: a killed or timed-out run can't drop its databases,
 * and hundreds of them slow the shared `pnpm db:up` server, so the next run drops the old ones.
 */
export async function setup() {
  const target = process.env["CONTROL_DATABASE_URL"];
  if (!target || process.env["CI"]) return;
  const server = new URL(target);
  if (server.hostname !== "localhost") return;
  server.pathname = "/postgres";
  // A stalled server fails here rather than holding up the run for good.
  const client = new Client({
    connectionString: server.toString(),
    connectionTimeoutMillis: 15_000,
    query_timeout: 20_000,
  });
  await client.connect();
  try {
    const { rows } = await client.query<{ datname: string }>("select datname from pg_database");
    // A busy server takes seconds for each, so a long backlog clears over several runs.
    const deadline = Date.now() + 20_000;
    for (const { datname } of rows)
      if (Date.now() < deadline && isStaleTestDatabase(datname, Date.now()))
        // Not forced: one still in use, or being dropped by another run, is left alone.
        await client.query(`drop database if exists "${datname}"`).catch(() => {});
  } finally {
    await client.end();
  }
}

/**
 * Whether `name` is a test run's database made over six hours ago, read from the time every suite
 * ends its names with. Development (`school_os_dev_<hash>`) and e2e databases never match.
 */
export function isStaleTestDatabase(name: string, now: number) {
  const [, run = "", stamp = ""] =
    /^school_os_(?!dev_|e2e)[a-z_]+?_((?:\d+_)?(\d{13}|[0-9a-z]{8}))$/.exec(name) ?? [];
  // A digit keeps out a name that only ends in an eight-letter word.
  if (!/\d/.test(run)) return false;
  const at = stamp.length === 13 ? Number(stamp) : parseInt(stamp, 36);
  return at > Date.UTC(2026, 0) && at < now - 6 * 60 * 60 * 1000;
}

/** An instant on the fake school's fixed day (2026-12-09, 10:00 in New York): pin the clock to it. */
export const FAKE_SCHOOL_NOW = "2026-12-09T15:00:00Z";

/** The cookies a response sets, as one Cookie header. */
export const cookieOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

/**
 * Clients of the server under test on `host`, signed in with the development picker as View as does
 * against a local server. A person signs in lazily on their first call, once per `serverAs`.
 * `app` is a function because the test files import the app only once their databases exist.
 */
export function serverAs(
  app: () => { fetch: (request: Request) => Response | Promise<Response> },
  host = "localhost",
) {
  // Promises, so parallel first calls share one sign-in instead of racing several sessions.
  const cookies = new Map<string, Promise<string>>();
  const signIn = async (personId: string) => {
    const res = await app().fetch(
      new Request(`http://${host}/auth/dev/sign-in`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ personId }),
      }),
    );
    return { status: res.status, cookie: cookieOf(res) };
  };
  /** The person's session cookie, signing them in on first use. */
  const cookie = (personId: string) => {
    let value = cookies.get(personId);
    if (value === undefined) {
      value = signIn(personId).then((r) => r.cookie);
      cookies.set(personId, value);
    }
    return value;
  };
  /** A client as this person (none: signed out), sending these extra headers on every call. */
  const as = (personId?: string, headers: Record<string, string> = {}): ApiClient =>
    createORPCClient(
      new RPCLink({
        url: `http://${host}/rpc`,
        fetch: async (request, init) => {
          const req = new Request(request, init);
          if (personId !== undefined) req.headers.set("cookie", await cookie(personId));
          for (const [name, value] of Object.entries(headers)) req.headers.set(name, value);
          return app().fetch(req);
        },
      }),
    );
  return Object.assign(as, { signIn, cookie });
}
