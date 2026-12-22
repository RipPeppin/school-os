// `pnpm check:fast`: quick feedback while editing. Lints and tests only the files this branch changes,
// and runs the whole-repo checks that take a second or two. `pnpm check` is still required before a PR.
import { exec } from "node:child_process";
import { promisify } from "node:util";
import { changedFiles } from "./changed-files.ts";

const run = promisify(exec);
const files = changedFiles();
const code = files.filter((f) => /\.(?:[cm]?[jt]sx?)$/.test(f));
// Paths come from git, so quoting is the only escaping they need on cmd and sh alike.
const quoted = (list: string[]) => list.map((f) => `"${f}"`).join(" ");

const steps: [name: string, command: string | null][] = [
  ["format", "oxfmt --check"],
  [
    "lint",
    code.length
      ? `oxlint --type-aware --deny-warnings --report-unused-disable-directives ${quoted(code)}`
      : null,
  ],
  ["types", "pnpm --silent typecheck:fast"],
  [
    "tests",
    files.length
      ? `vitest related --run --passWithNoTests --exclude "prototypes/**" ${quoted(files)}`
      : null,
  ],
  ["ui", "pnpm --silent check:ui"],
  ["rtl", "pnpm --silent check:rtl"],
];

const started = Date.now();
const results = await Promise.all(
  steps.map(async ([name, command]) => {
    if (!command) return { name, ok: true, output: "skipped: no changed files" };
    try {
      const { stdout, stderr } = await run(command, { maxBuffer: 64 * 1024 * 1024 });
      return { name, ok: true, output: `${stdout}${stderr}`.trim() };
    } catch (error) {
      const output =
        error instanceof Error && "stdout" in error && "stderr" in error
          ? `${String(error.stdout)}${String(error.stderr)}`
          : String(error);
      return { name, ok: false, output: output.trim() };
    }
  }),
);

for (const { name, ok, output } of results) {
  if (ok) console.log(`✓ ${name}`);
  else console.log(`✗ ${name}\n${output}\n`);
}
const failed = results.filter((r) => !r.ok).map((r) => r.name);
const seconds = ((Date.now() - started) / 1000).toFixed(1);
console.log(
  failed.length
    ? `check:fast failed (${failed.join(", ")}) in ${seconds}s, ${files.length} changed files.`
    : `check:fast passed in ${seconds}s, ${files.length} changed files. Run pnpm check before a PR.`,
);
process.exitCode = failed.length ? 1 : 0;
