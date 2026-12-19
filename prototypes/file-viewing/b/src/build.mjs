import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { readFile, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { root } from "./serve.mjs";

export const VIEWERS = ["image", "video", "docx", "xlsx", "pptx", "pdf", "pptx2"];
// gzip bytes of everything a reader downloads for one viewer: the page, its chunks and any worker.
export const jsBytes = {};

export async function buildAll() {
  const common = { bundle: true, minify: true, format: "esm", platform: "browser", target: "es2022", logLevel: "warning",
    define: { "process.env.NODE_ENV": '"production"' }, absWorkingDir: root };
  await build({ ...common, entryPoints: ["src/optimise.js"], outfile: "dist/optimise.js" });
  const viewers = await build({ ...common, entryPoints: VIEWERS.map((v) => `src/view/${v}.js`), outdir: "dist/view", splitting: true, metafile: true });
  await copyFile(join(root, "node_modules/pdfjs-dist/build/pdf.worker.min.mjs"), join(root, "dist/pdf.worker.min.mjs"));
  const gz = async (p) => gzipSync(await readFile(join(root, p)), { level: 9 }).length;
  const html = await gz("src/view.html");
  const { outputs } = viewers.metafile;
  for (const v of VIEWERS) {
    const seen = new Set();
    const walk = (file) => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const i of outputs[file].imports) if (!i.external) walk(i.path);
    };
    walk(`dist/view/${v}.js`);
    let total = html;
    for (const f of seen) total += await gz(f);
    if (v === "pdf") total += await gz("dist/pdf.worker.min.mjs");
    jsBytes[v] = total;
  }
}
