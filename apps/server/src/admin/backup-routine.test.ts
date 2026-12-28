// The hourly backup routine and the off-server copy (#879). restic itself is a folder copy here;
// scripts/smoke.sh runs the real one. Needs PostgreSQL.
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PersonId } from "@school-os/contract";
import { Client } from "pg";
import * as z from "zod";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { describePostgres } from "../testing.ts";
import type { Offsite } from "./offsite.ts";

const HOUR = 3600_000;
const DAY = 24 * HOUR;

describePostgres("backup routine on PostgreSQL", { timeout: 60_000 }, () => {
  let admin: typeof import("../admin.ts");
  let index: typeof import("../db/index.ts");
  let migrate: typeof import("../db/migrate.ts");
  let config: typeof import("../config.ts").config;
  let root: string;
  let dir: string;
  let mails: { subject: string; text: string }[];
  const run = Date.now().toString(36);
  const [a, b] = [`rt-a-${run}`, `rt-b-${run}`];
  const url = (id: string) => {
    const u = new URL(index.CONTROL_DATABASE_URL);
    u.pathname = `/school_os_${id.replaceAll("-", "_")}`;
    return u.toString();
  };

  /** Off-server storage that is a folder: each save is one snapshot. */
  type Folder = Offsite & { snapshots: string[]; down: boolean };
  const folder = (at: string): Folder => {
    const snapshots: string[] = [];
    return {
      snapshots,
      down: false,
      async exists() {
        return snapshots.length > 0;
      },
      async save(from, files) {
        if (this.down) throw new Error("network");
        const to = join(at, String(snapshots.length));
        for (const file of files) {
          await mkdir(dirname(join(to, file)), { recursive: true });
          await cp(join(from, file), join(to, file));
        }
        snapshots.push(to);
      },
      async fetch(_snapshot: string, to: string) {
        const last = snapshots.at(-1);
        if (!last) throw new Error("no snapshot");
        await cp(last, to, { recursive: true });
      },
    };
  };
  const go = (at: number, offsite?: Offsite) =>
    admin.backupRun({
      dir,
      now: () => at,
      offsite,
      hostEmail: "host@example.org",
      email: async (mail) => void mails.push(mail),
    });
  /** Starts as if a restore was tested just now: each real one takes seconds. */
  const tested = async (at: number, from: string) => {
    await mkdir(join(dir, "state"));
    const time = new Date(at).toISOString();
    await writeFile(
      join(dir, "state", "backup-routine.json"),
      JSON.stringify({ ranAt: time, testedAt: time, testedFrom: from }),
    );
  };
  const unhealthy = (message: RegExp) => ({
    reason: "backups_unhealthy",
    message: expect.stringMatching(message),
  });
  const backups = async (id: string) =>
    (await readdir(dir)).filter((n) => n.startsWith(`${id}-`) && n.endsWith(".json"));

  beforeAll(async () => {
    const control = new URL(process.env["CONTROL_DATABASE_URL"]!);
    control.pathname = `/school_os_routine_test_control_${run}`;
    process.env["CONTROL_DATABASE_URL"] = control.toString();
    index = await import("../db/index.ts");
    admin = await import("../admin.ts");
    migrate = await import("../db/migrate.ts");
    ({ config } = await import("../config.ts"));
    root = await mkdtemp(join(tmpdir(), "school-os-routine-"));
    config.FILE_STORAGE_DIR = join(root, "live");
    await admin.install();
    for (const id of [a, b]) {
      await admin.addSchool({
        id,
        hostname: `${id}.test`,
        name: `${id} School`,
        databaseUrl: url(id),
      });
      const { db } = await admin.connect(id);
      await db.insert(index.schoolSchema.person).values({
        id: PersonId.parse(`${id}-p1`),
        schoolId: id,
        givenName: "Amal",
        familyName: "Test",
        roles: ["admin"],
      });
    }
    const { createStorage } = await import("../storage.ts");
    await createStorage().put(a, { type: "text/plain", body: new Blob(["homework"]).stream() });
  }, 60_000);

  beforeEach(async () => {
    dir = await mkdtemp(join(root, "backups-"));
    mails = [];
  });

  afterAll(async () => {
    const urls = [url(a), url(b), index.CONTROL_DATABASE_URL];
    await index.closeAll();
    for (const u of urls) await migrate.dropDatabase(u);
    await rm(root, { recursive: true, force: true });
  }, 60_000);

  it("backs up daily, copies off the server, tests a restore, and leaves no scratch data", async () => {
    const store = folder(join(root, "store-1"));
    const now = Date.now();
    const done = await go(now, store);
    expect(done.schools.map((s) => s.id).toSorted()).toEqual([a, b].toSorted());
    expect(done).toMatchObject({ testedFrom: "the off-server copy" });
    expect(mails).toEqual([]);
    // The file goes with its type, or a restore could not serve it.
    const [key] = (await readdir(join(store.snapshots[0]!, "files", a))).toSorted();
    expect(await readdir(join(store.snapshots[0]!, "files", a))).toContain(`${key}.type`);
    const { rows } = await index.controlDb.execute(
      `select 1 from pg_database where datname like 'scratch_%${run}'`,
    );
    expect(rows).toEqual([]);

    await go(now + HOUR, store);
    expect(await backups(a)).toHaveLength(1);
    expect(store.snapshots).toHaveLength(1);
    await go(now + DAY + HOUR, store);
    expect(await backups(a)).toHaveLength(2);
    expect(store.snapshots).toHaveLength(2);
    expect(await admin.backupStatus({ dir, now: () => now + DAY + 2 * HOUR })).toMatchObject({
      testedAt: done.testedAt,
    });
    await expect(admin.backupStatus({ dir, now: () => now + 3 * DAY })).rejects.toMatchObject({
      reason: "backups_silent",
    });
  });

  it("refuses a second run while one is going, instead of reporting old news", async () => {
    const store = folder(join(root, "store-7"));
    await tested(Date.now(), "the off-server copy");
    let second: unknown;
    const slow: Offsite = {
      exists: () => store.exists(),
      fetch: (...args) => store.fetch(...args),
      async save(...args) {
        second = await go(Date.now(), store).catch((error: unknown) => error);
        await store.save(...args);
      },
    };
    expect((await go(Date.now(), slow)).copiedAt).not.toBeNull();
    expect(second).toMatchObject({ reason: "busy" });
  });

  it("still tells the host when the control database is down", async () => {
    const lost = vi.spyOn(index.controlDb.$client, "connect").mockImplementation(() => {
      throw new Error("connect ECONNREFUSED");
    });
    try {
      await expect(go(Date.now())).rejects.toMatchObject(unhealthy(/backup routine/));
    } finally {
      lost.mockRestore();
    }
    expect(mails).toHaveLength(1);
  });

  const loseBackupLock = async () => {
    const { BACKUP_LOCK } = await import("./context.ts");
    const { rows } = await index.controlDb.$client.query<{ ended: boolean }>(
      `select pg_terminate_backend(pid, 5000) as ended from pg_locks
        where locktype = 'advisory' and classid = 0 and objid = $1 and objsubid = 1
          and database = (select oid from pg_database where datname = current_database())`,
      [BACKUP_LOCK],
    );
    expect(rows.some((row) => row.ended)).toBe(true);
  };

  it("reports a lost lock connection during a run", async () => {
    const store = folder(join(root, "store-lost-lock"));
    const fetch = vi.fn<Offsite["fetch"]>(store.fetch.bind(store));
    const disconnecting: Offsite = {
      exists: () => store.exists(),
      fetch,
      async save(...args) {
        await store.save(...args);
        await loseBackupLock();
      },
    };
    await expect(go(Date.now(), disconnecting)).rejects.toMatchObject(unhealthy(/backup routine/));
    expect(mails).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports a database restart in the middle of a backup", async () => {
    // Holding a table keeps the backup's transaction open until every connection is dropped.
    const holder = new Client(url(a));
    await holder.connect();
    try {
      await holder.query("begin; lock table person in access exclusive mode");
      const going = go(Date.now()).catch((error: unknown) => error);
      await vi.waitFor(
        async () => {
          const { rows } = await holder.query(
            "select 1 from pg_locks where relation = 'person'::regclass and not granted",
          );
          expect(rows).not.toEqual([]);
        },
        { timeout: 20_000 },
      );
      await holder.query(
        `select pg_terminate_backend(pid, 5000) from pg_stat_activity
          where datname = any($1) and pid <> pg_backend_pid()`,
        [[index.CONTROL_DATABASE_URL, url(a)].map((u) => new URL(u).pathname.slice(1))],
      );
      expect(await going).toMatchObject(unhealthy(/backup routine/));
    } finally {
      await holder.end();
    }
    expect(mails).toHaveLength(1);
  });

  it("records a lost lock even during the final health ping", async () => {
    const store = folder(join(root, "store-lost-lock-at-ping"));
    const now = Date.now();
    await tested(now, "the off-server copy");
    const previous = config.BACKUP_PING_URL;
    config.BACKUP_PING_URL = "https://ping.example.org";
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementationOnce(async () => {
      await loseBackupLock();
      return new Response();
    });
    try {
      await expect(go(now, store)).rejects.toMatchObject(unhealthy(/backup routine/));
      expect(mails).toHaveLength(1);
      expect(store.snapshots).toHaveLength(1);
      await expect(admin.backupStatus({ dir, now: () => now })).rejects.toMatchObject(
        unhealthy(/backup routine/),
      );
    } finally {
      fetch.mockRestore();
      config.BACKUP_PING_URL = previous;
    }
  });

  it("does not repeat the routine or alert when state cannot be saved", async () => {
    const store = folder(join(root, "store-unwritable-state"));
    store.down = true;
    await tested(Date.now(), "the off-server copy");
    await mkdir(join(dir, "state", "backup-routine.json.partial"));
    await expect(go(Date.now(), store)).rejects.toMatchObject({ code: expect.any(String) });
    expect(mails).toHaveLength(1);
  });

  it("tells the host once about a failed copy, keeps the local backup, and says when it is over", async () => {
    const store = folder(join(root, "store-2"));
    store.down = true;
    await tested(Date.now(), "the off-server copy");
    const now = Date.now();
    await expect(go(now, store)).rejects.toMatchObject(unhealthy(/copy off the server/));
    await expect(go(now + HOUR, store)).rejects.toMatchObject(unhealthy(/copy off the server/));
    expect(await backups(a)).toHaveLength(1);
    expect(mails.map((m) => m.subject)).toEqual(["school-os backups need attention"]);
    await expect(admin.backupStatus({ dir, now: () => now + HOUR })).rejects.toMatchObject({
      reason: "backups_unhealthy",
    });
    store.down = false;
    await go(now + 2 * HOUR, store);
    expect(mails.map((m) => m.subject)).toEqual([
      "school-os backups need attention",
      "school-os backups are working again",
    ]);
  });

  it("raises the alarm instead of starting over when the off-server storage was emptied", async () => {
    const store = folder(join(root, "store-3"));
    await tested(Date.now(), "the off-server copy");
    const now = Date.now();
    await go(now, store);
    store.snapshots.length = 0;
    await expect(go(now + DAY + HOUR, store)).rejects.toMatchObject(unhealthy(/storage is empty/));
    expect(store.snapshots).toEqual([]);
  });

  it("fails the restore test when the copy lost a file or a row, naming no person", async () => {
    const store = folder(join(root, "store-4"));
    const lossy: Offsite = {
      exists: () => store.exists(),
      save: (...args) => store.save(...args),
      async fetch(snapshot, to) {
        await store.fetch(snapshot, to);
        await rm(join(to, "files"), { recursive: true });
      },
    };
    const now = Date.now();
    await expect(go(now, lossy)).rejects.toMatchObject(
      unhealthy(/1 of 1 uploaded files are missing/),
    );
    const cut: Offsite = {
      ...lossy,
      async fetch(snapshot, to) {
        await store.fetch(snapshot, to);
        for (const name of await readdir(to)) {
          if (!name.endsWith(".json")) continue;
          const text = await readFile(join(to, name), "utf8");
          await writeFile(join(to, name), text.slice(0, -300));
        }
      },
    };
    await expect(go(now + DAY, cut)).rejects.toMatchObject(
      unhealthy(/not a usable school-os backup/),
    );
    const edited: Offsite = {
      ...lossy,
      async fetch(snapshot, to) {
        await store.fetch(snapshot, to);
        for (const name of await readdir(to)) {
          if (!name.endsWith(".json")) continue;
          const text = await readFile(join(to, name), "utf8");
          await writeFile(join(to, name), text.replace('"Amal"', '#Amal"'));
        }
      },
    };
    await expect(go(now + 2 * DAY, edited)).rejects.toMatchObject(unhealthy(/not valid JSON/));
    expect(mails.map((m) => m.text).join()).not.toContain("Amal");
  });

  it("deletes old backups only after every school has a new one", async () => {
    const now = Date.now();
    const old = `gone-${new Date(now - 20 * DAY).toISOString().replaceAll(":", "-")}.json`;
    await writeFile(join(dir, old), "{}");
    const live = config.FILE_STORAGE_DIR;
    await tested(now, "this server");
    // A backup that lists a file while the store shows none: school a can't be backed up.
    await go(now);
    await writeFile(join(dir, old), "{}");
    config.FILE_STORAGE_DIR = join(root, "not-mounted");
    try {
      await expect(go(now + DAY + HOUR)).rejects.toMatchObject(unhealthy(/Found no stored files/));
      expect(await readdir(dir)).toContain(old);
      // The other school still got its backup.
      expect(await backups(b)).toHaveLength(2);
    } finally {
      config.FILE_STORAGE_DIR = live;
    }
    // The host fixes it and backs up by hand: the next run is healthy.
    await admin.backup({ school: a, dir });
    await go(now + HOUR);
    await go(now + 2 * DAY + 2 * HOUR);
    expect(await readdir(dir)).not.toContain(old);
  });

  it("never takes a school's export for a backup", async () => {
    await tested(Date.now(), "the off-server copy");
    await admin.main(["export", "--school", a, "--dir", dir, "--json"], () => {});
    const store = folder(join(root, "store-6"));
    await go(Date.now(), store);
    const copied = (await readdir(store.snapshots[0]!)).filter((n) => n.startsWith(`${a}-`));
    expect(copied).toHaveLength(1);
    expect(copied[0]).not.toContain("export");
  });

  it("notices a restore test that was killed, and tries it again a day later", async () => {
    const now = Date.now();
    await go(now);
    const path = join(dir, "state", "backup-routine.json");
    const state = z.looseObject({}).parse(JSON.parse(await readFile(path, "utf8")));
    await writeFile(path, JSON.stringify({ ...state, testStartedAt: new Date(now).toISOString() }));
    await expect(go(now + HOUR)).rejects.toMatchObject(unhealthy(/cut off before it finished/));
    await go(now + DAY + HOUR);
  });

  it("brings a lost school back from the off-server copy, with its name and files", async () => {
    const store = folder(join(root, "store-5"));
    await tested(Date.now(), "the off-server copy");
    await go(Date.now(), store);
    // The server is lost: no school is registered, and a's database and files are gone.
    await index.controlDb.delete(index.controlSchema.school);
    await index.closeSchoolDb(url(a));
    await migrate.dropDatabase(url(a));
    await rm(join(root, "live"), { recursive: true });
    const from = { dir, offsite: store, databaseUrl: url };
    await expect(admin.restoreOffsite(from)).rejects.toMatchObject({
      reason: "confirmation_required",
    });
    const back = await admin.restoreOffsite({ ...from, school: a, yes: true });
    expect(back.schools).toEqual([{ id: a, missingFiles: [] }]);
    expect(back.message).toBe(`Brought back ${a}.`);
    const { db, control } = await admin.connect(a);
    expect(control.hostname).toBe(`${a}.test`);
    expect(await db.select().from(index.schoolSchema.school)).toMatchObject([
      { name: `${a} School` },
    ]);
    expect(await db.select().from(index.schoolSchema.person)).toHaveLength(1);
    const { createStorage } = await import("../storage.ts");
    expect(await createStorage().list(a)).toHaveLength(1);
    await expect(
      admin.restoreOffsite({ ...from, school: "nobody", yes: true }),
    ).rejects.toMatchObject({ reason: "unknown_school" });
  });
});
