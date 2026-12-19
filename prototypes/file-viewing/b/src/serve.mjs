// Dumb byte server: stands in for the bucket plus the static app. Range support so <video> behaves.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";

export const root = resolve(import.meta.dirname, "..");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4",
};
export async function serve() {
  const memory = new Map();
  const sent = { bytes: 0, log: [] };
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (req.method === "POST") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      memory.set(path, Buffer.concat(chunks));
      return res.end();
    }
    let body = memory.get(path);
    if (!body) {
      const file = join(root, path);
      if (!file.startsWith(root + sep)) return res.writeHead(403).end();
      body = await readFile(file).catch(() => null);
    }
    if (!body) return res.writeHead(404).end();
    const headers = { "content-type": TYPES[extname(path)] ?? "application/octet-stream", "accept-ranges": "bytes" };
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
    if (range) {
      const start = Number(range[1]);
      const end = range[2] ? Number(range[2]) : body.length - 1;
      headers["content-range"] = `bytes ${start}-${end}/${body.length}`;
      body = body.subarray(start, end + 1);
      res.writeHead(206, { ...headers, "content-length": body.length });
    } else res.writeHead(200, { ...headers, "content-length": body.length });
    sent.log.push([path, body.length]);
    res.end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, memory, sent, url: `http://127.0.0.1:${server.address().port}` };
}
