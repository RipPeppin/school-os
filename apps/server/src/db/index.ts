// Connections: one control database, and one database per school found through it (ADR 0004).
import { eq, sql } from "drizzle-orm";
import { config } from "../config.ts";
import { log } from "../log.ts";
import { drizzle, type NodePgDatabase, type NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { Client, Pool, type PoolConfig } from "pg";
import * as controlSchema from "./control-schema.ts";
import * as schoolSchema from "./school-schema.ts";
import { SerialClient } from "./serial-client.ts";

export { controlSchema, schoolSchema };
export type ControlDb = NodePgDatabase<typeof controlSchema> & { $client: Pool };
/** A school database or a transaction on it: the queries are the same. */
export type SchoolDb = PgDatabase<NodePgQueryResultHKT, typeof schoolSchema>;
type SchoolPool = NodePgDatabase<typeof schoolSchema> & { $client: Pool };

// Production refuses to start without CONTROL_DATABASE_URL (config.ts); this default is for development.
export const CONTROL_DATABASE_URL =
  config.CONTROL_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/school_os_control";

/**
 * Connection limits, so one host serving many schools stays under PostgreSQL's max_connections
 * (100 by default): 5 control + MAX_SCHOOL_POOLS x (8 school + 1 Staff Hub listener) + pg-boss's
 * 10 = 78 at most. 8 per school, not 4, so a 30-student class opening a screen at once queues half
 * as long (docs/development.md#load-tests, issue 449); fewer schools stay open at a time to pay for it.
 * The statement timeout is long enough for a school's migrations and restores.
 */
export const POOL_LIMITS = {
  // A transaction's queries take turns (issue 707).
  Client: SerialClient,
  max: 8,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 120_000,
  idle_in_transaction_session_timeout: 120_000,
  // JIT compiles any plan costed over 100k (a 200k-message search estimate) for ~45 ms to run a 2 ms query.
  options: "-c jit=off",
} satisfies PoolConfig;
export const MAX_SCHOOL_POOLS = 7;
/**
 * An evicted pool closes this long after eviction, so requests already using it can finish. Longer
 * than the app waits for an emergency alert (ALERT_TIMEOUT_MS in apps/web), which saves after its texts.
 */
const RETIRE_AFTER_MS = 6 * 60_000;

/**
 * An idle connection that Postgres drops (a restart, a failover) makes the pool emit "error";
 * with no listener that crashes the whole server. Log it instead: the pool reconnects on next use.
 * While a connection is in use the pool doesn't listen to it. Its holder's next query fails, so
 * there it only has to not crash.
 */
function survivesDrops<T extends { $client: Pool }>(db: T): T {
  db.$client.on("error", (error) => log.error("postgres pool error", { error }));
  db.$client.on("connect", (client) => client.on("error", () => {}));
  return db;
}

export const controlDb: ControlDb = survivesDrops(
  drizzle({
    client: new Pool({ connectionString: CONTROL_DATABASE_URL, ...POOL_LIMITS, max: 5 }),
    schema: controlSchema,
  }),
);

// One bounded pool per school, least recently used last out: past MAX_SCHOOL_POOLS the oldest
// is dropped and closes once its requests have had time to finish.
const pools = new Map<string, SchoolPool>();
const retiring = new Set<Pool>();
export function schoolDb(databaseUrl: string): SchoolPool {
  let db = pools.get(databaseUrl);
  if (db) pools.delete(databaseUrl);
  else
    db = survivesDrops(
      drizzle({
        client: new Pool({ connectionString: databaseUrl, ...POOL_LIMITS }),
        schema: schoolSchema,
      }),
    );
  pools.set(databaseUrl, db); // re-inserting moves it to the most recently used end
  for (const [url, old] of pools) {
    if (pools.size <= MAX_SCHOOL_POOLS) break;
    pools.delete(url);
    retire(old.$client);
    stopListening(url);
  }
  return db;
}

function retire(pool: Pool) {
  retiring.add(pool);
  setTimeout(() => {
    if (retiring.delete(pool)) void pool.end();
  }, RETIRE_AFTER_MS).unref();
}

/** How many school pools are open, for tests. */
export const openSchoolPools = () => pools.size;

export type SchoolConnection = { schoolId: string; db: SchoolDb; hostname?: string };
// shortcut: a school's host and database are looked up once; restart after moving a school.
const byHost = new Map<string, { schoolId: string; databaseUrl: string; hostname: string }>();

/** The school that requests on this host name belong to, or undefined for an unknown host. */
export async function schoolForHost(hostname: string): Promise<SchoolConnection | undefined> {
  let known = byHost.get(hostname);
  if (!known) {
    const [row] = await controlDb
      .select()
      .from(controlSchema.school)
      .where(eq(controlSchema.school.hostname, hostname));
    if (!row) return undefined;
    known = { schoolId: row.id, databaseUrl: row.databaseUrl, hostname: row.hostname };
    byHost.set(hostname, known);
  }
  // Through schoolDb on every request, so an evicted pool is replaced and busy pools stay open.
  return { schoolId: known.schoolId, db: schoolDb(known.databaseUrl), hostname: known.hostname };
}

/** A school by ID with its host name, for background jobs that have no request. */
export async function schoolById(schoolId: string) {
  const [row] = await controlDb
    .select()
    .from(controlSchema.school)
    .where(eq(controlSchema.school.id, schoolId));
  if (!row) throw new Error(`No school ${schoolId}.`);
  return { schoolId, db: schoolDb(row.databaseUrl), hostname: row.hostname };
}

/** Close one school's pool, so its database can be dropped. */
export async function closeSchoolDb(databaseUrl: string) {
  stopListening(databaseUrl);
  await pools.get(databaseUrl)?.$client.end();
  pools.delete(databaseUrl);
}

/** Close every pool, so scripts and tests can exit. */
export async function closeAll() {
  const all = [controlDb.$client, ...[...pools.values()].map((db) => db.$client), ...retiring];
  pools.clear();
  retiring.clear();
  for (const url of [...listening.keys()]) stopListening(url);
  await Promise.all(all.filter((pool) => !pool.ended).map((pool) => pool.end()));
  byHost.clear();
}

/**
 * Receives a payload, or null when notifications may have been missed (the connection dropped or
 * closed), so the receiver can treat everything as changed.
 */
type Notified = (payload: string | null) => void;
type Listening = { client: Client; handlers: Set<Notified>; idle?: ReturnType<typeof setTimeout> };
// At most one LISTEN connection per school database, opened for the first handler and closed a
// while after the last one leaves, when the school's pool is evicted, or on closeAll.
const listening = new Map<string, Listening>();
const IDLE_LISTENER_MS = 30_000;

function stopListening(databaseUrl: string) {
  const entry = listening.get(databaseUrl);
  if (!entry) return;
  listening.delete(databaseUrl);
  clearTimeout(entry.idle);
  void entry.client.end().catch(() => {});
  for (const handler of entry.handlers) handler(null);
}

/**
 * Calls `handler` with every NOTIFY on `channel` in this school's database, until the returned
 * function is called. Undefined when `db` is not a school pool (a transaction, say).
 */
export function listen(db: SchoolDb, channel: string, handler: Notified) {
  const url =
    "$client" in db && db.$client instanceof Pool ? db.$client.options.connectionString : undefined;
  if (!url) return undefined;
  let entry = listening.get(url);
  if (!entry) {
    const client = new Client({ connectionString: url, application_name: "school-os listen" });
    const created: Listening = { client, handlers: new Set() };
    entry = created;
    listening.set(url, created);
    const fail = (error: unknown) => {
      log.error("postgres listener error", { error });
      if (listening.get(url) === created) stopListening(url);
    };
    client.on("error", fail);
    client.on("end", () => listening.get(url) === created && stopListening(url));
    client.on("notification", (message) => {
      for (const notify of created.handlers) notify(message.payload ?? "");
    });
    client
      .connect()
      .then(() => client.query(`listen "${channel.replaceAll('"', '""')}"`))
      .catch(fail);
  }
  const current = entry;
  clearTimeout(current.idle);
  current.handlers.add(handler);
  return () => {
    current.handlers.delete(handler);
    if (current.handlers.size || listening.get(url) !== current) return;
    clearTimeout(current.idle);
    current.idle = setTimeout(() => {
      if (!current.handlers.size && listening.get(url) === current) stopListening(url);
    }, IDLE_LISTENER_MS).unref();
  };
}

/** In an upsert's update, the value the insert proposed for this column. */
export const excluded = (column: { name: string }) => sql.raw(`excluded."${column.name}"`);

/**
 * Writes rows a batch at a time, so one statement stays under PostgreSQL's 65,535 parameters,
 * and writes nothing for no rows (an insert needs at least one).
 */
export async function inBatches<T>(
  rows: T[],
  write: (batch: T[]) => Promise<unknown>,
  size = 2_000,
) {
  for (let i = 0; i < rows.length; i += size)
    // oxlint-disable-next-line no-await-in-loop -- one statement at a time on the transaction's connection
    await write(rows.slice(i, i + size));
}
