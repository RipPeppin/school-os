// Static server with Range, paced like a middling mobile link, counting the bytes it sends per path.
import { createReadStream, readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html", ".mjs": "text/javascript", ".pdf": "application/pdf", ".avif": "image/avif",
  ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png", ".mp4": "video/mp4", ".wasm": "application/wasm",
};
export const BITS_PER_SECOND = 10e6;
export const LATENCY_MS = 60;

export async function serve(roots: Record<string, string>) {
  const sent = new Map<string, number>();
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    const [prefix, root] = Object.entries(roots).find(([p]) => path.startsWith(p)) ?? [];
    const file = root && prefix ? resolve(root, path.slice(prefix.length)) : "";
    if (!root || !file.startsWith(resolve(root) + sep) || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
      res.writeHead(404).end();
      return;
    }
    if (/\.(mjs|html|wasm)$/.test(file)) {
      const body = gzipSync(readFileSync(file));
      await new Promise((r) => setTimeout(r, LATENCY_MS + (body.length * 8000) / BITS_PER_SECOND));
      res.writeHead(200, { "content-type": TYPES[extname(file)], "content-encoding": "gzip", "cache-control": "max-age=3600" }).end(body);
      sent.set(path, (sent.get(path) ?? 0) + body.length);
      return;
    }
    const size = statSync(file).size;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    const start = range ? (range[1] ? Number(range[1]) : size - Number(range[2])) : 0;
    const end = range?.[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    await new Promise((r) => setTimeout(r, LATENCY_MS));
    res.writeHead(range ? 206 : 200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      "content-length": end - start + 1,
      "accept-ranges": "bytes",
      "cache-control": "no-store",
      ...(range ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
    });
    const stream = createReadStream(file, { start, end, highWaterMark: 16384 });
    for await (const chunk of stream) {
      if (res.destroyed) break;
      res.write(chunk);
      sent.set(path, (sent.get(path) ?? 0) + chunk.length);
      await new Promise((r) => setTimeout(r, (chunk.length * 8000) / BITS_PER_SECOND));
    }
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return { url: `http://127.0.0.1:${address.port}`, sent, close: () => (server.closeAllConnections(), server.close()) };
}
