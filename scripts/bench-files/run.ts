// The file benchmark (issue 623): what a school stores, and what a reader downloads before they see
// anything, for the files schools share. Build the corpus first with `uv run scripts/bench-files/corpus.py`.
// Run: node scripts/bench-files/run.ts [pipeline.ts ...]   (default: today's storage, baseline.ts)
// A pipeline module default-exports a Pipeline. Prints a table per pipeline and writes results/<name>.json.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export type Upload = { name: string; type: string; bytes: Uint8Array };
/** One object kept in the bucket. Two uploads that return the same key are stored once. */
export type Stored = { key: string; bytes: number };
/**
 * - in-app: opens inside school-os on a phone, no other app or download.
 * - browser-tab: the phone's browser shows it, but in its own viewer, outside school-os.
 * - download-only: the reader needs another app (Word, PowerPoint) to open it.
 */
export type View = "in-app" | "browser-tab" | "download-only";
export type Outcome =
  | { kind: "rejected"; reason: string }
  | {
      kind: "stored";
      stored: Stored[];
      /** Bytes a reader downloads before they see the first page, slide or frame. */
      firstViewBytes: number;
      view: View;
    };
export type Pipeline = { name: string; upload(file: Upload): Promise<Outcome> };

const corpus = resolve(import.meta.dirname, ".corpus");
const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".mp4": "video/mp4",
};
/** The same worksheet and reading go to five classes: four more uploads of identical bytes. */
const REPEATS: Record<string, number> = { "worksheet.docx": 5, "reading-text.pdf": 5 };

const mb = (n: number) => (n / 1e6).toFixed(2);

async function measure(pipeline: Pipeline) {
  const names = (await readdir(corpus, { withFileTypes: true }))
    .filter((d) => d.isFile())
    .map((d) => d.name)
    .toSorted();
  if (names.length === 0) throw new Error(`No corpus in ${corpus}; run corpus.py first`);
  const kept = new Map<string, number>();
  const rows = [];
  let uploaded = 0;
  let accepted = 0;
  for (const name of names) {
    // oxlint-disable-next-line no-await-in-loop -- one upload at a time, so timings don't overlap
    const bytes = new Uint8Array(await readFile(resolve(corpus, name)));
    const type = TYPES[extname(name)] ?? "application/octet-stream";
    for (let copy = 0; copy < (REPEATS[name] ?? 1); copy++) {
      const started = performance.now();
      // oxlint-disable-next-line no-await-in-loop -- same
      const outcome = await pipeline.upload({ name, type, bytes });
      const ms = Math.round(performance.now() - started);
      uploaded += bytes.byteLength;
      if (outcome.kind === "stored") {
        accepted += bytes.byteLength;
        for (const s of outcome.stored) kept.set(s.key, s.bytes);
      }
      if (copy === 0) rows.push({ name, original: bytes.byteLength, ms, outcome });
    }
  }
  const stored = [...kept.values()].reduce((a, b) => a + b, 0);
  return {
    pipeline: pipeline.name,
    uploadedBytes: uploaded,
    acceptedBytes: accepted,
    storedBytes: stored,
    inApp: rows.filter((r) => r.outcome.kind === "stored" && r.outcome.view === "in-app").length,
    rejected: rows.filter((r) => r.outcome.kind === "rejected").length,
    files: rows,
  };
}

function print(result: Awaited<ReturnType<typeof measure>>) {
  console.log(`\n${result.pipeline}`);
  console.table(
    result.files.map((r) => ({
      file: r.name,
      "original MB": mb(r.original),
      ...(r.outcome.kind === "stored"
        ? {
            "stored MB": mb(r.outcome.stored.reduce((a, s) => a + s.bytes, 0)),
            "first view MB": mb(r.outcome.firstViewBytes),
            view: r.outcome.view,
          }
        : { "stored MB": "-", "first view MB": "-", view: `rejected: ${r.outcome.reason}` }),
      ms: r.ms,
    })),
  );
  const ratio = result.storedBytes ? (result.acceptedBytes / result.storedBytes).toFixed(1) : "-";
  console.log(
    `uploaded ${mb(result.uploadedBytes)} MB, accepted ${mb(result.acceptedBytes)} MB, ` +
      `stored ${mb(result.storedBytes)} MB (${ratio}x smaller), ` +
      `in app ${result.inApp}/${result.files.length}, rejected ${result.rejected}`,
  );
}

// shortcut: checks the shape, not what upload() returns; fine for a local benchmark.
const isPipeline = (x: unknown): x is Pipeline =>
  typeof x === "object" &&
  x !== null &&
  "name" in x &&
  typeof x.name === "string" &&
  "upload" in x &&
  typeof x.upload === "function";

const paths = process.argv.slice(2);
const modules = paths.length ? paths : [resolve(import.meta.dirname, "baseline.ts")];
await mkdir(resolve(import.meta.dirname, "results"), { recursive: true });
for (const path of modules) {
  // oxlint-disable-next-line no-await-in-loop -- pipelines run one after another
  const loaded: unknown = await import(pathToFileURL(resolve(path)).href);
  if (
    !loaded ||
    typeof loaded !== "object" ||
    !("default" in loaded) ||
    !isPipeline(loaded.default)
  )
    throw new Error(`${path} does not default-export a Pipeline`);
  const pipeline = loaded.default;
  // oxlint-disable-next-line no-await-in-loop -- same
  const result = await measure(pipeline);
  print(result);
  // oxlint-disable-next-line no-await-in-loop -- same
  await writeFile(
    resolve(import.meta.dirname, "results", `${pipeline.name}.json`),
    JSON.stringify(result, null, 2),
  );
}
