// `pnpm check:db`: catches migration drift that tests can pass through.
// 1. Each Drizzle journal (control, school) has idx 0, 1, 2… and strictly increasing `when`.
//    Drizzle skips a migration whose `when` is older than the last one applied, so two PRs
//    merged in the wrong order would silently never reach existing school databases.
// 2. `drizzle-kit generate` finds nothing to write: every schema change has its migration.
//    It runs on a temporary copy, so the repo is never touched.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

const server = new URL("../apps/server/", import.meta.url);
const DBS = [
  { name: "control", schema: "./src/db/control-schema.ts" },
  { name: "school", schema: "./src/db/school-schema.ts" },
];
const problems = [];

function journalProblems(name, journal) {
  const out = [];
  journal.entries.forEach((entry, i) => {
    if (entry.idx !== i) {
      out.push(`${name}: entry ${entry.tag} has idx ${entry.idx}, expected ${i}.`);
    }
    const prev = journal.entries[i - 1];
    if (prev && !(entry.when > prev.when)) {
      out.push(
        `${name}: ${entry.tag} (when ${entry.when}) is not after ` +
          `${prev.tag} (when ${prev.when}). ` +
          "Regenerate it after the newer migration so existing schools apply it.",
      );
    }
  });
  return out;
}

// Self-check: the guard must fail on a planted out-of-order journal.
const planted = journalProblems("planted", {
  entries: [
    { idx: 0, when: 2, tag: "a" },
    { idx: 1, when: 1, tag: "b" },
  ],
});
if (planted.length !== 1) throw new Error("check-db: journal check missed a planted bad journal.");

for (const { name, schema } of DBS) {
  const dir = new URL(`drizzle/${name}/`, server);
  const journal = JSON.parse(readFileSync(new URL("meta/_journal.json", dir), "utf8"));
  problems.push(...journalProblems(name, journal));

  // Inside apps/server and passed as a relative path: drizzle-kit joins --out onto its working
  // folder, so an absolute temp path on Windows points nowhere.
  const tmp = mkdtempSync(fileURLToPath(new URL(`.check-db-${name}-`, server)));
  try {
    cpSync(dir, tmp, { recursive: true });
    const args = ["--dialect", "postgresql", "--schema", schema, "--out", basename(tmp)];
    // stdin closed: an interactive rename prompt fails the check instead of hanging it.
    const run = spawnSync("pnpm", ["exec", "drizzle-kit", "generate", ...args], {
      cwd: server,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      shell: true,
      timeout: 120_000,
    });
    const output = `${run.stdout}${run.stderr}`;
    // drizzle-kit exits 0 even when it crashes, so only its own all-clear line counts as a pass.
    if (!output.includes("No schema changes")) {
      problems.push(
        `${name}: the schema has changes with no migration, or drizzle-kit failed. ` +
          "Run `pnpm --filter @school-os/server db:generate` and commit the result.\n" +
          output,
      );
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (problems.length) {
  console.error(`check:db failed:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log("check:db: journals in order, no pending migrations.");
