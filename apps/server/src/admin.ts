// `school-os`: the admin command line (ADR 0008) for people and agents. Every command returns one
// result object; `--json` prints it, failures print {reason, message, next}. Commands that touch a
// school's data log a `host.accessed` audit entry in that school (ADR 0007).
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { hasRole, PersonId } from "@school-os/contract";
import { eq, inArray, sql } from "drizzle-orm";
import { record } from "./audit.ts";
import {
  CONTROL_DATABASE_URL,
  controlDb,
  controlSchema,
  schoolDb,
  schoolSchema,
  type SchoolDb,
} from "./db/index.ts";
import {
  ensureDatabase,
  migrateControl,
  migrateSchool,
  readJournal,
  SCHOOL_MIGRATIONS,
} from "./db/migrate.ts";
import { createStorage } from "./storage.ts";
import * as z from "zod";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
// The actor ID on audit entries written by the host operator through this command line, not a person.
// The host operator acts outside any school, so the audit log records a fixed pseudo-person.
const HOST = PersonId.parse("host");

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
  return { schoolId, databaseUrl: row.databaseUrl, db: schoolDb(row.databaseUrl) };
}

async function schoolIds(school?: string) {
  if (school) return [(await connect(school)).schoolId];
  return (await controlDb.select({ id: controlSchema.school.id }).from(controlSchema.school)).map(
    (s) => s.id,
  );
}

function logHostAccess(db: Pick<SchoolDb, "insert">, schoolId: string, reason: string) {
  return record(db, {
    schoolId,
    actorId: HOST,
    subjectId: schoolId,
    action: "host.accessed",
    reason,
  });
}

export async function install() {
  await migrateControl();
  return { message: "The control database is ready. Add a school with `school-os add-school`." };
}

export async function addSchool(opts: {
  id: string;
  hostname: string;
  name: string;
  databaseUrl: string;
}) {
  const existing = await controlDb
    .select()
    .from(controlSchema.school)
    .where(eq(controlSchema.school.id, opts.id));
  if (existing.length) {
    throw new AdminError("school_exists", `School ${opts.id} already exists.`, "school-os migrate");
  }
  await ensureDatabase(opts.databaseUrl);
  await migrateSchool(opts.databaseUrl);
  await schoolDb(opts.databaseUrl)
    .insert(schoolSchema.school)
    .values({
      id: opts.id,
      name: opts.name,
      shortName: opts.name,
      accentHue: 250,
      timeZone: "UTC",
      // The school changes these in its settings.
      scoreScale: [
        { label: "A", min: 90 },
        { label: "B", min: 80 },
        { label: "C", min: 70 },
        { label: "D", min: 60 },
        { label: "F", min: 0 },
      ],
    });
  await controlDb
    .insert(controlSchema.school)
    .values({ id: opts.id, hostname: opts.hostname, databaseUrl: opts.databaseUrl });
  return { message: `Added ${opts.id} on ${opts.hostname}.`, school: { id: opts.id } };
}

export async function migrate() {
  await migrateControl();
  const schools = [];
  for (const id of await schoolIds()) {
    const { db, databaseUrl } = await connect(id);
    await migrateSchool(databaseUrl);
    await logHostAccess(db, id, "migrate");
    schools.push({ id });
  }
  return { message: `Migrated ${schools.length} school database(s).`, schools };
}

type BackupFile = {
  format: 1;
  schoolId: string;
  takenAt: string;
  tables: Record<string, Row[]>;
  /** File-storage keys at backup time; the files stay in storage. */
  files: string[];
  /** Migrations applied when the backup was taken; an upgrade rollback restores to this schema. */
  migrations?: number;
};

