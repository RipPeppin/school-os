import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const text = z.string().trim().min(1);
const copy = z.object({ title: text, detail: text });
const samples = z.array(z.number().nonnegative()).min(1);
const highlight = z.object({
  date: z.iso.date(),
  kind: z.enum(["new", "improved", "faster", "fixed"]),
  prs: z.array(z.int().positive()).min(1),
  en: copy,
  ar: copy,
  benchmark: z
    .object({
      before: samples,
      after: samples,
      unit: z.literal("ms"),
      source: text,
      en: text,
      ar: text,
    })
    .optional(),
});

export type Highlight = z.infer<typeof highlight>;

function isAppFile(file: string) {
  return (
    /^(?:apps\/(?:web|server)|modules\/[^/]+|packages\/(?:contract|ui))\/src\//.test(file) &&
    !/(?:^|\/)(?:__tests__|tests?|testing|fixtures|__mocks__|e2e)\/|\.(?:test|spec|e2e)\.|\.mdx?$/i.test(
      file,
    )
  );
}

export function getUpdates() {
  const file = join(import.meta.dirname, "highlights.json");
  const highlights = existsSync(file)
    ? highlight.array().parse(JSON.parse(readFileSync(file, "utf8")))
    : [];
  const byDate = new Map<string, number[]>();
  const seen = new Set<number>();

  // NUL separates fields so prose in a commit body cannot masquerade as a changed path.
  const log = spawnSync(
    "git",
    [
      "log",
      "--first-parent",
      "--diff-merges=first-parent",
      "--name-only",
      "--format=%x00%H%x00%cI%x00%s%x00%b%x00",
    ],
    { cwd: join(import.meta.dirname, "../.."), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (log.status === 0) {
    const fields = log.stdout.split("\0");
    for (let i = 1; i < fields.length; i += 5) {
      const date = fields[i + 1]?.slice(0, 10);
      const subject = fields[i + 2] ?? "";
      const body = fields[i + 3] ?? "";
      const files = fields[i + 4]?.split(/\r?\n/).filter(isAppFile);
      const merge = /^Merge pull request #(\d+) /.exec(subject);
      const squash = /^(.*) \(#(\d+)\)$/.exec(subject);
      const pr = Number(merge?.[1] ?? squash?.[2]);
      const title = merge ? body.split(/\r?\n/)[0] : squash?.[1];
      if (
        !date ||
        !pr ||
        seen.has(pr) ||
        !files?.length ||
        !title ||
        !/^(feat|fix|perf)(?:\([^)]*\))?!?: /.test(title)
      )
        continue;
      seen.add(pr);
      const day = byDate.get(date) ?? [];
      day.push(pr);
      byDate.set(date, day);
    }
  }
  const activity = [...byDate].map(([date, prs]) => ({ date, prs }));
  return {
    highlights: highlights.sort((a, b) => b.date.localeCompare(a.date)),
    activity: activity.sort((a, b) => b.date.localeCompare(a.date)),
  };
}
