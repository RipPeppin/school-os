// SSIM (ffmpeg, "All") between a reference image and a candidate, both as image buffers.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import sharp from "sharp";

const tmp = `${import.meta.dirname}/out/tmp`;
mkdirSync(tmp, { recursive: true });

export function ffmpegSsim(a: string, b: string, filter: string): number {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-i", a, "-i", b, "-lavfi", filter, "-f", "null", "-"], {
    encoding: "utf8",
  });
  const m = /All:([0-9.]+)/.exec(r.stderr);
  if (!m?.[1]) throw new Error(r.stderr.slice(-600));
  return Number(m[1]);
}

/** Compares at the reference's size: the candidate is scaled to match. */
export async function ssim(ref: Uint8Array, out: Uint8Array): Promise<number> {
  const id = randomUUID();
  const meta = await sharp(ref).metadata();
  const a = `${tmp}/${id}-a.png`;
  const b = `${tmp}/${id}-b.png`;
  writeFileSync(a, await sharp(ref).removeAlpha().png().toBuffer());
  writeFileSync(
    b,
    await sharp(out).resize(meta.width, meta.height, { fit: "fill" }).removeAlpha().png().toBuffer(),
  );
  return ffmpegSsim(a, b, "[0:v]format=yuv444p[x];[1:v]format=yuv444p[y];[x][y]ssim");
}