/** How many school migrations this database has applied (drizzle's journal table). */
async function journalLength(db: Pick<SchoolDb, "execute">) {
  const { rows } = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from drizzle.__drizzle_migrations`,
  );
  return rows[0]?.n ?? 0;
}

type Row = Record<string, unknown>;
/** Sessions, OAuth tokens, unused sign-in links and push keys: never part of a school's export. */
const SIGN_IN_TABLES = /^(auth_|push_subscription$)/;
const quote = (name: string) => sql.identifier(name);

async function publicTables(db: Pick<SchoolDb, "execute">) {
  const { rows } = await db.execute<{ name: string }>(
    sql`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`,
  );
  return rows.map((r) => r.name);
}

export async function backup(opts: {
  school?: string | undefined;
  dir: string;
  reason?: "backup" | "export";
}) {
  await mkdir(opts.dir, { recursive: true });
  const storage = createStorage();
  const schools = [];
  for (const id of await schoolIds(opts.school)) {
    const { db } = await connect(id);
    await logHostAccess(db, id, opts.reason ?? "backup");
    const takenAt = new Date().toISOString();
    const { tables, migrations } = await db.transaction(
      async (tx) => {
        const out: Record<string, Row[]> = {};
        for (const name of await publicTables(tx)) {
          if (opts.reason === "export" && SIGN_IN_TABLES.test(name)) continue;
          const { rows } = await tx.execute<{ rows: Row[] }>(
            sql`select coalesce(json_agg(t), '[]'::json) as rows from ${quote(name)} t`,
          );
          out[name] = rows[0]?.rows ?? [];
        }
        return { tables: out, migrations: await journalLength(tx) };
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
    const files = await storage.list(id);
    const content: BackupFile = { format: 1, schoolId: id, takenAt, tables, files, migrations };
    const file = resolve(join(opts.dir, `${id}-${takenAt.replaceAll(":", "-")}.json`));
    await writeFile(file, JSON.stringify(content));
    schools.push({ id, file, files });
  }
  return { message: `Backed up ${schools.length} school(s) to ${opts.dir}.`, schools };
}

function isBackup(v: unknown): v is BackupFile {
  return typeof v === "object" && v !== null && "format" in v && v.format === 1;
}

export async function restore(opts: {
  file: string;
  yes?: boolean | undefined;
  /** Rebuild the schema the backup was taken at, not the current one (upgrade rollback). */
  atBackupVersion?: boolean;
  migrationsFolder?: string | undefined;
}) {
  if (!opts.yes) {
    throw new AdminError(
      "confirmation_required",
      "Restore replaces all of the school's data with the backup.",
      `school-os restore --file ${opts.file} --yes`,
    );
  }
  const content: unknown = JSON.parse(await readFile(opts.file, "utf8"));
  if (!isBackup(content)) {
    throw new AdminError(
      "bad_backup",
      `${opts.file} is not a school-os backup.`,
      "school-os backup",
    );
  }
  const backupFile = content;
  const { db, databaseUrl, schoolId } = await connect(backupFile.schoolId);
  await assertCanPauseForeignKeys(db);
  // Set the current data aside instead of dropping it, so a restore that fails puts it back.
  const aside = (schema: string) => quote(`${schema}_before_restore`);
  const schemas = new Set(
    (
      await db.execute<{ name: string }>(
        sql`select schema_name as name from information_schema.schemata where schema_name in ('drizzle', 'public_before_restore', 'drizzle_before_restore')`,
      )
    ).rows.map((r) => r.name),
  );
  // Data set aside by an interrupted restore may be the only copy of the old data: never drop it.
  const leftOver = ["public_before_restore", "drizzle_before_restore"].filter((n) =>
    schemas.has(n),
  );
  if (leftOver.length) {
    throw new AdminError(
      "interrupted_restore",
      `${schoolId} still has ${leftOver.join(" and ")} from an earlier restore that did not finish. It may hold the only copy of the old data. Nothing was changed.`,
      `Inspect ${leftOver.join(" and ")} in ${schoolId}'s database, then rename or drop it before you restore again.`,
    );
  }
  const hasDrizzle = schemas.has("drizzle");
  await db.execute(sql`alter schema public rename to ${aside("public")}`);
  if (hasDrizzle) await db.execute(sql`alter schema drizzle rename to ${aside("drizzle")}`);
  try {
    await db.execute(sql`create schema public`);
    await rebuild();
  } catch (error) {
    try {
      await db.execute(sql`drop schema if exists public cascade`);
      await db.execute(sql`drop schema if exists drizzle cascade`);
      await db.execute(sql`alter schema ${aside("public")} rename to public`);
      if (hasDrizzle) await db.execute(sql`alter schema ${aside("drizzle")} rename to drizzle`);
    } catch (rollbackError) {
      throw new AdminError(
        "rollback_failed",
        `Restore failed (${errorText(error)}), and putting ${schoolId}'s old data back also failed (${errorText(rollbackError)}). The old data is in public_before_restore.`,
        `Rename public_before_restore (and drizzle_before_restore) back to public (and drizzle) in ${schoolId}'s database by hand.`,
      );
    }
    throw new AdminError(
      "restore_failed",
      `Restore failed, and ${schoolId} keeps the data it had before: ${errorText(error)}`,
      "Check the backup file, then run the restore again.",
    );
  }
  await db.execute(sql`drop schema ${aside("public")} cascade`);
  if (hasDrizzle) await db.execute(sql`drop schema ${aside("drizzle")} cascade`);
  await logHostAccess(db, schoolId, "restore");
  return { message: `Restored ${schoolId} from ${backupFile.takenAt}.`, school: { id: schoolId } };

  // Rebuild the schema at the current version, then load rows by column name: columns added since
  // the backup take their defaults, so an older backup restores into a newer server.
  async function rebuild() {
    await migrateSchool(databaseUrl, {
      folder: opts.migrationsFolder,
      upTo: opts.atBackupVersion ? backupFile.migrations : undefined,
    });
    await db.transaction(async (tx) => {
      // shortcut: replica role skips foreign-key order and needs a superuser; sort tables instead if hosts run without one.
      await tx.execute(sql`set local session_replication_role = replica`);
      for (const [name, rows] of Object.entries(backupFile.tables)) {
        if (!rows.length) continue;
        const { rows: cols } = await tx.execute<{ name: string }>(
          sql`select column_name as name from information_schema.columns where table_schema = 'public' and table_name = ${name}`,
        );
        const present = new Set(Object.keys(rows[0] ?? {}));
        const list = sql.join(
          cols.filter((c) => present.has(c.name)).map((c) => quote(c.name)),
          sql`, `,
        );
        await tx.execute(
          sql`insert into ${quote(name)} (${list}) select ${list} from json_populate_recordset(null::${quote(name)}, ${JSON.stringify(rows)}::json)`,
        );
      }
    });
  }
}

