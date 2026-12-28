// Everything backups need, done by one command that the backup service runs every hour (#879): a daily
// backup, the encrypted copy off the server, a weekly restore into a scratch database, and word to the
// host when something is wrong. What it found is kept in the backup folder, so `backup-status` can
// answer at any time without doing anything.
import { mkdir, readdir, readFile, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import * as z from "zod";
import { config } from "../config.ts";
import { closeSchoolDb, CONTROL_DATABASE_URL, schoolDb } from "../db/index.ts";
import { dropDatabase, ensureDatabase } from "../db/migrate.ts";
import { errorKind } from "../log.ts";
import { configuredEmail, type EmailSender } from "../notifications.ts";
import { createStorage } from "../storage.ts";
import { backup, EXPORT_ENDING, readBackup, readBackupHead, rebuild, restore } from "./backup.ts";
import {
  AdminError,
  BACKUP_LOCK,
  defaultDatabaseUrl,
  errorText,
  exclusive,
  schoolIds,
} from "./context.ts";
import { addSchool, install } from "./lifecycle.ts";
import { configuredOffsite, type Offsite } from "./offsite.ts";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** The service runs hourly: a state older than this means it stopped. */
const SILENT_AFTER = 3 * HOUR;
const LEAST_FREE = 0.1;

const State = z.object({
  ranAt: z.iso.datetime(),
  /** The newest backup of each school that is off the server, and when it got there. */
  copied: z.array(z.string()).default([]),
  copiedAt: z.iso.datetime().optional(),
  testedAt: z.iso.datetime().optional(),
  /** Where the tested backup came from: turning the off-server copy on calls for a new test. */
  testedFrom: z.enum(["this server", "the off-server copy"]).optional(),
  /** Set while a test runs, so one that was killed is noticed. */
  testStartedAt: z.iso.datetime().optional(),
  /** What is wrong now, by check; each check clears its own when it passes. */
  problems: z.record(z.string(), z.string()).default({}),
  /** The checks the host was last emailed about, and when. */
  told: z.array(z.string()).default([]),
  toldAt: z.iso.datetime().optional(),
});
type State = z.infer<typeof State>;

const statePath = (dir: string) => join(dir, "state", "backup-routine.json");

async function readState(dir: string): Promise<State | undefined> {
  // A missing or damaged state only means every check runs again.
  const text = await readFile(statePath(dir), "utf8").catch(() => "null");
  try {
    return State.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

async function writeState(dir: string, state: State) {
  await mkdir(join(dir, "state"), { recursive: true });
  await writeFile(`${statePath(dir)}.partial`, JSON.stringify(state));
  await rename(`${statePath(dir)}.partial`, statePath(dir));
}

/** `<school>-<time>.json`, as `backup` names its files. */
const NAME = /^(.+)-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d\.\d{3}Z)\.json$/;

async function backupsIn(dir: string) {
  const names = await readdir(dir).catch(() => []);
  // By name is by time within a school, so the newest comes last.
  return names
    .toSorted((a, b) => a.localeCompare(b, "en"))
    .flatMap((name) => {
      const [, schoolId, day, hour, minute, rest] = NAME.exec(name) ?? [];
      return schoolId
        ? [{ name, schoolId, takenAt: Date.parse(`${day}T${hour}:${minute}:${rest}`) }]
        : [];
    });
}

/** Each school's newest backup file. */
async function newestIn(dir: string) {
  return new Map((await backupsIn(dir)).map((b) => [b.schoolId, b]));
}

/**
 * What the host may read in an email or a log. A failed query's message holds the rows it was
 * loading, so anything but our own errors is cut down to its kind.
 */
function safeText(error: unknown) {
  if (error instanceof AdminError) return error.message;
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return `Unexpected error: ${JSON.stringify(errorKind(cause))}`;
}

/** The scratch database's name can't be a school's: those start with `school_os_`. */
function scratchDatabase() {
  const url = new URL(CONTROL_DATABASE_URL);
  url.pathname = `/scratch_${url.pathname.slice(1)}`;
  return url.toString();
}

async function dropScratch() {
  await closeSchoolDb(scratchDatabase());
  await dropDatabase(scratchDatabase());
}

/** Loads each backup in `dir` into a scratch database and counts what arrived. Touches no school. */
async function tryRestore(dir: string, requireLock: () => void) {
  const copies = createStorage({ FILE_STORAGE_DIR: join(dir, "files") });
  const newest = await newestIn(dir);
  if (!newest.size) throw new AdminError("restore_test_failed", "The copy holds no backup.", "");
  for (const { name, schoolId } of newest.values()) {
    const content = await readBackup(join(dir, name));
    requireLock();
    const wrong: string[] = [];
    try {
      await dropScratch();
      requireLock();
      await ensureDatabase(scratchDatabase());
      requireLock();
      await rebuild(scratchDatabase(), content);
      const db = schoolDb(scratchDatabase());
      for (const [table, rows] of Object.entries(content.tables)) {
        requireLock();
        const { rows: counted } = await db.execute<{ n: number }>(
          sql`select count(*)::int as n from ${sql.identifier(table)}`,
        );
        if (counted[0]?.n !== rows.length)
          wrong.push(`${table} has ${counted[0]?.n} rows, not ${rows.length}`);
      }
    } finally {
      requireLock();
      await dropScratch();
    }
    let lost = 0;
    for (const key of content.files) {
      requireLock();
      const file = await copies.get(schoolId, key);
      if (file) await file.body.cancel();
      else lost += 1;
    }
    if (lost) wrong.push(`${lost} of ${content.files.length} uploaded files are missing`);
    if (wrong.length)
      throw new AdminError(
        "restore_test_failed",
        `${schoolId}'s backup ${name} does not come back whole: ${wrong.join("; ")}.`,
        "",
      );
  }
}

type Deps = {
  dir: string;
  now?: () => number;
  offsite?: Offsite | undefined;
  email?: EmailSender | undefined;
  hostEmail?: string | undefined;
};

/** Does whatever is due, then tells the host. Fails when anything is wrong, after doing the rest. */
export async function backupRun(deps: Deps) {
  let lockError: (() => Error | undefined) | undefined;
  let observedLoss = false;
  try {
    // One run at a time, its notes and emails included. A second one stops with `busy`.
    return await exclusive(
      "backup-run",
      (readLockError, checkLock) => {
        lockError = readLockError;
        return routine(
          deps,
          () => {
            const lost = readLockError();
            if (lost) observedLoss = true;
            return lost;
          },
          checkLock,
        );
      },
      BACKUP_LOCK,
    );
  } catch (error) {
    if (lockError) {
      const lost = lockError();
      if (!lost || observedLoss) throw error;
      // The connection can fail while saving the report or sending a health ping.
      // Record that failure without repeating any backup work.
      return routine(deps, () => lost);
    }
    if (error instanceof AdminError) throw error;
    // The control database didn't answer, so nothing could run: the host must still hear of it.
    return routine(deps, () => error);
  }
}

async function routine(
  {
    dir,
    now = Date.now,
    offsite = configuredOffsite(dir),
    email = configuredEmail,
    hostEmail = config.HOST_EMAIL,
  }: Deps,
  lockError: () => unknown,
  checkLock?: () => Promise<void>,
) {
  await mkdir(dir, { recursive: true });
  const iso = () => new Date(now()).toISOString();
  const state: State = (await readState(dir)) ?? State.parse({ ranAt: iso() });
  const problems = new Map(Object.entries(state.problems));
  const requireLock = () => {
    const error = lockError();
    if (error) throw error;
  };
  /** Runs one check: its problem is whatever it throws, and passing clears the last one. */
  const check = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
      problems.delete(name);
      return true;
    } catch (error) {
      problems.set(name, safeText(error));
      return false;
    }
  };

  const work = async () => {
    const ids = await schoolIds();
    requireLock();
    // A school that is gone can't clear its own problem.
    for (const name of problems.keys())
      if (name.startsWith("backup of ") && !ids.includes(name.slice(10))) problems.delete(name);
    const before = await newestIn(dir);
    let backedUp = true;
    for (const id of ids) {
      requireLock();
      if (now() - (before.get(id)?.takenAt ?? 0) < DAY) {
        // Backed up by hand after a failure, perhaps.
        problems.delete(`backup of ${id}`);
        continue;
      }
      // One school's failure doesn't cost the others their backup.
      const ok = await check(`backup of ${id}`, async () => {
        await backup({ school: id, dir });
      });
      backedUp &&= ok;
    }
    // Old backups go only after every school has a new one, and never on an install with no schools
    // yet: a lost server's backups may be waiting there.
    requireLock();
    if (ids.length && backedUp) await prune(dir, now());

    const newest = await newestIn(dir);
    const names = [...newest.values()].map((b) => b.name);
    requireLock();
    if (offsite && names.length && names.join() !== state.copied.join())
      await check("copy off the server", async () => {
        if (state.copiedAt && !(await offsite.exists()))
          throw new AdminError(
            "offsite_gone",
            `The off-server storage is empty, but it held a copy on ${state.copiedAt}. Nothing was sent. If you emptied it on purpose, delete ${statePath(dir)} to start over.`,
            "",
          );
        const files = await filesOf(dir, names);
        requireLock();
        await offsite.save(dir, files, config.BACKUP_KEEP_DAYS);
        state.copied = names;
        state.copiedAt = iso();
      });
    if (!offsite) problems.delete("copy off the server");

    requireLock();
    // Confirm the session survived the copy before touching shared restore resources.
    await checkLock?.();
    await testWhenDue(names);
  };

  const testWhenDue = async (names: string[]) => {
    const from = offsite ? "the off-server copy" : "this server";
    const fetched = join(dir, ".restore-test");
    if (!names.length || (offsite && !state.copiedAt)) return;
    const cutOff = state.testStartedAt !== undefined;
    if (cutOff) {
      problems.set("restore test", "The last restore test was cut off before it finished.");
      await dropScratch();
      requireLock();
      await rm(fetched, { recursive: true, force: true });
      requireLock();
    }
    const last = state.testStartedAt ?? state.testedAt;
    const wait = problems.has("restore test") ? DAY : 7 * DAY;
    const moved = state.testedFrom !== from && !cutOff;
    if (last && !moved && now() - Date.parse(last) < wait) return;
    state.testStartedAt = iso();
    state.testedFrom = from;
    await writeState(dir, { ...state, problems: Object.fromEntries(problems) });
    requireLock();
    await check("restore test", async () => {
      try {
        await rm(fetched, { recursive: true, force: true });
        requireLock();
        if (offsite) await offsite.fetch("latest", fetched);
        requireLock();
        await tryRestore(offsite ? fetched : dir, requireLock);
      } finally {
        requireLock();
        await rm(fetched, { recursive: true, force: true });
      }
    });
    requireLock();
    state.testedAt = state.testStartedAt;
    state.testStartedAt = undefined;
  };

  await check("backup routine", async () => {
    requireLock();
    await work();
  });
  await check("disk space", async () => {
    const disk = await statfs(dir);
    const free = disk.bavail / disk.blocks;
    if (free < LEAST_FREE)
      throw new AdminError(
        "disk_nearly_full",
        `Only ${Math.floor(free * 100)}% of the disk that holds the backups is free.`,
        "",
      );
  });

  state.ranAt = iso();
  const lost = lockError();
  if (lost) problems.set("backup routine", safeText(lost));
  state.problems = Object.fromEntries(problems);
  await tellHost(state, now(), email, hostEmail);
  await writeState(dir, state);
  if (!problems.size) await ping();
  return report(dir, state);
}

