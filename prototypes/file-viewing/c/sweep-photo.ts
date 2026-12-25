import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import { ssim } from "./ssim.ts";

for (const name of ["photo-12mp.jpg", "screenshot-phone.png"]) {
  const src = sharp(`../../../scripts/bench-files/.corpus/${name}`).rotate()
    .resize(2048, 2048, { fit: "inside", withoutEnlargement: true });
  const ref = `out/sweep/${name}.ref.png`;
  await src.clone().png().toFile(ref);
  const cases = [
    ...[40, 50, 60, 70].map((q) => [`avif q${q}`, src.clone().avif({ quality: q })] as const),
    ...[60, 70, 80, 88].map((q) => [`webp q${q}`, src.clone().webp({ quality: q })] as const),
    ["webp lossless", src.clone().webp({ lossless: true })] as const,
  ];
  for (const [label, img] of cases) {
    const t = performance.now();
    const buf = await img.toBuffer();
    const ms = Math.round(performance.now() - t);
    const dec = "out/sweep/dec.png";
    await writeFile(dec, await sharp(buf).png().toBuffer());
    console.log(name, label, (buf.length / 1e3).toFixed(0), "kB", ssim(ref, dec).toFixed(4), ms, "ms");
  }
}
