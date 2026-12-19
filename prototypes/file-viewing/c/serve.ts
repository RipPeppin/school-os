import { readFileSync, existsSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, basename } from "node:path";
import { gzipSync } from "node:zlib";
import * as esbuild from "esbuild";

const here = import.meta.dirname;
const out = join(here, "out");
const pdfjs = join(here, "node_modules", "pdfjs-dist");
const TYPES: Record<string, string> = {
  ".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html", ".avif": "image/avif",
  ".mp4": "video/mp4", ".pdf": "application/pdf", ".wasm": "application/wasm",
};
const HTML = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>File</title><style>body{margin:0;font:14px system-ui}main{overflow:auto}img,video{display:block;width:100%}
section.docx{padding:16px!important;width:auto!important;min-height:0!important}section.docx img{max-width:100%;height:auto}
table{border-collapse:collapse}td,th{border:1px solid;padding:4px 8px;white-space:nowrap}</style>
<main></main><script type="module" src="/js/viewer.js"></script></html>`;

/** Viewer code sent (page, scripts, worker, fonts): DevTools misses what a worker fetches. */
export const sent = { code: 0 };

export async function serve() {
  rmSync(join(out, "js"), { recursive: true, force: true });
  await esbuild.build({
    entryPoints: [join(here, "viewer.ts")], bundle: true, splitting: true, format: "esm",
    minify: true, outdir: join(out, "js"), logLevel: "error",
  });
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    const name = basename(path); // basename only: no traversal
    const file =
      path.startsWith("/js/") ? join(out, "js", name)
      : path.startsWith("/store/") ? join(out, "store", name)
      : path.startsWith("/fonts/") ? join(pdfjs, "standard_fonts", name)
      : path.startsWith("/wasm/") ? join(pdfjs, "wasm", name)
      : path === "/pdf.worker.mjs" ? join(pdfjs, "legacy", "build", "pdf.worker.min.mjs")
      : null;
    if (path !== "/" && (!file || !existsSync(file))) return void res.writeHead(404).end();
    let body: Buffer = file ? readFileSync(file) : Buffer.from(HTML);
    const type = file ? (TYPES[extname(file)] ?? "application/octet-stream") : "text/html";
    const headers: Record<string, string | number> = { "content-type": type, "accept-ranges": "bytes" };
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "");
    let status = 200;
    if (range) {
      const size = body.length;
      const start = range[1] ? Number(range[1]) : size - Number(range[2]);
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      headers["content-range"] = `bytes ${start}-${end}/${size}`;
      body = body.subarray(start, end + 1);
      status = 206;
    } else if (/javascript|html|wasm/.test(type)) {
      body = gzipSync(body); // the CDN would do this for code; stored files are already compressed
      headers["content-encoding"] = "gzip";
    }
    headers["content-length"] = body.length;
    if (!path.startsWith("/store/")) sent.code += body.length;
    res.writeHead(status, headers).end(body);
  });
  await new Promise<void>((r) => server.listen(Number(process.env.PORT ?? 0), r));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return { server, origin: `http://localhost:${address.port}` };
}
