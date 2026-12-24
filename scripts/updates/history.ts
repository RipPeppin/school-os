import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

// The catalog covers main through this commit, including work merged earlier on the same day.
const lastReviewed = "f2ecef4988d388da646db25823137d36eab4d666";

function isAppFile(file: string) {
  return (
    /^(?:apps\/(?:web|server)\/src|modules|packages\/(?:contract|ui)\/src)\/.+\.(?:[cm]?[jt]sx?|css)$/.test(
      file,
    ) &&
    !/(?:^|\/)(?:__tests__|tests?|testing|fixtures|__fixtures__|__mocks__|e2e|scripts|tools|docs)(?:[/.~-]|$)|\.(?:test|spec|e2e|stories|config)\.|\/(?:postgres-setup|seed|seed-new-school)\.ts$/i.test(
      file,
    )
  );
}

export function* changes(log: string, catalog: ReadonlyMap<number, unknown>) {
  let reviewed = false;
  const seen = new Set<number>();
  const fields = log.split("\0");
  for (let i = 1; i < fields.length; i += 5) {
    if (fields[i] === lastReviewed) reviewed = true;
    const date = fields[i + 1]?.slice(0, 10);
    const subject = fields[i + 2] ?? "";
    const body = fields[i + 3] ?? "";
    const merge = /^Merge pull request #(\d+) /.exec(subject);
    const squash = /^(.*) \(#(\d+)\)$/.exec(subject);
    const pr = Number(merge?.[1] ?? squash?.[2]);
    if (!date || !Number.isSafeInteger(pr) || pr < 1 || seen.has(pr)) continue;
    const title = (merge ? body.split(/\r?\n/)[0] : squash?.[1]) ?? "";
    const type = /^(feat|fix|perf)(?:\([^)]*\))?!?: .+/.exec(title)?.[1] ?? "";
    const files = fields[i + 4]?.split(/\r?\n/).filter(isAppFile) ?? [];
    // Reviewed notes can cover older untyped titles and in-app help.
    if (!catalog.has(pr) && (!files.length || !type || /\[skip updates\]/i.test(title))) continue;
    seen.add(pr);
    yield { date, pr, title, type, files, reviewed };
  }
}

export function history(root: string) {
  // A shallow boundary can look like a commit adding the entire app.
  if (!existsSync(join(root, ".git"))) return undefined;
  const options = { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 } as const;
  const shallow = spawnSync("git", ["rev-parse", "--is-shallow-repository"], options);
  if (shallow.stdout?.trim() !== "false") return undefined;
  // Keep commit prose separate from paths. No Git text is passed to a command.
  const log = spawnSync(
    "git",
    [
      "log",
      "--first-parent",
      "--diff-merges=first-parent",
      "--name-only",
      "--format=%x00%H%x00%cI%x00%s%x00%b%x00",
    ],
    options,
  );
  if (log.status !== 0) throw new Error("Could not read app update history", { cause: log.error });
  return log.stdout;
}
