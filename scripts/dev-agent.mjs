// pnpm dev / pnpm dev:agent [--port <n>]: the web app on the school-os server, seeded with the fake school.
// Seeds this worktree's own databases on the shared PostgreSQL (`pnpm db:up`), starts apps/server on a free
// port, then the Vite dev server proxied to it: on --port (pnpm dev: 5173), else a free one. Waits until both
// answer, prints the URLs, and keeps running until stopped. Vite runs in this process and the server is
// its child, so stopping it, or killing it, leaves nothing behind.
import { createHash } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createServer as createNetServer } from "node:net";
import { fileURLToPath, pathToFileURL } from "node:url";

await import("./exit-with-parent.mjs");
const root = fileURLToPath(new URL("../", import.meta.url));
const web = fileURLToPath(new URL("../apps/web/", import.meta.url));
const serverDir = fileURLToPath(new URL("../apps/server/", import.meta.url));
const portArg = process.argv.indexOf("--port");
const askedPort = portArg > 0 ? Number(process.argv[portArg + 1]) : undefined;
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
      console.error(`dev: ${url} did not answer within 60 seconds.`);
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

const port = askedPort ?? (await freePort());
const local = `http://localhost:${port}`;
const tailscale = tailscaleIp ? `http://${tailscaleIp}:${port}` : "";

// This worktree's school, so seeding never wipes another worktree's or another thread's changes.
const base = new URL(
  process.env["CONTROL_DATABASE_URL"] ??
    "postgres://postgres:postgres@localhost:5432/school_os_control",
);
const name = `school_os_dev_${createHash("sha256").update(root).digest("hex").slice(0, 8)}`;
const database = (db) => Object.assign(new URL(base), { pathname: `/${db}` }).href;
const env = {
  ...process.env,
  CONTROL_DATABASE_URL: database(`${name}_control`),
  SEED_DATABASE_URL: database(name),
  SEED_HOSTNAME: "localhost",
  // The fake school's day, so its seeded records are today's (apps/server/src/clock.ts).
  CLOCK_START: "2026-12-09T15:00:00Z",
};

// Seeding migrates both databases, then loads a fresh fake school.
const seeded = spawnSync(process.execPath, ["--env-file=dev.env", "src/db/seed.ts"], {
  cwd: serverDir,
  env,
  stdio: ["ignore", "inherit", "inherit"],
});
if (seeded.status !== 0) {
  console.error(
    `dev: couldn't seed the fake school on ${base.host}. Is PostgreSQL up? Run \`pnpm db:up\`.`,
  );
  process.exit(1);
}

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
      ...env,
      PORT: String(serverPort),
      // Sign-in only accepts requests from these origins.
      TRUSTED_ORIGINS: [local, tailscale].filter(Boolean).join(","),
    },
    stdio: ["ignore", "inherit", "inherit"],
  },
);
server.once("exit", (code) => {
  console.error(`dev: the server stopped (exit code ${code}).`);
  process.exit(1);
});
process.on("exit", () => server.kill());
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(0));
// Any answer will do: /health says 503 while the database is down, which the app reports itself.
await waitFor(`${serverUrl}/health`, () => true);
process.env["SERVER_URL"] = serverUrl;
console.log(`dev:agent server: ${serverUrl}/`);

const vite = await createServer({ root: web, server: { host: true, port, strictPort: true } });
await vite.listen();
await waitFor(`${local}/`, (response) => response.status === 200);

console.log(`dev:agent ready: ${local}/`);
if (tailscale) console.log(`dev:agent tailscale: ${tailscale}/`);
