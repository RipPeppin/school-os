// Prototype B (issue 623): the uploader's browser shrinks the file; the server only stores bytes.
// Run from the repo root: node scripts/bench-files/run.ts prototypes/file-viewing/b/pipeline.ts
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { chromium, type Browser } from "playwright";
import type { Pipeline, Upload } from "../../../scripts/bench-files/run.ts";
import { serve, root } from "./src/serve.mjs";
import { buildAll, jsBytes } from "./src/build.mjs";

await buildAll();

const VIEWER: Record<string, string> = { webp: "image", jpg: "image", png: "image", mp4: "video", pdf: "pdf", docx: "docx", pptx: "pptx", xlsx: "xlsx" };

let session: { browser: Browser; web: Awaited<ReturnType<typeof serve>> } | undefined;
let idle: NodeJS.Timeout | undefined;

async function open() {
  if (!session) {
    // Edge: a Chromium with the H.264 and AAC encoders that open-source Chromium lacks.
    const browser = await chromium.launch({ channel: "msedge" });
    session = { browser, web: await serve() };
  }
  return session;
}
async function close() {
  const s = session;
  session = undefined;
  await s?.browser.close();
  s?.web.server.close();
}

export async function optimise(file: Upload, options?: unknown) {
  clearTimeout(idle);
  const { browser, web } = await open();
  const id = randomUUID();
  web.memory.set(`/in/${id}`, Buffer.from(file.bytes));
  const page = await browser.newPage();
  try {
    await page.goto(`${web.url}/src/opt.html`);
    await page.waitForFunction("window.ready");
    const done = (await page.evaluate(([id, ext, options]) => (window as any).optimise(id, ext, options), [id, extname(file.name).slice(1), options] as const)) as { ext: string; ms: number };
    const bytes = web.memory.get(`/out/${id}`);
    if (!bytes) throw new Error("no output");
    return { ...done, bytes };
  } finally {
    await page.close();
    web.memory.clear();
    // The harness has no shutdown hook: close the browser once uploads stop.
    idle = setTimeout(close, 3000);
  }
}

export default {
  name: "b-device-does-it",
  upload: async (file) => {
    const { ext, ms, bytes } = await optimise(file);
    const key = randomUUID();
    await mkdir(join(root, "out/store"), { recursive: true });
    await writeFile(join(root, "out/store", file.name), bytes); // last copy, kept for measure.ts
    await writeFile(join(root, "out/store", `${file.name}.json`), JSON.stringify({ ext, ms }));
    return {
      kind: "stored",
      stored: [{ key, bytes: bytes.byteLength }],
      firstViewBytes: bytes.byteLength + jsBytes[VIEWER[ext]],
      view: "in-app",
    };
  },
} satisfies Pipeline;
