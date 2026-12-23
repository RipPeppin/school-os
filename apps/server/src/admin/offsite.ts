// The off-server copy of the backups (#879): restic encrypts it before it leaves this server and sends
// it to S3-compatible storage. Off until RESTIC_REPOSITORY is set. docs/deploy.md says how to set up
// the storage so that these credentials can't destroy what is already there.
import { spawn } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { config } from "../config.ts";
import { AdminError } from "./context.ts";

export interface Offsite {
  /** Is there a copy at all? False for storage nothing was ever written to, or that was emptied. */
  exists(): Promise<boolean>;
  /** Saves these files (paths inside `dir`) as today's copy, and drops copies older than `keepDays`. */
  save(dir: string, files: string[], keepDays: number): Promise<void>;
  /** Writes a copy into the folder `to`, checking every byte. */
  fetch(snapshot: string, to: string): Promise<void>;
}

/** restic's exit code for storage that holds no repository. */
const NO_REPOSITORY = 10;

/** restic, with its temporary files in the backup folder `home`. */
function resticIn(home: string): Offsite {
  const temp = resolve(home, ".restic-tmp");
  /** Runs restic with only the settings it needs, and returns its exit code. */
  function restic(args: string[], opts: { cwd?: string; stdin?: string } = {}) {
    return new Promise<{ code: number | null; error: string }>((done, reject) => {
      const child = spawn("restic", ["--no-cache", "--quiet", "--retry-lock", "5m", ...args], {
        cwd: opts.cwd,
        env: {
          // Packs wait here, already encrypted, while they upload: on a slow line more than /tmp holds.
          TMPDIR: temp,
          PATH: "/usr/local/bin:/usr/bin:/bin",
          RESTIC_REPOSITORY: config.RESTIC_REPOSITORY,
          RESTIC_PASSWORD: config.RESTIC_PASSWORD,
          AWS_ACCESS_KEY_ID: config.BACKUP_ACCESS_KEY_ID,
          AWS_SECRET_ACCESS_KEY: config.BACKUP_SECRET_ACCESS_KEY,
          // Collect garbage sooner: the backup service shares a small memory limit (compose.yaml).
          GOGC: "20",
        },
        stdio: ["pipe", "ignore", "pipe"],
      });
      let error = "";
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (text: string) => (error = (error + text).slice(-2000)));
      child.on("error", reject);
      child.on("close", (code) => done({ code, error: error.trim() }));
      // restic may stop before it reads its input; its exit code says why.
      child.stdin.on("error", () => {});
      child.stdin.end(opts.stdin);
    });
  }

  async function run(args: string[], opts?: { cwd?: string; stdin?: string }) {
    const { code, error } = await restic(args, opts);
    if (code !== 0)
      throw new AdminError(
        "offsite_failed",
        `restic ${args[0]} failed (exit ${code}): ${error}`,
        "Check RESTIC_REPOSITORY, RESTIC_PASSWORD, BACKUP_ACCESS_KEY_ID and BACKUP_SECRET_ACCESS_KEY.",
      );
  }

  return {
    async exists() {
      const { code } = await restic(["cat", "config"]);
      if (code === 0) return true;
      if (code === NO_REPOSITORY) return false;
      // Any other answer (a wrong password, no network) is an error with restic's own words.
      await run(["cat", "config"]);
      return true;
    },
    async save(dir, files, keepDays) {
      // Fresh each time: a killed run leaves its packs behind.
      await rm(temp, { recursive: true, force: true });
      await mkdir(temp, { recursive: true });
      if (!(await this.exists())) await run(["init"]);
      // Locks a killed run left behind; restic keeps those still in use.
      await run(["unlock"]);
      // One host name for every container, so each copy builds on the one before.
      await run(["backup", "--host", "school-os", "--files-from-raw", "-"], {
        cwd: dir,
        stdin: files.map((file) => `${file}\0`).join(""),
      });
      // No unused data stays: by default restic keeps some, and it may hold records a school deleted.
      const old = ["--keep-within", `${keepDays}d`, "--prune", "--max-unused", "0"];
      await run(["forget", "--group-by", "", ...old]);
    },
    async fetch(snapshot, to) {
      await mkdir(temp, { recursive: true });
      // Reads only, so a lock left by the lost server must not hold it up.
      await run(["restore", snapshot, "--target", to, "--verify", "--no-lock"]);
    },
  };
}

export const configuredOffsite = (home: string) =>
  config.RESTIC_REPOSITORY ? resticIn(home) : undefined;