/** Loading rows with foreign-key checks paused needs a superuser; find out before touching data. */
async function assertCanPauseForeignKeys(db: SchoolDb) {
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
    });
  } catch (error) {
    throw new AdminError(
      "needs_superuser",
      `Restore pauses foreign-key checks while it loads rows, which needs a database superuser: ${errorText(error)}`,
      "Run the restore with a superuser's database URL. Nothing was changed.",
    );
  }
}

/** Backs up every school, migrates, and restores every school if any migration fails. */
export async function upgrade(opts: {
  dir: string;
  migrateSchool?: (schoolId: string) => Promise<void>;
  /** This release's school migrations; tests point it at a broken copy. */
  migrationsFolder?: string;
}) {
  const before = await backup({ dir: opts.dir });
  const folder = opts.migrationsFolder;
  const run =
    opts.migrateSchool ??
    (async (id: string) => migrateSchool((await connect(id)).databaseUrl, { folder }));
  // Schools this upgrade reached, the failing one included. The rest never changed, so they keep
  // anything written since the backup.
  const reached: typeof before.schools = [];
  try {
    await migrateControl();
    for (const school of before.schools) {
      reached.push(school);
      await run(school.id);
      await logHostAccess((await connect(school.id)).db, school.id, "upgrade");
    }
  } catch (error) {
    // Restores to each backup's own migration, so a broken new migration never runs again here.
    const unrestored: string[] = [];
    for (const s of reached) {
      try {
        await restore({ file: s.file, yes: true, atBackupVersion: true, migrationsFolder: folder });
      } catch (restoreError) {
        unrestored.push(`${s.id} (${s.file}): ${errorText(restoreError)}`);
      }
    }
    if (unrestored.length) {
      throw new AdminError(
        "rollback_failed",
        `Upgrade failed (${errorText(error)}), and these schools could not be restored: ${unrestored.join("; ")}`,
        "Restore each one by hand: school-os restore --file <its backup> --yes",
      );
    }
    throw new AdminError(
      "upgrade_failed",
      `Upgrade failed and the ${reached.length} school(s) it reached were restored from backup: ${errorText(error)}`,
      "Fix the cause, then run school-os upgrade again.",
    );
  }
  return { message: `Upgraded ${before.schools.length} school(s).`, schools: before.schools };
}

