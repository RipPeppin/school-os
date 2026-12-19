// node sweep-video.ts <h264|av1> <crf>
import { statSync } from "node:fs";
import { ffmpeg, ssim } from "./ssim.ts";

const [codec, crf] = process.argv.slice(2) as [string, string];
const src = "../../../scripts/bench-files/.corpus/video-1080p-30s.mp4";
const scale = "fps=30,scale=-2:720:flags=lanczos";
const enc = codec === "av1" ? ["-c:v", "libsvtav1", "-preset", "6"] : ["-c:v", "libx264", "-preset", "medium"];
const out = `out/sweep/${codec}-${crf}.mp4`;
const t = performance.now();
ffmpeg("-i", src, "-vf", scale, ...enc, "-crf", crf, "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out);
const s = ((performance.now() - t) / 1000).toFixed(1);
console.log(codec, "crf", crf, (statSync(out).size / 1e6).toFixed(2), "MB SSIM", ssim(src, out, scale).toFixed(4), "encode", s, "s");
