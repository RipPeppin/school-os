// `pnpm --filter @school-os/demo seed`: writes the files a visitor's browser starts the demo from to
// .data/: PostgreSQL itself, and a database already migrated and filled with the fake school, so no
// visitor waits for a migration. Named .bin and gzipped here, because the host compresses only some types.
import { createHash } from "node:crypto";
import { globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { seed } from "@school-os/server/db/seed.ts";
import { openDatabase } from "../src/server/pg.ts";

const out = new URL("../.data/", import.meta.url);
mkdirSync(out, { recursive: true });

const db = await PGlite.create({
  extensions: { pg_trgm },
  // Drop old write-ahead log files instead of keeping them for reuse: they'd be most of the download.
  startParams: [...PGlite.defaultStartParams, "-c", "wal_recycle=off", "-c", "min_wal_size=32MB"],
});
openDatabase(db);
await seed();
await db.exec("vacuum full");
// The demo uses only the database it is connected to. The others are PostgreSQL's two templates and
// the empty ones the seed makes room with, together most of the file.
await db.exec("update pg_database set datistemplate = false");
const { rows } = await db.query<{ name: string }>(
  "select quote_ident(datname) as name from pg_database where datname <> current_database()",
);
for (const { name } of rows) await db.exec(`drop database ${name}`);
for (let i = 0; i < 2; i++) await db.exec("select pg_switch_wal(); checkpoint");
const school = new Uint8Array(await (await db.dumpDataDir("none")).arrayBuffer());
await db.close();

const pglite = new URL(".", import.meta.resolve("@electric-sql/pglite"));
const files = {
  "school.bin": school,
  "postgres.bin": readFileSync(new URL("pglite.wasm", pglite)),
  "postgres-files.bin": readFileSync(new URL("pglite.data", pglite)),
};
let total = 0;
for (const [name, content] of Object.entries(files)) {
  const zipped = gzipSync(content, { level: 9 });
  total += zipped.length;
  writeFileSync(new URL(name, out), zipped);
}
// `version` names the database's shape and starting data: a visitor's saved school from an older one no
// longer fits the app. Taken from the sources, because the files above differ on every build and each
// deploy would then wipe every visitor's changes.
const repo = new URL("../../../", import.meta.url);
const hash = createHash("sha256").update(
  readFileSync(new URL("package.json", new URL("../", pglite))),
);
for (const file of globSync(
  ["apps/server/drizzle/**/*.sql", "apps/server/src/db/seed.ts", "packages/fake-data/src/**/*.ts"],
  { cwd: repo },
).toSorted())
  if (!file.endsWith(".test.ts")) hash.update(readFileSync(new URL(file, repo)));
writeFileSync(
  new URL("data.json", out),
  JSON.stringify({ total, version: hash.digest("hex").slice(0, 12) }),
);
process.stdout.write(`Demo data: ${(total / 1e6).toFixed(1)} MB in ${fileURLToPath(out)}\n`);