/** Every path, inside `dir`, that the named backups need to be restored. */
async function filesOf(dir: string, names: string[]) {
  const paths: string[] = [];
  for (const name of names) {
    const path = join(dir, name);
    const { schoolId, files } = (await readBackupHead(path)) ?? (await readBackup(path));
    // Each stored file keeps its type in a file beside it (storage.ts).
    const stored = files.map((key) => `files/${schoolId}/${key}`);
    paths.push(name, ...stored.flatMap((file) => [file, `${file}.type`]));
  }
  return paths;
}

async function prune(dir: string, now: number) {
  for (const { name, takenAt } of await backupsIn(dir))
    if (now - takenAt > config.BACKUP_KEEP_DAYS * DAY) await rm(join(dir, name));
  for (const name of await readdir(dir)) {
    const days = name.endsWith(".partial")
      ? 1
      : name.endsWith(EXPORT_ENDING)
        ? config.BACKUP_KEEP_DAYS
        : Infinity;
    if (now - (await stat(join(dir, name))).mtimeMs > days * DAY) await rm(join(dir, name));
  }
}

/** Emails the host when what is wrong changes, once a day while it lasts, and when it is over. */
async function tellHost(
  state: State,
  now: number,
  email: EmailSender | undefined,
  to: string | undefined,
) {
  const names = Object.keys(state.problems).toSorted();
  const same = names.join() === state.told.join();
  if (same && (!names.length || now - Date.parse(state.toldAt ?? state.ranAt) < DAY)) return;
  if (!email || !to) return;
  try {
    await email({
      to,
      subject: names.length
        ? "school-os backups need attention"
        : "school-os backups are working again",
      text: names.length
        ? `${names.map((name) => `${name}: ${state.problems[name]}`).join("\n\n")}\n\nSee all of it with: school-os backup-status --dir /backups\nThe deploy guide says what to do about each one.\n`
        : "Every check passed on the last run.\n",
    });
    state.told = names;
    state.toldAt = new Date(now).toISOString();
  } catch (error) {
    // Not marked as told, so the next run tries again.
    console.error(`Could not email the host: ${JSON.stringify(errorKind(error))}`);
  }
}

