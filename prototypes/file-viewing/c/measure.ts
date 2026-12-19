// Time and bytes to the first painted page/slide/frame, iPhone 13 profile.
// "phone" = 10 Mb/s down, 60 ms RTT, 4x slower CPU. Edge, because Playwright's Chromium has no H.264.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { statSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import sharp from "sharp";
import { sent, serve } from "./serve.ts";



const names: Record<string, string> = JSON.parse(readFileSync(join(import.meta.dirname, "out", "names.json"), "utf8"));
const shots = join(import.meta.dirname, "shots");
mkdirSync(shots, { recursive: true });

const { server, origin } = await serve();
const browser = await chromium.launch({ channel: "msedge" });
const results: Record<string, { bytes: number; ms: number; phoneMs: number; error?: string }> = {};
for (const [name, stored] of Object.entries(names)) {
  const row = { bytes: 0, ms: 0, phoneMs: 0 } as (typeof results)[string];
  for (const phone of [false, true]) {
    const context = await browser.newContext({ ...devices["iPhone 13"] });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    let bytes = 0;
    const fileRequests = new Set<string>();
    cdp.on("Network.requestWillBeSent", (e) => e.request.url.includes("/store/") && fileRequests.add(e.requestId));
    cdp.on("Network.dataReceived", (e) => fileRequests.has(e.requestId) && (bytes += e.dataLength));
    sent.code = 0;
    if (phone) {
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 60, downloadThroughput: 1.25e6, uploadThroughput: 2.5e5 });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    }
    const started = performance.now();
    await page.goto(`${origin}/?f=${stored}`);
    await page.waitForFunction(() => document.body.dataset.painted || document.body.dataset.error, null, { timeout: 30000 });
    const ms = Math.round(performance.now() - started);
    const error = await page.evaluate(() => document.body.dataset.error);
    if (error) row.error = error;
    if (phone) {
      row.phoneMs = ms;
      // The throttled run: what a phone has really fetched by then.
      const fraction = await page.evaluate(() => document.body.dataset.fraction);
      const file = fraction ? Number(fraction) * statSync(join(import.meta.dirname, "out", "store", stored)).size : bytes;
      row.bytes = Math.round(file + sent.code);
    } else {
      row.ms = ms;
      const shot = await page.screenshot({ scale: "css" });
      await sharp(shot).png({ palette: true, quality: 60 }).toFile(join(shots, `${name.replaceAll(".", "-")}.png`));
    }
    await context.close();
  }
  results[name] = row;
}
await browser.close();
server.close();
console.table(results);
writeFileSync(join(import.meta.dirname, "first-view.json"), JSON.stringify(results, null, 2));
