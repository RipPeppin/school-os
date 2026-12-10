// `pnpm db:migrate`: creates the control database if it is missing, migrates it, then migrates
// every school database listed in it (ADR 0004).
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import * as z from "zod";
import { closeAll, CONTROL_DATABASE_URL, controlDb, controlSchema, schoolDb } from "./index.ts";

const Journal = z.looseObject({ entries: z.array(z.looseObject({ tag: z.string() })) });

/** A migrations folder's drizzle journal: the list of migrations in order. */
export const readJournal = async (migrationsFolder: string) =>
  Journal.parse(
    JSON.parse(await readFile(join(migrationsFolder, "meta", "_journal.json"), "utf8")),
  );

const folder = (name: string) => fileURLToPath(new URL(`../../drizzle/${name}`, import.meta.url));

/** Runs `run` on the server's maintenance database, given the name of the database in `url`. */
async function onServer<T>(
  url: string,
  run: (admin: ReturnType<typeof drizzle>, name: string) => Promise<T>,
) {
  const target = new URL(url);
  const name = decodeURIComponent(target.pathname.slice(1));
  target.pathname = "/postgres";
  const admin = drizzle(target.toString());
  try {
    return await run(admin, name);
  } finally {
    await admin.$client.end();
  }
}

/** Create the database in this URL if it does not exist yet. True when this call created it. */
export const ensureDatabase = (url: string) =>
  onServer(url, async (admin, name) => {
    const { rowCount } = await admin.execute(
      sql`select 1 from pg_database where datname = ${name}`,
    );
    if (rowCount) return false;
    await admin.execute(sql`create database ${sql.identifier(name)}`);
    return true;
  });

/** Drop the database in this URL. Close its pool first (closeSchoolDb). */
export const dropDatabase = (url: string) =>
  onServer(url, async (admin, name) => {
    await admin.execute(sql`drop database if exists ${sql.identifier(name)}`);
  });

export async function migrateControl() {
  await ensureDatabase(CONTROL_DATABASE_URL);
  await migrate(controlDb, { migrationsFolder: folder("control") });
}

export const SCHOOL_MIGRATIONS = folder("school");

/**
 * Migrates a school database. `upTo` stops after that many migrations, so a rollback rebuilds the
 * schema a backup was taken at instead of re-running the release's new (maybe broken) migrations.
 */
export async function migrateSchool(
  databaseUrl: string,
  opts: { folder?: string | undefined; upTo?: number | undefined } = {},
) {
  const source = opts.folder ?? SCHOOL_MIGRATIONS;
  if (opts.upTo === undefined) {
    await migrate(schoolDb(databaseUrl), { migrationsFolder: source });
    return;
  }
  const trimmed = await mkdtemp(join(tmpdir(), "school-os-migrations-"));
  try {
    await cp(source, trimmed, { recursive: true });
    const journal = await readJournal(trimmed);
    journal.entries = journal.entries.slice(0, opts.upTo);
    await writeFile(join(trimmed, "meta", "_journal.json"), JSON.stringify(journal));
    await migrate(schoolDb(databaseUrl), { migrationsFolder: trimmed });
  } finally {
    await rm(trimmed, { recursive: true, force: true });
  }
}

export async function migrateAll() {
  await migrateControl();
  for (const school of await controlDb.select().from(controlSchema.school)) {
    console.log(`Migrating ${school.id} (${school.hostname})`);
    await migrateSchool(school.databaseUrl);
  }
}

if (import.meta.main) {
  await migrateAll();
  await closeAll();
}
