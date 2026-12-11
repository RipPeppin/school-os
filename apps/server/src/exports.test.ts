// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). The full school data export (issue 132): every school record, so a
// school can leave at any time; Principal only, audited, and no sign-in secrets.
import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { type ApiClient } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";

describePostgres("full export on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let schoolDb: import("./db/index.ts").SchoolDb;
  const run = `${process.pid}_${Date.now().toString(36)}`;
  const dbUrl = (name: string) => {
    const u = new URL(process.env["CONTROL_DATABASE_URL"]!);
    u.pathname = `/school_os_export_${name}_${run}`;
    return u.toString();
  };

  beforeAll(async () => {
    const control = dbUrl("control");
    const { Client } = await import("pg");
    const pg = new Client({ connectionString: process.env["CONTROL_DATABASE_URL"] });
    await pg.connect();
    await pg.query(`CREATE DATABASE "${new URL(control).pathname.slice(1)}"`);
    await pg.end();
    process.env["CONTROL_DATABASE_URL"] = control;
    index = await import("./db/index.ts");
    ({ app } = await import("./app.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbUrl("a") });
    schoolDb = index.schoolDb(dbUrl("a"));
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    const { Client } = await import("pg");
    const server = new URL(dbUrl("control"));
    server.pathname = "/postgres";
    const client = new Client({ connectionString: server.toString() });
    await client.connect();
    for (const name of ["a", "control"])
      await client.query(`DROP DATABASE IF EXISTS "${new URL(dbUrl(name)).pathname.slice(1)}"`);
    await client.end();
  });

  const as = async (personId: string): Promise<ApiClient> => {
    const res = await app.fetch(
      new Request("http://localhost/auth/dev/sign-in", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ personId }),
      }),
    );
    const cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    return createORPCClient(
      new RPCLink({
        url: "http://localhost/rpc",
        fetch: (request, init) => {
          const req = new Request(request, init);
          req.headers.set("cookie", cookie);
          return Promise.resolve(app.fetch(req));
        },
      }),
    );
  };
  const code = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
    );

  it("lets only the principal export everything", async () => {
    expect(await code((await as(DEMO.office)).exports.full())).toBe("FORBIDDEN");
    expect(await code((await as(DEMO.teacher)).exports.full())).toBe("FORBIDDEN");
  });

  it("gives the school record tables, no sign-in secrets or private messages, and logs what it gave", async () => {
    const files = await (await as(DEMO.principal)).exports.full();
    for (const name of [
      "person",
      "family",
      "guardianship",
      "section",
      "attendance_mark",
      "line_item",
      "result",
      "audit_entry",
    ])
      expect(Object.keys(files)).toContain(`${name}.json`);
    for (const left of [
      "auth_session",
      "auth_account",
      "auth_verification",
      "push_subscription",
      "message",
      "message_thread",
      "thread_participant",
      "notice",
    ])
      expect(Object.keys(files)).not.toContain(`${left}.json`);
    const people: unknown = JSON.parse(files["person.json"]!);
    expect(Array.isArray(people) && people.length).toBeGreaterThan(0);

    const t = index.schoolSchema;
    const [entry] = await schoolDb
      .select()
      .from(t.auditEntry)
      .where(eq(t.auditEntry.action, "records.exported"))
      .orderBy(desc(t.auditEntry.at))
      .limit(1);
    expect(entry).toMatchObject({
      actorId: DEMO.principal,
      details: { format: "full", files: Object.keys(files).toSorted() },
    });
  });

  const t = () => index.schoolSchema;
  const openOneThread = async (reason: string) => {
    const [thread] = await schoolDb.select().from(t().messageThread).limit(1);
    await (await as(DEMO.principal)).messaging.oversee({ threadId: thread!.id, reason });
  };
  const lastExport = async () =>
    (
      await schoolDb
        .select()
        .from(t().auditEntry)
        .where(eq(t().auditEntry.action, "records.exported"))
        .orderBy(desc(t().auditEntry.at))
        .limit(1)
    )[0];

  it("leaves out the reasons for opening threads unless messages are included", async () => {
    await openOneThread("Quoting the message: secret words");
    const files = await (await as(DEMO.principal)).exports.full();
    expect(files["audit_entry.json"]).not.toContain("thread.opened");
    expect(files["audit_entry.json"]).not.toContain("secret words");
  });

  it("leaves out an earlier export's reason unless messages are included", async () => {
    const principal = await as(DEMO.principal);
    await principal.exports.full({ messagesReason: "Inquiry about a named pupil" });
    const files = await principal.exports.full();
    expect(files["audit_entry.json"]).toContain("records.exported");
    expect(files["audit_entry.json"]).not.toContain("Inquiry about a named pupil");
  });

  it("includes private messages only with a written reason, and logs the reason", async () => {
    const principal = await as(DEMO.principal);
    expect(await code(principal.exports.full({ messagesReason: "  " }))).toBe("BAD_REQUEST");
    await openOneThread("A safeguarding check");
    const files = await principal.exports.full({ messagesReason: "Court order 42" });
    for (const name of ["message", "message_thread", "thread_participant"])
      expect(Object.keys(files)).toContain(`${name}.json`);
    expect(Object.keys(files)).not.toContain("notice.json");
    expect(files["audit_entry.json"]).toContain("A safeguarding check");
    expect(await lastExport()).toMatchObject({
      actorId: DEMO.principal,
      details: {
        format: "full",
        includes: ["email", "parents", "messages"],
        reason: "Court order 42",
        files: Object.keys(files).toSorted(),
      },
    });
  });
});
