// pnpm dev:agent [--server]: starts the web app for an agent's browser check. Picks a free port, waits until
// the page answers, prints the URLs, and keeps running until stopped. Vite runs in this process, so stopping
// it leaves no server behind. With --server it also starts apps/server on its own free port, points the app
// at it (VITE_API=server), and stops it on exit.
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer as createNetServer } from "node:net";
import { fileURLToPath, pathToFileURL } from "node:url";

await import("./exit-with-parent.mjs");
const web = fileURLToPath(new URL("../apps/web/", import.meta.url));
const serverDir = fileURLToPath(new URL("../apps/server/", import.meta.url));
const withServer = process.argv.includes("--server");
// Vite is the web app's dependency, not the root's.
const { createServer } = await import(
  pathToFileURL(createRequire(`${web}package.json`).resolve("vite")).href
);

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createNetServer().once("error", reject);
    probe.listen(0, () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === "object" && address ? address.port : 0));
    });
  });

/** Polls `url` until `ready(response)`, for up to 60 seconds. */
async function waitFor(url, ready) {
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      if (ready(await fetch(url))) return;
    } catch {
      // Not answering yet.
    }
    if (Date.now() > deadline) {
      console.error(`dev:agent: ${url} did not answer within 60 seconds.`);
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

let tailscaleIp = "";
try {
  const out = execFileSync("tailscale", ["ip", "-4"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  tailscaleIp = out.trim().split(/\s+/)[0] ?? "";
} catch {
  // Tailscale isn't installed or isn't running.
}

const port = await freePort();
const local = `http://localhost:${port}`;
const tailscale = tailscaleIp ? `http://${tailscaleIp}:${port}` : "";

if (withServer) {
  const serverPort = await freePort();
  const serverUrl = `http://localhost:${serverPort}`;
  // Run node directly, without pnpm or --watch, so killing it leaves no child process behind.
  const server = spawn(
    process.execPath,
    [
      "--env-file=dev.env",
      `--import=${new URL("./exit-with-parent.mjs", import.meta.url).href}`,
      "src/main.ts",
    ],
    {
      cwd: serverDir,
      env: {
        ...process.env,
        PORT: String(serverPort),
        // Sign-in only accepts requests from these origins; development trusts only port 5173 otherwise.
        TRUSTED_ORIGINS: [local, tailscale].filter(Boolean).join(","),
      },
      stdio: ["ignore", "inherit", "inherit"],
    },
  );
  server.once("exit", (code) => {
    console.error(`dev:agent: the server stopped (exit code ${code}).`);
    process.exit(1);
  });
  process.on("exit", () => server.kill());
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(0));
  // Any answer will do: /health says 503 until the database is up, which the app reports itself.
  await waitFor(`${serverUrl}/health`, () => true);
  process.env["SERVER_URL"] = serverUrl;
  process.env["VITE_API"] = "server";
  console.log(`dev:agent server: ${serverUrl}/`);
}

const vite = await createServer({ root: web, server: { host: true, port, strictPort: true } });
await vite.listen();
await waitFor(`${local}/`, (response) => response.status === 200);

console.log(`dev:agent ready: ${local}/`);
if (tailscale) console.log(`dev:agent tailscale: ${tailscale}/`);
