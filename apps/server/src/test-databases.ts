// For the PostgreSQL test suites: per-run database names on the server in CONTROL_DATABASE_URL, and
// cleanup through the server's `postgres` maintenance database. A suite never needs the shared
// control database to exist, and two runs at once never share a control database or a school.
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

/** An instant on the fake school's fixed day (2026-12-09, 10:00 in New York): pin the clock to it. */
export const FAKE_SCHOOL_NOW = "2026-12-09T15:00:00Z";
