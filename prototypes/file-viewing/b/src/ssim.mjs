// ffmpeg SSIM (All). atOutput: reference scaled to the output's size. atOriginal: output scaled back up.
import { spawnSync } from "node:child_process";

const probe = (f) => spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate", "-of", "csv=p=0", f], { encoding: "utf8" }).stdout.trim().split(",");
function run(a, b, graph) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-i", a, "-i", b, "-lavfi", graph, "-an", "-f", "null", "-"], { encoding: "utf8" });
  return +(/All:([\d.]+)/.exec(r.stderr)?.[1] ?? NaN);
}
export function ssim(original, output) {
  const [ow, oh] = probe(original);
  const [w, h, rate] = probe(output);
  const video = original.endsWith(".mp4");
  const fps = video ? `fps=${rate},settb=AVTB,setpts=PTS-STARTPTS,` : "";
  const graph = (W, H) => `[0:v]${fps}scale=${W}:${H}:flags=lanczos,format=yuv420p[a];[1:v]${fps}scale=${W}:${H}:flags=lanczos,format=yuv420p[b];[a][b]ssim`;
  return { atOutput: run(original, output, graph(w, h)), atOriginal: run(original, output, graph(ow, oh)) };
}
