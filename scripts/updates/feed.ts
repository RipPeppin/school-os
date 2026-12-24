import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { changes, history } from "./history.ts";
import { summarize } from "./summary.ts";

const text = z.string().trim().min(1);
const copy = z.strictObject({ title: text, detail: text });
const samples = z.array(z.number().nonnegative()).min(1);
const note = z.strictObject({
  date: z.iso.date(),
  kind: z.enum(["new", "improved", "faster", "fixed"]),
  en: copy,
  ar: copy,
  benchmark: z
    .strictObject({
      before: samples,
      after: samples,
      unit: z.literal("ms"),
      source: z.union([
        z.literal("/how-its-built/#performance"),
        z
          .string()
          .regex(
            /^https:\/\/github\.com\/Today20092\/school-os\/blob\/(?:main|[a-f0-9]{40})\/docs\/(?:[\w-]+\/)*[\w.-]+\.md(?:#[\w-]+)?$/,
          ),
      ]),
      en: text,
      ar: text,
    })
    .exactOptional(),
});
const highlight = note.extend({ prs: z.array(z.int().positive()).min(1) });
export type Highlight = z.infer<typeof highlight>;

// Astro and Vite can bundle this file into a temporary directory.
function workspace() {
  let root = process.cwd();
  while (!existsSync(join(root, "pnpm-workspace.yaml"))) {
    if (root === dirname(root)) throw new Error("Cannot find the school-os workspace");
    root = dirname(root);
  }
  return root;
}

function catalog(root: string) {
  const dir = join(root, "scripts/updates");
  const file = join(dir, "highlights.json");
  const highlights = existsSync(file)
    ? highlight.array().parse(JSON.parse(readFileSync(file, "utf8")))
    : [];
  const notes = join(dir, "notes");
  if (existsSync(notes)) {
    for (const name of readdirSync(notes).sort()) {
      if (!name.endsWith(".json")) continue;
      const pr = z
        .int()
        .positive()
        .parse(Number(/^([1-9]\d*)\.json$/.exec(name)?.[1]));
      const entry = note.parse(JSON.parse(readFileSync(join(notes, name), "utf8")));
      highlights.push({ ...entry, prs: [pr] });
    }
  }
  return highlights;
}

export function getUpdates() {
  const root = workspace();
  const highlights = catalog(root);
  const log = history(root);
  const covered = new Map<number, Highlight>();
  const byDate = new Map<string, number[]>();
  function count(date: string, pr: number) {
    const day = byDate.get(date) ?? [];
    day.push(pr);
    byDate.set(date, day);
  }

  for (const item of highlights) {
    for (const pr of item.prs) {
      if (covered.has(pr)) throw new Error("Duplicate update for #" + pr);
      covered.set(pr, item);
      if (log === undefined) count(item.date, pr);
    }
  }

  const groups = new Map<string, Highlight>();
  for (const { date, pr, title, type, files, reviewed } of changes(log ?? "", covered)) {
    count(date, pr);
    const existing = covered.get(pr);
    if (existing && existing.prs.length === 1) existing.date = date;
    if (existing || reviewed) continue;
    const summary = summarize(type, title, files);
    if (!summary) continue;
    const key = JSON.stringify([date, summary.kind, summary.en]);
    const group = groups.get(key);
    // History is newest first. Keep the original source as the group's stable identity.
    if (group) group.prs.unshift(pr);
    else groups.set(key, { ...summary, date, prs: [pr] });
  }
  highlights.push(...groups.values());
  const activity = [...byDate].map(([date, prs]) => ({ date, prs }));
  return {
    highlights: highlights.sort((a, b) => b.date.localeCompare(a.date)),
    activity: activity.sort((a, b) => b.date.localeCompare(a.date)),
  };
}