export async function revokeSessions(opts: { school?: string | undefined }) {
  const ids = await schoolIds(opts.school);
  const schools = await controlDb
    .update(controlSchema.school)
    .set({ sessionsRevokedAt: sql`now()` })
    .where(inArray(controlSchema.school.id, ids))
    .returning({
      id: controlSchema.school.id,
      sessionsRevokedAt: controlSchema.school.sessionsRevokedAt,
    });
  for (const { id } of schools) await logHostAccess((await connect(id)).db, id, "revoke-sessions");
  return { message: `Revoked all sessions and keys in ${schools.length} school(s).`, schools };
}

export async function grantPrincipal(opts: { school: string; person: string; reason: string }) {
  const { db, schoolId } = await connect(opts.school);
  // One transaction, so the change never lands without its audit trail; the row lock stops a
  // concurrent change from being overwritten.
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(schoolSchema.person)
      .where(eq(schoolSchema.person.id, PersonId.parse(opts.person)))
      .for("update");
    if (!row) {
      throw new AdminError(
        "unknown_person",
        `No person ${opts.person} in ${schoolId}.`,
        "Check the person's ID in the school's people list.",
      );
    }
    const after = row.permissions.includes("principal")
      ? row.permissions
      : [...row.permissions, "principal" as const];
    // Admin permissions count only for people with the admin role (access.ts), so grant both.
    const roles = hasRole(row, "admin") ? row.roles : [...row.roles, "admin" as const];
    await tx
      .update(schoolSchema.person)
      .set({ permissions: after, roles })
      .where(eq(schoolSchema.person.id, row.id));
    await logHostAccess(tx, schoolId, `grant-principal: ${opts.reason}`);
    await record(tx, {
      schoolId,
      actorId: HOST,
      subjectId: row.id,
      action: "permissions.changed",
      before: row.permissions,
      after,
      rolesBefore: row.roles,
      rolesAfter: roles,
    });
    return row.id;
  });
  return { message: `${opts.person} is now a Principal of ${schoolId}.`, person: { id } };
}

/** Is everything healthy, and what to do if not (ADR 0008). Read-only: it writes no audit entry. */
export async function doctor() {
  const checks: { name: string; ok: boolean; detail: string; next?: string }[] = [];
  const check = async (name: string, next: string, run: () => Promise<string>) => {
    try {
      checks.push({ name, ok: true, detail: await run() });
    } catch (error) {
      checks.push({ name, ok: false, detail: errorText(error), next });
    }
  };
  const latest = (await readJournal(SCHOOL_MIGRATIONS)).entries.length;
  let ids: string[] = [];
  await check(
    "control database",
    "Set CONTROL_DATABASE_URL, then run school-os install",
    async () => {
      ids = await schoolIds();
      return `${ids.length} school(s) registered`;
    },
  );
  const storage = createStorage();
  for (const id of ids) {
    await check(`school ${id}`, "school-os migrate", async () => {
      const applied = await journalLength((await connect(id)).db);
      if (applied !== latest) throw new Error(`${applied} of ${latest} migrations applied`);
      return "reachable and up to date";
    });
    await check(`files ${id}`, "Check S3_BUCKET or FILE_STORAGE_DIR", async () => {
      return `${(await storage.list(id)).length} file(s)`;
    });
  }
  const failed = checks.filter((c) => !c.ok);
  if (failed.length) {
    throw new AdminError(
      "unhealthy",
      failed.map((c) => `${c.name}: ${c.detail}`).join("\n"),
      failed[0]?.next ?? "school-os doctor",
    );
  }
  return { message: checks.map((c) => `ok  ${c.name}: ${c.detail}`).join("\n"), checks };
}

