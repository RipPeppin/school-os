// After a harness run: first view on an iPhone 13 profile, screenshots, and document SSIM.
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { join, extname, basename } from "node:path";
import { chromium, devices } from "playwright";
import { serve, root } from "./src/serve.mjs";
import { buildAll, jsBytes } from "./src/build.mjs";
import { ssim } from "./src/ssim.mjs";

await buildAll();
const corpus = join(root, "../../../scripts/bench-files/.corpus");
const names = ["photo-12mp.jpg", "screenshot-phone.png", "video-1080p-30s.mp4", "worksheet.docx", "lesson-slides.pptx", "gradebook.xlsx", "scanned-letter.pdf", "reading-text.pdf"];
const meta: Record<string, { ext: string }> = {};
for (const n of names) {
  meta[n] = JSON.parse(await readFile(join(root, "out/store", `${n}.json`), "utf8"));
  await copyFile(join(root, "out/store", n), join(root, "out/store", `${basename(n, extname(n))}-${extname(n).slice(1)}.${meta[n].ext}`));
}
const stored = (n: string) => `/out/store/${basename(n, extname(n))}-${extname(n).slice(1)}.${meta[n].ext}`;
const viewerOf = (ext: string) => ({ webp: "image", jpg: "image", png: "image", mp4: "video" })[ext] ?? ext;
await mkdir(join(root, "shots"), { recursive: true });
await mkdir(join(root, "out/png"), { recursive: true });

const web = await serve();
const browser = await chromium.launch({ channel: "msedge" });

// 1. Page 1 renders: original vs optimised with the same renderer (the loss from shrinking).
const render = await browser.newPage();
await render.goto(`${web.url}/src/render.html`);
await render.waitForFunction("window.ready");
async function page1(path: string, out: string) {
  const r: any = await render.evaluate(([u]) => (window as any).render(u, 1, 1000), [path]);
  const file = join(root, "out/png", out);
  await writeFile(file, Buffer.from(r.png, "base64"));
  return { file, pages: r.pages as number };
}
const loss = [];
for (const n of names.filter((n) => /\.(docx|pptx|xlsx|pdf)$/.test(n))) {
  const base = basename(n, extname(n));
  const [a, b] = n.endsWith(".pdf")
    ? [join("/../../../scripts/bench-files/.corpus", n), stored(n)]
    : [`/out/ref/orig/${base}.pdf`, `/out/ref/opt/${base}.pdf`];
  if (n.endsWith(".pdf")) web.memory.set(`/orig/${n}`, await readFile(join(corpus, n)));
  const x = await page1(n.endsWith(".pdf") ? `/orig/${n}` : a, `${base}-ref.png`);
  const y = await page1(b, `${base}-opt.png`);
  loss.push({ file: n, "page1 SSIM": ssim(x.file, y.file).atOutput, pages: `${x.pages} -> ${y.pages}` });
}
console.table(loss);

// 2. First view on the phone: unthrottled, then a mid-range approximation (4x CPU, 9 Mbps, 170 ms).
const views = [];
for (const n of [...names, "pptx2"]) {
  const real = n === "pptx2" ? "lesson-slides.pptx" : n;
  const v = n === "pptx2" ? "pptx2" : viewerOf(meta[real].ext);
  const row: Record<string, unknown> = { file: n };
  for (const slow of [false, true]) {
    const context = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    let wire = 0;
    cdp.on("Network.dataReceived", (e) => (wire += e.dataLength));
    if (slow) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 170, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 });
    }
    web.sent.log.length = 0;
    // The bench server does not compress; the slow run is therefore pessimistic for JS.
    await page.goto(`${web.url}/src/view.html?v=${v}&f=${stored(real)}`);
    try {
      await page.waitForFunction("window.painted || window.failed", null, { timeout: 30_000 });
      const [painted, failed] = (await page.evaluate("[window.painted, window.failed]")) as [number?, string?];
      row[slow ? "4G ms" : "ms"] = failed ? `FAILED ${failed.slice(0, 120)}` : Math.round(painted!);
      if (!slow) {
        row["raw MB received"] = +(wire / 1e6).toFixed(2);
        await page.waitForTimeout(800);
        await page.screenshot({ path: join(root, "shots", `${n === "pptx2" ? "pptx-pptxviewjs" : meta[real].ext === "webp" ? basename(n, extname(n)) : extname(n).slice(1) + (n.startsWith("scanned") ? "-scan" : "")}.png`), scale: "css" });
      }
    } catch (e) {
      row[slow ? "4G ms" : "ms"] = String(e).slice(0, 80);
    }
    await context.close();
  }
  row["gzip viewer JS KB"] = Math.round(jsBytes[v] / 1e3);
  views.push(row);
}
console.table(views);

// 3. Viewer fidelity: first page/slide in our viewer against LibreOffice's render.
const desk = await browser.newPage({ viewport: { width: 1000, height: 1400 } });
const fidelity = [];
for (const [n, v, selector] of [["worksheet.docx", "docx", "section.docx"], ["lesson-slides.pptx", "pptx", "#c > * > *"], ["lesson-slides.pptx", "pptx2", "canvas"]] as const) {
  await desk.goto(`${web.url}/src/view.html?v=${v}&f=${stored(n)}`);
  await desk.waitForFunction("window.painted || window.failed");
  await desk.waitForTimeout(500);
  const shot = join(root, "out/png", `${v}-viewer.png`);
  const box = (await desk.locator(selector).first().boundingBox())!;
  const aspect = v === "docx" ? 11 / 8.5 : box.height / box.width; // docx-preview draws one endless page: crop to Letter
  await desk.screenshot({ path: shot, fullPage: true, clip: { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, box.width * aspect) } });
  fidelity.push({ viewer: v, "SSIM vs LibreOffice": ssim(join(root, "out/png", `${basename(n, extname(n))}-opt.png`), shot).atOutput });
}
console.table(fidelity);
await browser.close();
web.server.close();