/** Tells the outside monitor that all is well. It raises the alarm when this stops. */
async function ping() {
  if (!config.BACKUP_PING_URL) return;
  try {
    await fetch(config.BACKUP_PING_URL, { signal: AbortSignal.timeout(10_000) });
  } catch (error) {
    console.error(`Could not reach BACKUP_PING_URL: ${JSON.stringify(errorKind(error))}`);
  }
}

async function report(dir: string, state: State) {
  const schools = [...(await newestIn(dir)).values()].map(({ schoolId, name, takenAt }) => ({
    id: schoolId,
    file: name,
    takenAt: new Date(takenAt).toISOString(),
  }));
  const wrong = Object.entries(state.problems);
  if (wrong.length)
    throw new AdminError(
      "backups_unhealthy",
      wrong.map(([name, detail]) => `${name}: ${detail}`).join("\n"),
      "See Backups in docs/deploy.md, then run school-os backup-run again.",
    );
  return {
    message: [
      ...(schools.length
        ? schools.map((s) => `${s.id}: backed up ${s.takenAt}`)
        : ["No backups yet."]),
      `Copied off the server: ${state.copiedAt ?? "never (RESTIC_REPOSITORY is not set, or nothing to copy yet)"}`,
      `Restore last tested: ${state.testedAt ? `${state.testedAt}, from ${state.testedFrom}` : "never"}`,
    ].join("\n"),
    schools,
    copiedAt: state.copiedAt ?? null,
    testedAt: state.testedAt ?? null,
    testedFrom: state.testedFrom ?? null,
  };
}

