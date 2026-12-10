// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does).
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe.skipIf(!process.env.CONTROL_DATABASE_URL)("admin command line on PostgreSQL", () => {
  let admin: typeof import("./admin.ts");
  let index: typeof import("./db/index.ts");
  let dir: string;
  const run = Date.now().toString(36);
  const a = `cli-a-${run}`;
  const b = `cli-b-${run}`;
  const url = (name: string) => {
    const u = new URL(index.CONTROL_DATABASE_URL);
    u.pathname = `/school_os_${name.replaceAll("-", "_")}`;
    return u.toString();
  };
  const person = (id: string, schoolId: string, givenName: string) => ({
    id,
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
    return rows.filter((r) => r.action === "host.accessed").map((r) => r.details.reason);
  };

  beforeAll(async () => {
    // Its own control database: `migrate` and `upgrade` touch every listed school, and other test
    // files register theirs in the shared one.
    const control = new URL(process.env.CONTROL_DATABASE_URL!);
    control.pathname = "/school_os_admin_test_control";
    process.env.CONTROL_DATABASE_URL = control.toString();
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
    for (const name of [url(a), url(b), index.CONTROL_DATABASE_URL]) {
      await pg.execute(`drop database if exists ${new URL(name).pathname.slice(1)}`);
    }
    await pg.$client.end();

    await rm(dir, { recursive: true, force: true });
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
    await admin.grantPrincipal({ school: a, person: `${a}-p1`, reason: "ticket 42" });
    const conn = await admin.connect(a);
    const people = await conn.db.select().from(index.schoolSchema.person);
    expect(people.find((p) => p.id === `${a}-p1`)!.permissions).toContain("principal");
    const rows = await conn.db.select().from(index.schoolSchema.auditEntry);
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(["permissions.changed", "host.accessed"]),
    );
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
