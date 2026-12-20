// `pnpm db:up`: makes sure the one development PostgreSQL container is running, the same server
// CI uses. Reuse it from every worktree and thread; don't start your own on another port.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const NAME = "school-os-pg";
// The image compose.yaml runs, so development, CI and production can't drift.
const IMAGE = readFileSync(new URL("../compose.yaml", import.meta.url), "utf8").match(
  /image: (postgres:\S+)/,
)[1];
const DATABASE_URL = "postgres://postgres:postgres@localhost:5432/school_os_control";

const docker = (...args) => spawnSync("docker", args, { encoding: "utf8" });
const fail = (message) => {
  console.error(`db:up: ${message}`);
  process.exit(1);
};

const info = docker("info", "--format", "{{.ServerVersion}}");
if (info.error || info.status !== 0) {
  fail(
    "Docker is not available. Start Docker Desktop (or the Docker daemon) and run `pnpm db:up` again,\n" +
      "or point CONTROL_DATABASE_URL at a PostgreSQL 19 server.",
  );
}

const state = docker("inspect", "--format", "{{.State.Running}}", NAME);
// The image sets PG_MAJOR. An older container keeps running its old version until it is removed.
const env = docker("inspect", "--format", "{{json .Config.Env}}", NAME).stdout;
const major = env.match(/PG_MAJOR=(\d+)/)?.[1];
const wanted = IMAGE.match(/^postgres:(\d+)/)[1];
if (major && major !== wanted) {
  fail(
    `${NAME} runs PostgreSQL ${major}, but this checkout needs ${wanted}. It holds only generated data:\n` +
      `run \`docker rm -f -v ${NAME} && pnpm db:up\` when no other test run is using it.`,
  );
}
const run =
  state.status !== 0
    ? docker(
        "run",
        "-d",
        "--name",
        NAME,
        "-e",
        "POSTGRES_PASSWORD=postgres",
        "-p",
        "5432:5432",
        IMAGE,
      )
    : state.stdout.trim() === "true"
      ? null
      : docker("start", NAME);
if (run && run.status !== 0) {
  fail(`could not start ${NAME} (is port 5432 already taken?):\n${run.stderr.trim()}`);
}
console.log(run ? `db:up: started ${NAME}` : `db:up: ${NAME} is already running`);

// -h localhost: during first-run setup the image's temporary server listens only on its socket,
// so this waits for the real one.
for (let tries = 0; ; tries++) {
  if (docker("exec", NAME, "pg_isready", "-q", "-U", "postgres", "-h", "localhost").status === 0) {
    break;
  }
  if (tries >= 60) fail(`${NAME} did not accept connections within 60 seconds.`);
  await sleep(1000);
}

// Only generated data lives here, so skip crash-safe disk writes: with them, parallel test runs wait
// minutes to create and drop databases. After a crash, remove the container and run this again.
const settings = ["fsync", "full_page_writes", "synchronous_commit"];
const sql = [...settings.map((s) => `alter system set ${s} = off`), "select pg_reload_conf()"];
const tuned = docker("exec", NAME, "psql", "-qU", "postgres", ...sql.flatMap((s) => ["-c", s]));
if (tuned.status !== 0) console.warn(`db:up: could not speed up ${NAME}:\n${tuned.stderr.trim()}`);

console.log(
  `db:up: ready. The server and tests use this URL by default:\nCONTROL_DATABASE_URL=${DATABASE_URL}`,
);
