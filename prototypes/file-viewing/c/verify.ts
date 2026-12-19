// Fidelity of every stored file against its upload. Images and video: SSIM with the original scaled
// to the stored size. Documents: page 1 rendered before and after (PDF by MuPDF at 150 dpi, every
// page; Office by the in-app renderer in Edge), plus each re-encoded image inside the package.
import assert from "node:assert/strict";
import { copyFileSync, readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { unzipSync } from "fflate";
import * as mupdf from "mupdf";
import { chromium, devices } from "playwright";
import sharp from "sharp";
import { keep } from "./pipeline.ts";
import { serve } from "./serve.ts";
import { ssim } from "./ssim.ts";

const here = import.meta.dirname;
const corpus = join(here, "../../../scripts/bench-files/.corpus");
const out = join(here, "out");
const dir = join(out, "verify");
mkdirSync(dir, { recursive: true });
const names: Record<string, string> = JSON.parse(readFileSync(join(out, "names.json"), "utf8"));
const stored = (name: string) => join(out, "store", names[name] ?? "");
const report: Record<string, string> = {};

/** SSIM of two rasters, the reference resized to the candidate's size. */
async function compare(ref: Uint8Array | string, got: Uint8Array | string) {
  const meta = await sharp(got).metadata();
  const [a, b] = [join(dir, "a.png"), join(dir, "b.png")];
  await sharp(ref).rotate().flatten({ background: "#fff" }).resize(meta.width, meta.height, { fit: "fill" }).png().toFile(a);
  await sharp(got).flatten({ background: "#fff" }).png().toFile(b);
  return ssim(a, b);
}

for (const name of ["photo-12mp.jpg", "screenshot-phone.png"])
  report[name] = `SSIM ${(await compare(join(corpus, name), stored(name))).toFixed(4)}`;

const video = "video-1080p-30s.mp4";
report[video] = `SSIM ${ssim(join(corpus, video), stored(video), "fps=30,scale=1280:720:flags=lanczos").toFixed(4)}`;

for (const name of ["reading-text.pdf", "scanned-letter.pdf"]) {
  const docs = [join(corpus, name), stored(name)].map((p) => mupdf.Document.openDocument(readFileSync(p), "application/pdf"));
  const [before, after] = docs as [mupdf.Document, mupdf.Document];
  const scores = [];
  for (let i = 0; i < before.countPages(); i++) {
    const [a, b] = [before, after].map((d) => d.loadPage(i).toPixmap(mupdf.Matrix.scale(150 / 72, 150 / 72), mupdf.ColorSpace.DeviceRGB).asPNG()) as [Uint8Array, Uint8Array];
    scores.push((await compare(a, b)).toFixed(4));
  }
  const text = (d: mupdf.Document) => d.loadPage(0).toStructuredText().asText();
  report[name] = `pages ${before.countPages()}=${after.countPages()}, page SSIM at 150 dpi ${scores.join(" ")}, page-1 text ${text(before) === text(after) ? "identical" : "DIFFERS"}`;
}

const office = ["worksheet.docx", "lesson-slides.pptx", "gradebook.xlsx"];
for (const name of office) copyFileSync(join(corpus, name), join(out, "store", `orig-${name}`));
const { server, origin } = await serve();
const browser = await chromium.launch({ channel: "msedge" });
for (const name of office) {
  const shots = [];
  for (const file of [`orig-${name}`, names[name] ?? ""]) {
    const context = await browser.newContext({ ...devices["iPhone 13"] });
    const page = await context.newPage();
    await page.goto(`${origin}/?f=${file}`);
    await page.waitForFunction(() => document.body.dataset.painted || document.body.dataset.error, null, { timeout: 30000 });
    await page.waitForTimeout(500);
    shots.push(await page.screenshot());
    writeFileSync(join(dir, `${file.startsWith("orig-") ? "before" : "after"}${extname(name)}.png`), shots.at(-1) as Buffer);
    await context.close();
  }
  const parts = [join(corpus, name), stored(name)].map((p) => unzipSync(readFileSync(p)));
  const [before, after] = parts as [Record<string, Uint8Array>, Record<string, Uint8Array>];
  const media = [];
  for (const [part, data] of Object.entries(after))
    if (/\/media\/.*\.(jpe?g|png)$/i.test(part)) media.push(await compare(before[part] as Uint8Array, data));
  const changedXml = Object.keys(before).filter((k) => !/\/media\//.test(k) && !Buffer.from(before[k] as Uint8Array).equals(Buffer.from(after[k] ?? [])));
  report[name] = `first screen SSIM ${(await compare(shots[0] as Buffer, shots[1] as Buffer)).toFixed(4)}, ` +
    `${media.length ? `${media.length} images, SSIM min ${Math.min(...media).toFixed(4)}, ` : ""}` +
    `${changedXml.length} non-media parts changed, ${statSync(stored(name)).size} bytes`;
}
await browser.close();
server.close();
// A damaged upload is stored unchanged.
const junk = new TextEncoder().encode("%PDF-1.7 not really");
assert.equal((await keep({ name: "junk.pdf", type: "application/pdf", bytes: junk })).bytes, junk.length);
console.log(report);
for (const [name, line] of Object.entries(report)) {
  for (const m of line.matchAll(/SSIM(?: min| at 150 dpi)? ([0-9. ]+)/g))
    for (const score of (m[1] as string).trim().split(" ")) assert(Number(score) >= 0.95, `${name}: SSIM ${score}`);
  assert(!line.includes("DIFFERS") && !/[1-9][0-9]* non-media/.test(line), `${name}: ${line}`);
}
writeFileSync(join(here, "fidelity.json"), JSON.stringify(report, null, 2));
