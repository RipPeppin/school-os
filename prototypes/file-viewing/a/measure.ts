// Converts the corpus once, measures quality, then opens every copy (and the originals, for contrast)
// in an iPhone 13 sized Chromium (Edge, which plays H.264). Writes measurements.json and shots/.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium, devices } from "playwright";
import sharp from "sharp";
import { convert, inTemp, officeFields, officeToPdf, shrinkImages, transcode } from "./convert.ts";
import { BITS_PER_SECOND, LATENCY_MS, serve } from "./server.ts";
import { ffmpegSsim, ssim } from "./ssim.ts";
import { pageCount, reference, render } from "./sweep-docs.ts";

const here = import.meta.dirname;
const corpus = `${here}/../../../scripts/bench-files/.corpus`;
const out = `${here}/out`;
mkdirSync(`${out}/files`, { recursive: true });
mkdirSync(`${here}/shots`, { recursive: true });
const names = ["photo-12mp.jpg", "screenshot-phone.png", "worksheet.docx", "lesson-slides.pptx", "gradebook.xlsx", "scanned-letter.pdf", "reading-text.pdf", "video-1080p-30s.mp4"];

// Video SSIM frame by frame, the original scaled and frame-dropped to the copy's shape.
const videoSsim = (input: string, output: string) =>
  ffmpegSsim(input, output, "[0:v]fps=30,scale=1280:720:flags=lanczos,format=yuv420p[x];[1:v]format=yuv420p[y];[x][y]ssim");

const openOnly = process.argv[2] === "open";
const files: Record<string, any> = openOnly ? JSON.parse(readFileSync(`${here}/measurements.json`, "utf8")).files : {};
for (const name of openOnly ? [] : names) {
  const bytes = readFileSync(`${corpus}/${name}`);
  const t = performance.now();
  const made = await convert(name, bytes);
  const ms = Math.round(performance.now() - t);
  const info: any = { original: bytes.length, ms, made: {} };
  for (const d of made) {
    writeFileSync(`${out}/files/${name}.${d.kind}.${d.ext}`, d.bytes);
    info.made[d.kind] = { ext: d.ext, bytes: d.bytes.length };
  }
  copyFileSync(`${corpus}/${name}`, `${out}/files/original-${name}`);
  const view = made.find((d) => d.kind === "view")!;
  if (view.ext === "pdf") {
    const ref = await reference(name, bytes);
    info.pages = pageCount(view.bytes);
    info.ssim = [];
    for (let p = 0; p < info.pages; p++) info.ssim.push(await ssim(render(ref, p), render(view.bytes, p)));
    // Same PDF without qpdf, to show what linearising changes.
    const plain = name.endsWith(".pdf") ? await shrinkImages(bytes) : await officeToPdf(name, bytes, officeFields(name));
    writeFileSync(`${out}/files/${name}.plain.pdf`, plain);
  } else if (view.ext === "mp4") {
    info.ssim = [videoSsim(`${corpus}/${name}`, `${out}/files/${name}.view.mp4`)];
    await inTemp(async (dir) => {
      const t2 = performance.now();
      await transcode(`${corpus}/${name}`, `${dir}/av1.mp4`, "av1");
      info.av1 = { ms: Math.round(performance.now() - t2), bytes: readFileSync(`${dir}/av1.mp4`).length, ssim: videoSsim(`${corpus}/${name}`, `${dir}/av1.mp4`) };
    });
  } else {
    const resized = await sharp(bytes).rotate().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true }).png().toBuffer();
    info.ssim = [await ssim(resized, view.bytes)];
    info.ssimAtOriginalSize = await ssim(bytes, view.bytes);
  }
  files[name] = info;
  console.log("converted", name, ms, "ms");
}

const server = await serve({ "/files/": `${out}/files`, "/pdfjs/": `${here}/node_modules/pdfjs-dist`, "/": here });
const browser = await chromium.launch({ channel: "msedge" });

async function open(file: string, poster?: string, shot?: string) {
  const context = await browser.newContext(devices["iPhone 13"]);
  const page = await context.newPage();
  server.sent.clear();
  let warmMs: number | undefined;
  const query = new URLSearchParams({ f: `/files/${file}`, ...(poster ? { poster: `/files/${poster}` } : {}) });
  await page.goto(`${server.url}/viewer.html?${query}`);
  await page.waitForFunction("window.painted || window.failed", null, { timeout: 120_000 });
  const state: any = await page.evaluate("({ms: window.painted, failed: window.failed})");
  if (state.failed) throw new Error(`${file}: ${state.failed}`);
  const sum = (p: (path: string) => boolean) => [...server.sent].filter(([k]) => p(k)).reduce((a, [, v]) => a + v, 0);
  const result: any = { ms: Math.round(state.ms), bytes: sum((k) => k.startsWith("/files/")), appBytes: sum((k) => !k.startsWith("/files/")) };
  // Again in the same browser: the viewer's own code is cached, the file is not.
  const cold = new Map(server.sent);
  await page.reload();
  await page.waitForFunction("window.painted", null, { timeout: 120_000 });
  warmMs = Math.round(Number(await page.evaluate("window.painted")));
  server.sent.clear();
  for (const [k, v] of cold) server.sent.set(k, v);
  result.warmMs = warmMs;
  if (shot) await sharp(await page.screenshot()).resize(390).png({ palette: true }).toFile(`${here}/shots/${shot}.png`);
  if (poster) {
    // Tap play: how long until the video itself moves.
    const t = Date.now();
    await page.evaluate("new Promise((r, j) => { const v = document.querySelector('video'); v.onplaying = r; v.play().catch(j); })");
    result.playMs = Date.now() - t;
    result.playBytes = sum((k) => k.endsWith(".mp4"));
  }
  await context.close();
  return result;
}

for (const name of names) {
  const info = files[name];
  const view = `${name}.view.${info.made.view.ext}`;
  const poster = info.made.poster ? `${name}.poster.webp` : undefined;
  info.open = await open(view, poster, name.replace(/\W/g, "-"));
  if (info.made.view.ext === "pdf") info.openPlain = await open(`${name}.plain.pdf`);
  if (/\.(jpg|png|pdf|mp4)$/.test(name)) info.openOriginal = await open(`original-${name}`);
  if (info.made.thumb) info.openThumb = await open(`${name}.thumb.webp`);
  info.firstViewBytes = info.open.bytes;
  console.log(name, JSON.stringify(info.open));
}
await browser.close();
server.close();
writeFileSync(`${here}/measurements.json`, JSON.stringify({ link: { BITS_PER_SECOND, LATENCY_MS }, files }, null, 2));
