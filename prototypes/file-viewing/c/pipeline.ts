import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { Outcome, Pipeline, Upload } from "../../../scripts/bench-files/run.ts";
import { office, pdf, photo, video } from "./shrink.ts";

export const store = join(import.meta.dirname, "out", "store");
mkdirSync(store, { recursive: true });
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

const SHRINK: Record<string, { run: (b: Uint8Array) => Promise<Uint8Array>; ext?: string }> = {
  "image/jpeg": { run: photo, ext: ".avif" },
  "image/png": { run: photo, ext: ".avif" },
  "video/mp4": { run: video },
  "application/pdf": { run: pdf },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { run: office },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": { run: office },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { run: office },
};

type Kept = { key: string; file: string; bytes: number; original: number };
/** sha256 of the upload -> the one stored copy. In the app: a column on the file row. */
const byOriginal = new Map<string, Kept>();
const stats = { uploads: 0, uploadedBytes: 0, duplicateBytes: 0, saved: new Map<string, number>() };

export async function keep(file: Upload): Promise<Kept> {
  const rule = SHRINK[file.type];
  if (!rule) throw new Error("type");
  stats.uploads++;
  stats.uploadedBytes += file.bytes.length;
  const originalSha = sha(file.bytes);
  const known = byOriginal.get(originalSha);
  if (known) {
    stats.duplicateBytes += file.bytes.length;
    return known;
  }
  // A file we cannot parse is stored as it came: never lose an upload over a saving.
  let out = await rule.run(file.bytes).catch((e: unknown) => {
    console.warn(`kept ${file.name} as uploaded: ${String(e).split("\n")[0]}`);
    return file.bytes;
  });
  let ext = rule.ext ?? extname(file.name);
  if (out.length >= file.bytes.length) [out, ext] = [file.bytes, extname(file.name)];
  const key = sha(out);
  const path = join(store, key + ext);
  if (!existsSync(path)) writeFileSync(path, out);
  const kept = { key, file: key + ext, bytes: out.length, original: file.bytes.length };
  byOriginal.set(originalSha, kept);
  const group = file.type.startsWith("image/") ? "photos" : file.type.startsWith("video/") ? "video" : "media in documents";
  stats.saved.set(group, (stats.saved.get(group) ?? 0) + file.bytes.length - out.length);
  return kept;
}

process.on("exit", () => {
  if (stats.uploads === 0) return;
  const mb = (n: number) => (n / 1e6).toFixed(2);
  const total = stats.duplicateBytes + [...stats.saved.values()].reduce((a, b) => a + b, 0);
  console.log(`dedup: ${stats.uploads} uploads -> ${byOriginal.size} stored objects, ${mb(stats.duplicateBytes)} MB of duplicates never stored`);
  console.log(`saving of ${mb(total)} MB by source:`);
  for (const [group, n] of [["dedup", stats.duplicateBytes] as const, ...stats.saved])
    console.log(`  ${group}: ${mb(n)} MB (${((100 * n) / total).toFixed(1)}%)`);
});

/** File name -> stored object, for measure.ts and verify.ts. */
const names = new Map<string, string>();

/** Bytes to first view, as measured by measure.ts (viewer code plus file); file size until then. */
const measuredPath = join(import.meta.dirname, "first-view.json");
const measured: Record<string, { bytes: number }> = existsSync(measuredPath)
  ? JSON.parse(readFileSync(measuredPath, "utf8"))
  : {};

export default {
  name: "c-lean-store",
  upload: async (file): Promise<Outcome> => {
    if (!SHRINK[file.type]) return { kind: "rejected", reason: "type" };
    const kept = await keep(file);
    names.set(file.name, kept.file);
    writeFileSync(join(store, "..", "names.json"), JSON.stringify(Object.fromEntries(names), null, 2));
    return {
      kind: "stored",
      stored: [{ key: kept.key, bytes: kept.bytes }],
      firstViewBytes: measured[file.name]?.bytes ?? kept.bytes,
      view: "in-app",
    };
  },
} satisfies Pipeline;
