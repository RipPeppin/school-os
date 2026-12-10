// `pnpm db:migrate`: creates the control database if it is missing, migrates it, then migrates
// every school database listed in it (ADR 0004).
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { closeAll, CONTROL_DATABASE_URL, controlDb, controlSchema, schoolDb } from "./index.ts";

const folder = (name: string) => fileURLToPath(new URL(`../../drizzle/${name}`, import.meta.url));

/** Create the database in this URL if it does not exist yet. */
export async function ensureDatabase(url: string) {
  const target = new URL(url);
  const name = decodeURIComponent(target.pathname.slice(1));
  target.pathname = "/postgres";
  const admin = drizzle(target.toString());
  try {
    const { rowCount } = await admin.execute(
      sql`select 1 from pg_database where datname = ${name}`,
    );
    if (!rowCount) await admin.execute(sql`create database ${sql.identifier(name)}`);
  } finally {
    await admin.$client.end();
  }
}

export async function migrateControl() {
  await ensureDatabase(CONTROL_DATABASE_URL);
  await migrate(controlDb, { migrationsFolder: folder("control") });
}

export async function migrateSchool(databaseUrl: string) {
  await migrate(schoolDb(databaseUrl), { migrationsFolder: folder("school") });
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
