import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { buildRecap } from "./recap.ts";

// The app calls the server's paths on its own origin, and the dev server passes them on to the
// school-os server. changeOrigin sends Host: localhost, the host the seed registers.
const server = process.env["SERVER_URL"] ?? "http://localhost:3000";
const target = { target: server, changeOrigin: true };

const { version } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);

// Writes sw.js with this build's shell: "/" (index.html), every bundled file and the public files.
// The cache name hashes them, so a deploy that changes any of them installs a new worker.
const appShellWorker: Plugin = {
  name: "app-shell-worker",
  apply: "build",
  enforce: "post",
  generateBundle(_options, bundle) {
    const publicDir = new URL("public/", import.meta.url);
    const hash = createHash("sha256");
    const files = Object.values(bundle).filter((file) => !file.fileName.endsWith(".map"));
    for (const file of files) hash.update(file.type === "chunk" ? file.code : file.source);
    // index.html is cached as "/", the address a navigation falls back to.
    const built = files.filter((f) => f.fileName !== "index.html").map((f) => `/${f.fileName}`);
    const copied = readdirSync(publicDir).map((name) => {
      hash.update(readFileSync(new URL(name, publicDir)));
      return `/${name}`;
    });
    const source = readFileSync(new URL("sw.js", import.meta.url), "utf8")
      .replace("/* SHELL */ []", JSON.stringify(["/", ...built, ...copied]))
      .replace("/* VERSION */", hash.digest("hex").slice(0, 16));
    this.emitFile({ type: "asset", fileName: "sw.js", source });
  },
};

export default defineConfig({
  define: {
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(version),
    "import.meta.env.VITE_RECAP": JSON.stringify(buildRecap()),
  },
  plugins: [react(), tailwindcss(), appShellWorker],
  server: {
    host: true,
    proxy: {
      "/rpc": target,
      "/auth": target,
      "/files": target,
      "/sign-in-methods": target,
      "/api": target,
      "/health": target,
      // Only the .ics feeds: /calendar itself is the app's calendar screen.
      "^/calendar/.+\\.ics": target,
      // Only the live event stream: /staff-hub itself is the app's Staff Hub screen.
      "/staff-hub/events": target,
    },
  },
});
