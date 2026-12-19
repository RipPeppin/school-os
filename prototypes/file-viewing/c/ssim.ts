import { execFileSync, spawnSync } from "node:child_process";

/** SSIM (All) of b against a. Both must have the same size; `filter` can rescale the reference. */
export function ssim(a: string, b: string, filter = "null"): number {
  const r = spawnSync("ffmpeg", [
    "-hide_banner", "-i", a, "-i", b, "-lavfi",
    `[0:v]${filter},format=yuv444p[x];[1:v]format=yuv444p[y];[x][y]ssim`, "-f", "null", "-",
  ], { encoding: "utf8" });
  const m = /All:([0-9.]+)/.exec(r.stderr);
  if (!m) throw new Error(r.stderr.slice(-800));
  return Number(m[1]);
}

export const ffmpeg = (...args: string[]) =>
  void execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