type Values = Record<string, string | boolean | undefined>;
const str = (v: Values, flag: string) => (typeof v[flag] === "string" ? v[flag] : undefined);
function need(v: Values, flag: string) {
  const value = str(v, flag);
  if (!value) throw new AdminError("missing_option", `--${flag} is required.`, "school-os --help");
  return value;
}

/** Every command: its usage line, what it does, one runnable example, and how it runs. */
const COMMANDS: Record<
  string,
  { usage: string; summary: string; example: string; run: (v: Values) => Promise<Result> }
> = {
  install: {
    usage: "",
    summary: "Create and migrate the control database.",
    example: "school-os install",
    run: () => install(),
  },
  doctor: {
    usage: "",
    summary: "Check every database and file store, and say what to do if one is unhealthy.",
    example: "school-os doctor --json",
    run: () => doctor(),
  },
  "add-school": {
    usage: "--id --hostname --name [--database-url]",
    summary: "Create, migrate and register a school database.",
    example: 'school-os add-school --id oak --hostname oak.example.org --name "Oak School"',
    run: (v) => {
      const id = need(v, "id");
      return addSchool({
        id,
        hostname: need(v, "hostname"),
        name: need(v, "name"),
        databaseUrl: str(v, "database-url") ?? defaultDatabaseUrl(id),
      });
    },
  },
  migrate: {
    usage: "",
    summary: "Migrate every school database.",
    example: "school-os migrate --json",
    run: () => migrate(),
  },
  backup: {
    usage: "[--school] [--dir backups]",
    summary: "Dump each school's data and file manifest to JSON.",
    example: "school-os backup --school oak --dir backups",
    run: (v) => backup({ school: str(v, "school"), dir: str(v, "dir") ?? "backups" }),
  },
  export: {
    usage: "--school [--dir exports]",
    summary: "Write a copy of one school's data for the school to keep or move elsewhere.",
    example: "school-os export --school oak --dir exports",
    run: (v) =>
      backup({ school: need(v, "school"), dir: str(v, "dir") ?? "exports", reason: "export" }),
  },
  restore: {
    usage: "--file --yes",
    summary: "Replace a school's data with a backup.",
    example: "school-os restore --file backups/oak-2026-01-01T00-00-00.000Z.json --yes",
    run: (v) => restore({ file: need(v, "file"), yes: v["yes"] === true }),
  },
  upgrade: {
    usage: "[--dir backups]",
    summary: "Back up, migrate, and roll back on failure.",
    example: "school-os upgrade --json",
    run: (v) => upgrade({ dir: str(v, "dir") ?? "backups" }),
  },
  "revoke-sessions": {
    usage: "[--school]",
    summary: "Invalidate every session and key (incident).",
    example: "school-os revoke-sessions --json",
    run: (v) => revokeSessions({ school: str(v, "school") }),
  },
  "admin grant-principal": {
    usage: "--school --person --reason",
    summary: "Give a locked-out person Principal access (logged).",
    example: 'school-os admin grant-principal --school oak --person p-1 --reason "ticket 42"',
    run: (v) =>
      grantPrincipal({
        school: need(v, "school"),
        person: need(v, "person"),
        reason: need(v, "reason"),
      }),
  },
};

const commandHelp = (name: string, c: (typeof COMMANDS)[string]) => {
  return `  ${`${name} ${c.usage}`.trim()}\n      ${c.summary}\n      ${c.example}`;
};

