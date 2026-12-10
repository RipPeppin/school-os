// `school-os`: the admin command line (ADR 0008) for people and agents. Every command returns one
// result object; `--json` prints it, failures print {reason, message, next}. Commands that touch a
// school's data log a `host.accessed` audit entry in that school (ADR 0007).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { eq, inArray, sql } from "drizzle-orm";
import { record } from "./audit.ts";
import { controlDb, controlSchema, schoolDb, schoolSchema, type SchoolDb } from "./db/index.ts";
import { ensureDatabase, migrateControl, migrateSchool } from "./db/migrate.ts";
import { createStorage } from "./storage.ts";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
const HOST = "host";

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

function logHostAccess(db: SchoolDb, schoolId: string, reason: string) {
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
};

type Row = Record<string, unknown>;
const quote = (name: string) => sql.identifier(name);

async function publicTables(db: Pick<SchoolDb, "execute">) {
  const { rows } = await db.execute<{ name: string }>(
    sql`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`,
  );
  return rows.map((r) => r.name);
}

export async function backup(opts: { school?: string | undefined; dir: string }) {
  await mkdir(opts.dir, { recursive: true });
  const storage = createStorage();
  const schools = [];
  for (const id of await schoolIds(opts.school)) {
    const { db } = await connect(id);
    await logHostAccess(db, id, "backup");
    const takenAt = new Date().toISOString();
    const tables = await db.transaction(
      async (tx) => {
        const out: Record<string, Row[]> = {};
        for (const name of await publicTables(tx)) {
          const { rows } = await tx.execute<{ rows: Row[] }>(
            sql`select coalesce(json_agg(t), '[]'::json) as rows from ${quote(name)} t`,
          );
          out[name] = rows[0]!.rows;
        }
        return out;
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
    const files = await storage.list(id);
    const content: BackupFile = { format: 1, schoolId: id, takenAt, tables, files };
    const file = resolve(join(opts.dir, `${id}-${takenAt.replaceAll(":", "-")}.json`));
    await writeFile(file, JSON.stringify(content));
    schools.push({ id, file, files });
  }
  return { message: `Backed up ${schools.length} school(s) to ${opts.dir}.`, schools };
}

function isBackup(v: unknown): v is BackupFile {
  return typeof v === "object" && v !== null && "format" in v && v.format === 1;
}

export async function restore(opts: { file: string; yes?: boolean | undefined }) {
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
  const { db, databaseUrl, schoolId } = await connect(content.schoolId);
  // Rebuild the schema at the current version, then load rows by column name: columns added since
  // the backup take their defaults, so an older backup restores into a newer server.
  await db.execute(sql`drop schema public cascade`);
  await db.execute(sql`drop schema if exists drizzle cascade`);
  await db.execute(sql`create schema public`);
  await migrateSchool(databaseUrl);
  await db.transaction(async (tx) => {
    // shortcut: replica role skips foreign-key order and needs a superuser; sort tables instead if hosts run without one.
    await tx.execute(sql`set local session_replication_role = replica`);
    for (const [name, rows] of Object.entries(content.tables)) {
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
  await logHostAccess(db, schoolId, "restore");
  return { message: `Restored ${schoolId} from ${content.takenAt}.`, school: { id: schoolId } };
}

/** Backs up every school, migrates, and restores every school if any migration fails. */
export async function upgrade(opts: {
  dir: string;
  migrateSchool?: (schoolId: string) => Promise<void>;
}) {
  const before = await backup({ dir: opts.dir });
  const run =
    opts.migrateSchool ?? (async (id: string) => migrateSchool((await connect(id)).databaseUrl));
  try {
    await migrateControl();
    for (const { id } of before.schools) {
      await run(id);
      await logHostAccess((await connect(id)).db, id, "upgrade");
    }
  } catch (error) {
    for (const s of before.schools) await restore({ file: s.file, yes: true });
    throw new AdminError(
      "upgrade_failed",
      `Upgrade failed and every school was restored from its backup: ${errorText(error)}`,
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
  const [row] = await db
    .select()
    .from(schoolSchema.person)
    .where(eq(schoolSchema.person.id, opts.person));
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
  await db
    .update(schoolSchema.person)
    .set({ permissions: after })
    .where(eq(schoolSchema.person.id, row.id));
  await logHostAccess(db, schoolId, `grant-principal: ${opts.reason}`);
  await record(db, {
    schoolId,
    actorId: HOST,
    subjectId: row.id,
    action: "permissions.changed",
    before: row.permissions,
    after,
  });
  return { message: `${opts.person} is now a Principal of ${schoolId}.`, person: { id: row.id } };
}

const USAGE = `school-os <command> [options] [--json]

  install                                   Create and migrate the control database.
      school-os install
  add-school --id --hostname --name [--database-url]
                                            Create, migrate and register a school database.
      school-os add-school --id oak --hostname oak.example.org --name "Oak School"
  migrate                                   Migrate every school database.
      school-os migrate --json
  backup [--school] [--dir backups]         Dump each school's data and file manifest to JSON.
      school-os backup --school oak --dir backups
  restore --file --yes                      Replace a school's data with a backup.
      school-os restore --file backups/oak-2026-01-01T00-00-00.000Z.json --yes
  upgrade [--dir backups]                   Back up, migrate, and roll back on failure.
      school-os upgrade --json
  revoke-sessions [--school]                Invalidate every session and key (incident).
      school-os revoke-sessions --json
  admin grant-principal --school --person --reason
                                            Give a locked-out person Principal access (logged).
      school-os admin grant-principal --school oak --person p-1 --reason "ticket 42"

Exit codes: 0 done, 1 failed (see reason), 2 bad usage.`;

function need(value: string | undefined, flag: string) {
  if (!value) throw new AdminError("missing_option", `${flag} is required.`, "school-os --help");
  return value;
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
        school: { type: "string" },
        dir: { type: "string", default: "backups" },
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
    if (values.help || !command) {
      print(USAGE);
      return command || values.help ? 0 : 2;
    }
    const out = await (async () => {
      switch (command) {
        case "install":
          return install();
        case "add-school": {
          const id = need(values.id, "--id");
          const fallback = new URL(process.env.CONTROL_DATABASE_URL ?? "postgres://localhost/x");
          fallback.pathname = `/school_os_${id.replaceAll("-", "_")}`;
          return addSchool({
            id,
            hostname: need(values.hostname, "--hostname"),
            name: need(values.name, "--name"),
            databaseUrl: values["database-url"] ?? fallback.toString(),
          });
        }
        case "migrate":
          return migrate();
        case "backup":
          return backup({ school: values.school, dir: values.dir });
        case "restore":
          return restore({ file: need(values.file, "--file"), yes: values.yes });
        case "upgrade":
          return upgrade({ dir: values.dir });
        case "revoke-sessions":
          return revokeSessions({ school: values.school });
        case "admin grant-principal":
          return grantPrincipal({
            school: need(values.school, "--school"),
            person: need(values.person, "--person"),
            reason: need(values.reason, "--reason"),
          });
        default:
          throw new AdminError(
            "unknown_command",
            `Unknown command: ${command}.`,
            "school-os --help",
          );
      }
    })();
    const { message, ...data } = out;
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
