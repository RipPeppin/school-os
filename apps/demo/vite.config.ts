// Builds the demo: apps/web's own page with the demo's entry in place of the app's, and a worker
// that runs apps/server. Neither app has code for this; what a browser lacks is swapped in here.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { buildRecap } from "../web/recap.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The server reads two of the repository's own files as it loads; a browser gets their text instead. */
const readAtBuild: Plugin = {
  name: "read-at-build",
  enforce: "pre",
  transform(code, id) {
    if (!id.includes("/apps/server/src/")) return undefined;
    return code.replaceAll(
      /readFileSync\(new URL\("([^"]+)", import\.meta\.url\), "utf8"\)/g,
      (_, path: string) => JSON.stringify(readFileSync(new URL(path, `file://${id}`), "utf8")),
    );
  },
};

const demoPage: Plugin = {
  name: "demo-page",
  transformIndexHtml: {
    order: "pre",
    handler: (html) =>
      html
        .replace("/src/main.tsx", at("src/main.tsx"))
        .replace("<title>school-os</title>", "<title>school-os demo</title>"),
  },
  // Cloudflare reads _headers. The policy is a second lock on "nothing leaves the demo": the browser
  // itself refuses any address but this one.
  generateBundle: {
    order: "post",
    handler(_options, bundle) {
      const page = bundle["index.html"];
      const html = page?.type === "asset" ? String(page.source) : "";
      const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
        ([, body = ""]) => `'sha256-${createHash("sha256").update(body).digest("base64")}'`,
      );
      const policy = [
        "default-src 'self'",
        `script-src 'self' 'wasm-unsafe-eval' ${inline.join(" ")}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "font-src 'self' data:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'self'",
      ].join("; ");
      const source = [
        "/*",
        `  Content-Security-Policy: ${policy}`,
        "  X-Content-Type-Options: nosniff",
        "  Referrer-Policy: strict-origin-when-cross-origin",
        "/assets/*",
        "  Cache-Control: public, max-age=31536000, immutable",
        "",
      ].join("\n");
      this.emitFile({ type: "asset", fileName: "_headers", source });
      // The app registers its offline worker; the demo has none, so this one does nothing.
      const idle = "self.addEventListener('install', () => self.skipWaiting());\n";
      this.emitFile({ type: "asset", fileName: "sw.js", source: idle });
    },
  },
  // `vite preview` (the browser tests) answers with the same policy.
  configurePreviewServer(server) {
    const policy = /Content-Security-Policy: (.+)/.exec(readFileSync(at("dist/_headers"), "utf8"));
    server.middlewares.use((_request, response, next) => {
      if (policy?.[1]) response.setHeader("content-security-policy", policy[1]);
      next();
    });
  },
};

const { version } = JSON.parse(readFileSync(at("../../package.json"), "utf8"));
const node = at("src/server/node.ts");

export default defineConfig({
  root: at("../web"),
  define: {
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(version),
    "import.meta.env.VITE_RECAP": JSON.stringify(buildRecap()),
    "import.meta.env.VITE_DEMO": "true",
    // Vite would write an empty object here; the worker sets the real one (src/server/globals.ts).
    "process.env": "globalThis.process.env",
  },
  resolve: {
    alias: [
      { find: /^pg$/, replacement: at("src/server/pg.ts") },
      { find: /^node:crypto$/, replacement: at("src/server/crypto.ts") },
      { find: /^node:(dns|fs|fs\/promises|http|https|net|os|path|stream)$/, replacement: node },
      { find: /^(nodemailer|web-push|@aws-sdk\/client-s3|\.\/pdf-text\.ts)$/, replacement: node },
    ],
  },
  plugins: [react(), tailwindcss(), demoPage],
  worker: { format: "es", plugins: () => [readAtBuild] },
  build: { outDir: at("dist"), emptyOutDir: true, assetsInlineLimit: 0, target: "es2023" },
  preview: { port: 4392, strictPort: true },
});