const USAGE = `school-os <command> [options] [--json] [--idempotency-key <key>] [--wait]

${Object.entries(COMMANDS)
  .map(([name, c]) => commandHelp(name, c))
  .join("\n")}

Every command finishes before it returns, so --wait is accepted and changes nothing.
--idempotency-key: a retry with the same key prints the first run's result and runs nothing.
Exit codes: 0 done, 1 failed (see reason), 2 bad usage.`;

/** A school's own database on the control database's server, named after its ID. */
function defaultDatabaseUrl(id: string) {
  const url = new URL(CONTROL_DATABASE_URL);
  url.pathname = `/school_os_${id.replaceAll("-", "_")}`;
  return url.toString();
}

const StoredResult = z.looseObject({ message: z.string() });
type Result = z.infer<typeof StoredResult>;

/** Runs `run` once per key: a retry returns the stored result (ADR 0008). */
const OUTPUT_FLAGS = new Set(["json", "wait", "help", "idempotency-key"]);
const SECRET_OPTIONS = new Set(["database-url"]);

/**
 * What a retry must repeat to reuse its idempotency key: the command and its options, without the
 * output flags, and with secrets (a database password) stored only as a hash.
 */
export function runIdentity(command: string, values: Record<string, unknown>) {
  const options = Object.entries(values)
    .filter(([name, value]) => value !== undefined && !OUTPUT_FLAGS.has(name))
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => {
      const shown = SECRET_OPTIONS.has(name)
        ? `sha256:${createHash("sha256").update(String(value)).digest("hex")}`
        : String(value);
      return `--${name}=${shown}`;
    });
  return [command, ...options].join(" ");
}

async function once(key: string | undefined, command: string, run: () => Promise<Result>) {
  if (!key) return run();
  const [done] = await controlDb
    .select()
    .from(controlSchema.adminRun)
    .where(eq(controlSchema.adminRun.key, key));
  if (done) {
    if (done.command !== command) {
      throw new AdminError(
        "idempotency_key_reused",
        `Key ${key} was already used for \`${done.command}\`.`,
        "Use a new --idempotency-key for a different command.",
      );
    }
    return StoredResult.parse(done.result);
  }
  const result = await run();
  await controlDb.insert(controlSchema.adminRun).values({ key, command, result });
  return result;
}

/** Runs one command line and returns the exit code. */
export async function main(argv: string[], print: (line: string) => void = console.log) {
  let json = argv.includes("--json");
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        yes: { type: "boolean" },
        help: { type: "boolean" },
        wait: { type: "boolean" },
        "idempotency-key": { type: "string" },
        school: { type: "string" },
        dir: { type: "string" },
        file: { type: "string" },
        id: { type: "string" },
        hostname: { type: "string" },
        name: { type: "string" },
        "database-url": { type: "string" },
        person: { type: "string" },
        reason: { type: "string" },
      },
    });
    json = values.json ?? false;
    const command = positionals.join(" ");
    if (!command) {
      print(USAGE);
      return values.help ? 0 : 2;
    }
    const cmd = COMMANDS[command];
    if (!cmd) {
      throw new AdminError("unknown_command", `Unknown command: ${command}.`, "school-os --help");
    }
    if (values.help) {
      print(commandHelp(command, cmd));
      return 0;
    }
    const { message, ...data } = await once(
      values["idempotency-key"],
      runIdentity(command, values),
      () => cmd.run(values),
    );
    print(json ? JSON.stringify(data) : message);
    return 0;
  } catch (error) {
    const e =
      error instanceof AdminError
        ? error
        : new AdminError("failed", errorText(error), "school-os --help");
    print(
      json
        ? JSON.stringify({ reason: e.reason, message: e.message, next: e.next })
        : `${e.message}\nNext: ${e.next}`,
    );
    return e.reason === "missing_option" || e.reason === "unknown_command" ? 2 : 1;
  }
}

if (import.meta.main) {
  const code = await main(process.argv.slice(2));
  const { closeAll } = await import("./db/index.ts");
  await closeAll();
  process.exit(code);
}
