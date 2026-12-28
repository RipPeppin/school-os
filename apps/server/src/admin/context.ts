// What every admin command shares: its error type, finding a school, the host-access audit entry,
// and the schema lock that serializes migrate, upgrade and restore.
import { PersonId } from "@school-os/contract";
import { eq, sql } from "drizzle-orm";
import { record } from "../audit.ts";
import {
  CONTROL_DATABASE_URL,
  controlDb,
  controlSchema,
  schoolDb,
  type SchoolDb,
} from "../db/index.ts";
import { ensureDatabase } from "../db/migrate.ts";

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
// The actor ID on audit entries written by the host operator through this command line, not a person.
// The host operator acts outside any school, so the audit log records a fixed pseudo-person.
export const HOST = PersonId.parse("host");

export class AdminError extends Error {
  readonly reason: string;
  readonly next: string;
  constructor(reason: string, message: string, next: string) {
    super(message);
    this.reason = reason;
    this.next = next;
  }
}

export async function connect(schoolId: string) {
  const [row] = await controlDb
    .select()
    .from(controlSchema.school)
    .where(eq(controlSchema.school.id, schoolId));
  if (!row) {
    throw new AdminError(
      "unknown_school",
      `No school with ID ${schoolId}.`,
      "school-os add-school --id <id> --hostname <host> --name <name>",
    );
  }
  return {
    schoolId,
    databaseUrl: row.databaseUrl,
    db: schoolDb(row.databaseUrl),
    /** What a backup keeps of the control entry: never the database URL, which holds a password. */
    control: { hostname: row.hostname, sessionsRevokedAt: row.sessionsRevokedAt },
  };
}

export async function schoolIds(school?: string) {
  if (school) return [(await connect(school)).schoolId];
  return (await controlDb.select({ id: controlSchema.school.id }).from(controlSchema.school)).map(
    (s) => s.id,
  );
}

export function logHostAccess(db: Pick<SchoolDb, "insert">, schoolId: string, reason: string) {
  return record(db, {
    schoolId,
    actorId: HOST,
    subjectId: schoolId,
    action: "host.accessed",
    reason,
  });
}

/** How many school migrations this database has applied (drizzle's journal table). */
export async function journalLength(db: Pick<SchoolDb, "execute">) {
  const { rows } = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from drizzle.__drizzle_migrations`,
  );
  return rows[0]?.n ?? 0;
}

/** A school's own database on the control database's server, named after its ID. */
export function defaultDatabaseUrl(id: string) {
  const url = new URL(CONTROL_DATABASE_URL);
  url.pathname = `/school_os_${id.replaceAll("-", "_")}`;
  return url.toString();
}

/** Fixed key for the advisory lock that serializes schema changes and restores across processes. */
const SCHEMA_LOCK = 0x5c4001;
/** The same for backup runs, which may go on while a school is migrated or restored. */
export const BACKUP_LOCK = 0x5c4002;

/**
 * Runs `run` while holding the schema lock in the control database, so two starts or CLI runs of
 * migrate, upgrade or restore never change a schema at the same time. A second run is refused.
 */
export async function exclusive<T>(
  command: string,
  run: (lockError: () => Error | undefined, checkLock: () => Promise<void>) => Promise<T>,
  lock = SCHEMA_LOCK,
): Promise<T> {
  await ensureDatabase(CONTROL_DATABASE_URL);
  const client = await controlDb.$client.connect();
  let lost: Error | undefined;
  const remember = (error: Error) => {
    lost = error;
  };
  client.on("error", remember);
  try {
    const { rows } = await client.query<{ ok: boolean }>("select pg_try_advisory_lock($1) as ok", [
      lock,
    ]);
    if (!rows[0]?.ok) {
      throw new AdminError(
        "busy",
        `Another ${lock === SCHEMA_LOCK ? "migrate, upgrade or restore" : command} is running, so ${command} did not start. Nothing was changed.`,
        `Wait for it to finish, then run school-os ${command} again.`,
      );
    }
    let result: T;
    try {
      result = await run(
        () => lost,
        async () => {
          if (lost) throw lost;
          try {
            await client.query("select 1");
          } catch (error) {
            lost = error instanceof Error ? error : new Error("Could not check the advisory lock");
            throw lost;
          }
        },
      );
    } finally {
      if (!lost) {
        try {
          await client.query("select pg_advisory_unlock($1)", [lock]);
        } catch (error) {
          // A connection failure can reject the in-flight query before it emits an error event.
          lost = error instanceof Error ? error : new Error("Could not release the advisory lock");
        }
      }
    }
    if (lost) throw lost;
    return result;
  } finally {
    client.removeListener("error", remember);
    client.release(lost);
  }
}
