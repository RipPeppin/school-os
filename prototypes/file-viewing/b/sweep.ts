// Size vs SSIM for the lossy settings. node sweep.ts
import { execFileSync } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { optimise } from "./pipeline.ts";
import { root } from "./src/serve.mjs";
import { ssim } from "./src/ssim.mjs";

const corpus = join(root, "../../../scripts/bench-files/.corpus");
await mkdir(join(root, "out/sweep"), { recursive: true });
const rows = [];
async function one(name: string, label: string, options: object) {
  const file = { name, type: "", bytes: await readFile(join(corpus, name)) };
  try {
    const r = await optimise(file, options);
    const out = join(root, "out/sweep", `${name}-${label}.${r.ext}`);
    await writeFile(out, r.bytes);
    rows.push({ name, label, MB: +(r.bytes.length / 1e6).toFixed(3), ms: r.ms, ...ssim(join(corpus, name), out) });
  } catch (e) {
    rows.push({ name, label, error: String(e).slice(0, 150) });
  }
}
for (const q of [0.6, 0.7, 0.8, 0.9]) await one("photo-12mp.jpg", `webp q${q}`, { image: { quality: q } });
for (const q of [0.8, 0.9]) await one("screenshot-phone.png", `webp q${q}`, { image: { quality: q } });
for (const [codec, bitrate] of [["avc", 8e5], ["avc", 1e6], ["avc", 12e5], ["avc", 15e5], ["avc", 25e5], ["av1", 8e5], ["vp9", 1e6]] as const)
  await one("video-1080p-30s.mp4", `${codec} ${bitrate / 1e6}M`, { video: { codec, bitrate } });
console.table(rows);