/** How the backups are, from the last run's own notes. Changes nothing. */
export async function backupStatus({ dir, now = Date.now }: { dir: string; now?: () => number }) {
  const state = await readState(dir);
  if (!state || now() - Date.parse(state.ranAt) > SILENT_AFTER)
    throw new AdminError(
      "backups_silent",
      state ? `Backups last ran at ${state.ranAt}.` : `Backups have not run in ${dir} yet.`,
      "Check that the backup service is running: docker compose ps backup",
    );
  return report(dir, state);
}

/** Brings schools back from the off-server copy, adding to this server any it doesn't know. */
export async function restoreOffsite(opts: {
  dir: string;
  school?: string | undefined;
  snapshot?: string | undefined;
  yes?: boolean;
  offsite?: Offsite | undefined;
  databaseUrl?: (schoolId: string) => string;
}) {
  const { offsite = configuredOffsite(opts.dir), snapshot = "latest" } = opts;
  if (!opts.yes)
    throw new AdminError(
      "confirmation_required",
      "This replaces all of the data of each school it brings back.",
      "school-os restore-offsite --yes",
    );
  if (!offsite)
    throw new AdminError(
      "missing_option",
      "RESTIC_REPOSITORY is not set, so there is no off-server copy to read.",
      "Set RESTIC_REPOSITORY and RESTIC_PASSWORD in .env",
    );
  if (!/^(latest|[0-9a-f]{8,64})$/.test(snapshot))
    throw new AdminError("missing_option", "--snapshot is latest, or an ID from restic.", "");
  const from = join(opts.dir, ".restore-offsite");
  const back = [];
  try {
    await rm(from, { recursive: true, force: true });
    await offsite.fetch(snapshot, from);
    const found = [...(await newestIn(from)).values()].filter(
      (b) => !opts.school || b.schoolId === opts.school,
    );
    if (!found.length)
      throw new AdminError(
        "unknown_school",
        `The off-server copy holds no backup${opts.school ? ` of ${opts.school}` : ""}. Nothing was changed.`,
        "school-os restore-offsite --yes",
      );
    await install();
    const known = new Set(await schoolIds());
    for (const { schoolId, name } of found) {
      const file = join(from, name);
      if (!known.has(schoolId)) {
        const content = await readBackup(file);
        if (content.format !== 2)
          throw new AdminError("bad_backup", `${name} does not say its host name.`, "");
        await addSchool({
          id: schoolId,
          hostname: content.control.hostname,
          // The restore brings the real name back a moment later.
          name: schoolId,
          databaseUrl: (opts.databaseUrl ?? defaultDatabaseUrl)(schoolId),
        });
      }
      const { missingFiles } = await restore({ file, yes: true });
      back.push({ id: schoolId, missingFiles });
    }
  } catch (error) {
    if (!back.length) throw error;
    throw new AdminError(
      "restore_incomplete",
      `Brought back ${back.map((s) => s.id).join(", ")}, then stopped: ${errorText(error)}`,
      "Fix the cause, then run it again with --school for each of the others.",
    );
  } finally {
    await rm(from, { recursive: true, force: true });
  }
  const lines = back.map(
    ({ id, missingFiles: { length } }) =>
      `Brought back ${id}.${length ? ` ${length} stored file(s) were not in the copy.` : ""}`,
  );
  return { message: lines.join("\n"), schools: back };
}
