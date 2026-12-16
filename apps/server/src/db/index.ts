// Connections: one control database, and one database per school found through it (ADR 0004).
import { eq, sql } from "drizzle-orm";
import { config } from "../config.ts";
import { log } from "../log.ts";
import { drizzle, type NodePgDatabase, type NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { Pool, type PoolConfig } from "pg";
import * as controlSchema from "./control-schema.ts";
import * as schoolSchema from "./school-schema.ts";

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
 * (100 by default): 5 control + MAX_SCHOOL_POOLS x 8 school + pg-boss's 10 = 79 at most.
 * 8 per school, not 4, so a 30-student class opening a screen at once queues half as long
 * (docs/development.md#load-tests, issue 449); fewer schools stay open at a time to pay for it.
 * The statement timeout is long enough for a school's migrations and restores.
 */
export const POOL_LIMITS = {
  max: 8,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 120_000,
  idle_in_transaction_session_timeout: 120_000,
} satisfies PoolConfig;
export const MAX_SCHOOL_POOLS = 8;
/** An evicted pool closes this long after eviction, so requests already using it can finish. */
const RETIRE_AFTER_MS = 60_000;

/**
 * An idle connection that Postgres drops (a restart, a failover) makes the pool emit "error";
 * with no listener that crashes the whole server. Log it instead: the pool reconnects on next use.
 */
function survivesDrops<T extends { $client: Pool }>(db: T): T {
  db.$client.on("error", (error) => log.error("postgres pool error", { error }));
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
  await pools.get(databaseUrl)?.$client.end();
  pools.delete(databaseUrl);
}

/** Close every pool, so scripts and tests can exit. */
export async function closeAll() {
  const all = [controlDb.$client, ...[...pools.values()].map((db) => db.$client), ...retiring];
  pools.clear();
  retiring.clear();
  await Promise.all(all.filter((pool) => !pool.ended).map((pool) => pool.end()));
  byHost.clear();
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
