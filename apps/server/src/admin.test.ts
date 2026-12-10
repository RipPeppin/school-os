// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does).
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PersonId } from "@school-os/contract";
import { sql } from "drizzle-orm";
import * as z from "zod";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";

describePostgres("admin command line on PostgreSQL", () => {
  let admin: typeof import("./admin.ts");
  let index: typeof import("./db/index.ts");
  let dir: string;
  const run = Date.now().toString(36);
  const a = `cli-a-${run}`;
  const b = `cli-b-${run}`;
  const extraDbs: string[] = [];
  const url = (name: string) => {
    const u = new URL(index.CONTROL_DATABASE_URL);
    u.pathname = `/school_os_${name.replaceAll("-", "_")}`;
    return u.toString();
  };
  const person = (id: string, schoolId: string, givenName: string) => ({
    id: PersonId.parse(id),
    schoolId,
    givenName,
    familyName: "Test",
    roles: ["admin" as const],
  });
  const names = async (schoolId: string) => {
    const conn = await admin.connect(schoolId);
    const rows = await conn.db.select().from(index.schoolSchema.person);
    return rows.map((r) => r.givenName).toSorted();
  };
  const hostEntries = async (schoolId: string) => {
    const conn = await admin.connect(schoolId);
    const rows = await conn.db.select().from(index.schoolSchema.auditEntry);
    return rows.filter((r) => r.action === "host.accessed").map((r) => r.details["reason"]);
  };

  beforeAll(async () => {
    // Its own control database: `migrate` and `upgrade` touch every listed school, and other test
    // files register theirs in the shared one.
    const control = new URL(process.env["CONTROL_DATABASE_URL"]!);
    control.pathname = "/school_os_admin_test_control";
    process.env["CONTROL_DATABASE_URL"] = control.toString();
    index = await import("./db/index.ts");
    admin = await import("./admin.ts");
    dir = await mkdtemp(join(tmpdir(), "school-os-backup-"));
    await admin.install();
    for (const id of [a, b]) {
      await admin.addSchool({ id, hostname: `${id}.test`, name: id, databaseUrl: url(id) });
      const conn = await admin.connect(id);
      await conn.db.insert(index.schoolSchema.person).values(person(`${id}-p1`, id, "Amal"));
    }
  }, 60_000);

  afterAll(async () => {
    const { inArray } = await import("drizzle-orm");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    await index.controlDb
      .delete(index.controlSchema.school)
      .where(inArray(index.controlSchema.school.id, [a, b]));
    await index.closeAll();
    const server = new URL(index.CONTROL_DATABASE_URL);
    server.pathname = "/postgres";
    const pg = drizzle(server.toString());
    for (const name of [url(a), url(b), ...extraDbs, index.CONTROL_DATABASE_URL]) {
      await pg.execute(`drop database if exists ${new URL(name).pathname.slice(1)}`);
    }
    await pg.$client.end();

    await rm(dir, { recursive: true, force: true });
  });

  it("keeps one person per email address, whatever its case", async () => {
    const { db } = await admin.connect(b);
    const t = index.schoolSchema.person;
    const one = { ...person(`${b}-e1`, b, "Dana"), email: "dana@example.org" };
    await db.insert(t).values(one);
    await expect(
      db.insert(t).values({ ...person(`${b}-e2`, b, "Dana"), email: "Dana@Example.org" }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
    await db.delete(t).where(sql`${t.id} = ${one.id}`);
  });

  it("keeps serving when Postgres drops an idle connection", async () => {
    const db = index.controlDb;
    const [row] = (await db.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`)).rows;
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const other = drizzle(index.CONTROL_DATABASE_URL);
    // Wait for the pool to drop the dead client (not on "error", which would itself be a listener).
    const removed = new Promise((resolve) => db.$client.once("remove", resolve));
    await other.execute(sql`select pg_terminate_backend(${row?.pid})`);
    await other.$client.end();
    await removed;
    // Without a pool error listener the drop above is an uncaught error that fails the run.
    expect((await db.execute(sql`select 1 as ok`)).rows).toEqual([{ ok: 1 }]);
  });

  it("migrates every school and reports each one", async () => {
    const out = await admin.migrate();
    expect(out.schools.map((s) => s.id)).toEqual(expect.arrayContaining([a, b]));
    expect(await hostEntries(a)).toContain("migrate");
  });

  it("backs up, survives a change, and restores without touching another school", async () => {
    const backup = await admin.backup({ school: a, dir });
    expect(backup.schools[0]!.files).toEqual([]);

    const conn = await admin.connect(a);
    await conn.db.insert(index.schoolSchema.person).values(person(`${a}-p2`, a, "Bilal"));
    await conn.db.delete(index.schoolSchema.person);
    expect(await names(a)).toEqual([]);

    await admin.restore({ file: backup.schools[0]!.file, yes: true });
    expect(await names(a)).toEqual(["Amal"]);
    expect(await names(b)).toEqual(["Amal"]);
    expect(await hostEntries(a)).toEqual(expect.arrayContaining(["backup", "restore"]));
    expect(await hostEntries(b)).not.toContain("backup");
  });

  it("keeps the school's data when a restore fails partway", async () => {
    const backup = await admin.backup({ school: b, dir });
    const file = backup.schools[0]!.file;
    const content = JSON.parse(await readFile(file, "utf8"));
    content.tables.person[0].grade_level = "not a number";
    const broken = join(dir, "broken-backup.json");
    await writeFile(broken, JSON.stringify(content));
    await expect(admin.restore({ file: broken, yes: true })).rejects.toMatchObject({
      reason: "restore_failed",
    });
    expect(await names(b)).toEqual(["Amal"]);
    // A good restore still works afterwards: nothing was left half set aside.
    await admin.restore({ file, yes: true });
    expect(await names(b)).toEqual(["Amal"]);
  });

  it("refuses to restore over data an interrupted restore set aside", async () => {
    const file = (await admin.backup({ school: b, dir })).schools[0]!.file;
    const conn = await admin.connect(b);
    await conn.db.execute("create schema public_before_restore");
    try {
      await expect(admin.restore({ file, yes: true })).rejects.toMatchObject({
        reason: "interrupted_restore",
      });
      const left = await conn.db.execute(
        "select 1 from information_schema.schemata where schema_name = 'public_before_restore'",
      );
      expect(left.rows).toHaveLength(1);
      expect(await names(b)).toEqual(["Amal"]);
    } finally {
      await conn.db.execute("drop schema public_before_restore");
    }
  });

  it("leaves schools an upgrade never reached alone", async () => {
    let failed: string | undefined;
    const upgrading = admin.upgrade({
      dir,
      migrateSchool: async (id) => {
        // Writes that land after the backup, while the upgrade runs.
        for (const school of [a, b]) {
          const conn = await admin.connect(school);
          await conn.db
            .insert(index.schoolSchema.person)
            .values(person(`${school}-p9`, school, "Dina"));
        }
        failed = id;
        throw new Error("boom");
      },
    });
    await expect(upgrading).rejects.toMatchObject({ reason: "upgrade_failed" });
    // The failing school was restored; the upgrade stopped there, so the others kept their writes.
    const kept = [];
    for (const id of [a, b]) {
      kept.push([id, (await names(id)).includes("Dina")]);
      const conn = await admin.connect(id);
      await conn.db.delete(index.schoolSchema.person).where(sql`id = ${`${id}-p9`}`);
    }
    expect(kept).toEqual([a, b].map((id) => [id, id !== failed]));
  });

  it("refuses to restore without --yes", async () => {
    const backup = await admin.backup({ school: b, dir });
    await expect(admin.restore({ file: backup.schools[0]!.file })).rejects.toMatchObject({
      reason: "confirmation_required",
    });
  });

  it("rolls an upgrade back when a migration fails", async () => {
    const conn = await admin.connect(a);
    await conn.db.insert(index.schoolSchema.person).values(person(`${a}-p3`, a, "Carim"));
    await expect(
      admin.upgrade({
        dir,
        migrateSchool: async (id) => {
          if (id === a) {
            await conn.db.delete(index.schoolSchema.person);
            throw new Error("boom");
          }
        },
      }),
    ).rejects.toMatchObject({ reason: "upgrade_failed" });
    expect(await names(a)).toEqual(["Amal", "Carim"]);
  });

  it("grants principal access to a locked-out person and logs it", async () => {
    const conn = await admin.connect(a);
    // A teacher with no admin role: the grant must give the role too, or access.ts ignores it.
    await conn.db
      .insert(index.schoolSchema.person)
      .values({ ...person(`${a}-p4`, a, "Dawud"), roles: ["teacher"] });
    await admin.grantPrincipal({ school: a, person: `${a}-p4`, reason: "ticket 42" });
    const people = await conn.db.select().from(index.schoolSchema.person);
    const granted = people.find((p) => p.id === `${a}-p4`)!;
    const { isAdmin } = await import("./access.ts");
    expect(isAdmin(granted)).toBe(true);
    expect(granted.roles).toEqual(["teacher", "admin"]);
    await conn.db.delete(index.schoolSchema.person).where(sql`id = ${`${a}-p4`}`);
    const rows = await conn.db.select().from(index.schoolSchema.auditEntry);
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(["permissions.changed", "host.accessed"]),
    );
    const change = rows.find(
      (r) => r.action === "permissions.changed" && r.subjectId === `${a}-p4`,
    );
    expect(change?.details).toMatchObject({
      before: [],
      after: ["principal"],
      rolesBefore: ["teacher"],
      rolesAfter: ["teacher", "admin"],
    });
  });

  it("revokes sessions and prints JSON through the command line", async () => {
    const lines: string[] = [];
    const code = await admin.main(["revoke-sessions", "--school", b, "--json"], (l) =>
      lines.push(l),
    );
    expect(code).toBe(0);
    const out = JSON.parse(lines.join("\n"));
    expect(out.schools).toEqual([{ id: b, sessionsRevokedAt: expect.any(String) }]);
  });

  const cli = async (...argv: string[]) => {
    const lines: string[] = [];
    const code = await admin.main(argv, (l) => lines.push(l));
    return { code, out: lines.join("\n") };
  };

  it("prints --help for each command with a runnable example", async () => {
    for (const command of ["backup", "doctor", "export", "admin grant-principal"]) {
      const { code, out } = await cli(...command.split(" "), "--help");
      expect([command, code]).toEqual([command, 0]);
      expect(out).toContain(`school-os ${command} `);
    }
  });

  it("doctor reports every database healthy and up to date", async () => {
    const { code, out } = await cli("doctor", "--json");
    expect(code).toBe(0);
    const { checks } = z
      .object({ checks: z.array(z.object({ name: z.string(), ok: z.boolean() })) })
      .parse(JSON.parse(out));
    expect(checks.map((c) => c.name)).toEqual(
      expect.arrayContaining(["control database", `school ${a}`, `school ${b}`]),
    );
    expect(checks.every((c) => c.ok)).toBe(true);
  });

  it("exports one school's data to a file and logs it", async () => {
    const { code, out } = await cli("export", "--school", a, "--dir", dir, "--json");
    expect(code).toBe(0);
    const [school] = JSON.parse(out).schools;
    expect(school).toEqual(expect.objectContaining({ id: a }));
    expect(await hostEntries(a)).toContain("export");
    // Sessions, OAuth tokens and push keys aren't the school's data and never leave in an export.
    const tables = Object.keys(JSON.parse(await readFile(school.file, "utf8")).tables);
    expect(tables).toContain("person");
    expect(
      tables.filter((name) => name.startsWith("auth_") || name === "push_subscription"),
    ).toEqual([]);
  });

  it("runs a command once per idempotency key", async () => {
    const id = `cli-c-${run}`;
    const args = ["add-school", "--id", id, "--hostname", `${id}.test`, "--name", id];
    const first = await cli(
      ...args,
      "--database-url",
      url(id),
      "--idempotency-key",
      `k-${run}`,
      "--json",
    );
    // A retry may drop --json; it is still the same command, so it replays instead of adding again.
    const again = await cli(...args, "--database-url", url(id), "--idempotency-key", `k-${run}`);
    expect([first.code, again.code]).toEqual([0, 0]);
    // The log keeps a hash of the database URL, never its password.
    const [stored] = await index.controlDb
      .select()
      .from(index.controlSchema.adminRun)
      .where(sql`${index.controlSchema.adminRun.key} = ${`k-${run}`}`);
    expect(stored?.command).not.toContain(url(id));
    expect(stored?.command).toMatch(/--database-url=sha256:/);
    const { inArray } = await import("drizzle-orm");
    await index.controlDb
      .delete(index.controlSchema.school)
      .where(inArray(index.controlSchema.school.id, [id]));
    extraDbs.push(url(id));
  });

  it("an upgrade rollback also rolls back the migration journal", async () => {
    // A release whose new migration fails: rollback must not re-run it while restoring.
    const broken = join(dir, "broken-migrations");
    await cp((await import("./db/migrate.ts")).SCHOOL_MIGRATIONS, broken, { recursive: true });
    const journalFile = join(broken, "meta", "_journal.json");
    const journal = await (await import("./db/migrate.ts")).readJournal(broken);
    const last = journal.entries.at(-1)!;
    journal.entries.push({
      ...last,
      idx: Number(last["idx"]) + 1,
      when: Number(last["when"]) + 1,
      tag: "9999_broken",
    });
    await writeFile(journalFile, JSON.stringify(journal));
    await writeFile(join(broken, "9999_broken.sql"), "select 1/0;");
    const journalRows = async () =>
      (
        await (
          await admin.connect(a)
        ).db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`)
      ).rows[0]!["n"];
    const before = await journalRows();
    await expect(admin.upgrade({ dir, migrationsFolder: broken })).rejects.toMatchObject({
      reason: "upgrade_failed",
    });
    expect(await journalRows()).toBe(before);
    expect(await names(a)).toContain("Amal");
  });

  it("prints a reason, message and next step on failure", async () => {
    const lines: string[] = [];
    const code = await admin.main(["restore", "--file", "nope.json", "--json"], (l) =>
      lines.push(l),
    );
    expect(code).toBe(1);
    expect(JSON.parse(lines.join("\n"))).toMatchObject({
      reason: "confirmation_required",
      next: expect.any(String),
    });
  });
});
