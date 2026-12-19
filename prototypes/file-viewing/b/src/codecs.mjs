import { chromium } from "playwright";
import { createServer } from "node:http";
const s = createServer((q, r) => r.writeHead(200, { "content-type": "text/html" }).end("<p>x")).listen(0);
for (const channel of ["msedge"]) {
  const b = await chromium.launch({ channel });
  const p = await b.newPage();
  await p.goto(`http://127.0.0.1:${s.address().port}`);
  console.log(channel, b.version(), JSON.stringify(await p.evaluate(async () => {
    const out = {};
    for (const type of ["image/webp", "image/avif", "image/jpeg"])
      out[type] = (await new OffscreenCanvas(8, 8).getContext("2d").canvas.convertToBlob({ type })).type;
    for (const [n, codec] of [["h264", "avc1.640028"], ["hevc", "hvc1.1.6.L93.B0"], ["av1", "av01.0.05M.08"], ["vp9", "vp09.00.31.08"]]) {
      out["enc " + n] = (await VideoEncoder.isConfigSupported({ codec, width: 1280, height: 720, bitrate: 2e6, framerate: 30 })).supported;
      out["dec " + n] = (await VideoDecoder.isConfigSupported({ codec })).supported;
    }
    out.aac = (await AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 96000 })).supported;
    return out;
  })));
  await b.close();
}
s.close();
