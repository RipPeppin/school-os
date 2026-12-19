// Picks image settings: size, SSIM and encode time per format/quality.
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { ssim } from "./ssim.ts";

const corpus = `${import.meta.dirname}/../../../scripts/bench-files/.corpus`;
const rows = [];
for (const name of ["photo-12mp.jpg", "screenshot-phone.png"]) {
  const original = readFileSync(`${corpus}/${name}`);
  const resized = await sharp(original).rotate().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true }).png().toBuffer();
  const tries = {
    "webp q75": (s: sharp.Sharp) => s.webp({ quality: 75 }),
    "webp q82": (s: sharp.Sharp) => s.webp({ quality: 82 }),
    "webp q90": (s: sharp.Sharp) => s.webp({ quality: 90 }),
    "webp lossless": (s: sharp.Sharp) => s.webp({ lossless: true }),
    "avif q50": (s: sharp.Sharp) => s.avif({ quality: 50 }),
    "avif q60": (s: sharp.Sharp) => s.avif({ quality: 60 }),
    "avif q70": (s: sharp.Sharp) => s.avif({ quality: 70 }),
  };
  for (const [label, encode] of Object.entries(tries)) {
    const t = performance.now();
    const out = await encode(sharp(resized)).toBuffer();
    const ms = Math.round(performance.now() - t);
    rows.push({ name, label, KB: Math.round(out.length / 1000), ssimAtOutputSize: await ssim(resized, out), ssimAtOriginalSize: await ssim(original, out), ms });
  }
}
console.table(rows);
