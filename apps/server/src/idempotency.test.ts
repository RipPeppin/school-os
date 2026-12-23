// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Issue 127 (ADR 0003): a change resent from the
// offline queue with the same Idempotency-Key is saved once.
import { contract } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres, wrapQueries } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import * as z from "zod";

const Body = z.object({ json: z.unknown() });
const Procedure = z.object({
  "~orpc": z.object({
    route: z.object({ method: z.string().default("POST"), path: z.string() }),
    meta: z.object({ reads: z.boolean().default(false) }),
  }),
});
const obj = (v: unknown) => z.record(z.string(), z.unknown()).parse(v);

describePostgres("idempotency keys on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  const dbs = suiteDatabases("idem");
  const dbUrl = dbs.url;

  beforeAll(async () => {
    // Its own control database, which seed creates through the maintenance database.
    process.env["CONTROL_DATABASE_URL"] = dbUrl("control");
    // The fake school's fixed day, so "today" and "late" don't depend on when this runs.
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    ({ app } = await import("./app.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbUrl("a") });
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.fetch(
      new Request(`http://localhost${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      }),
    );
  const cookieFor = serverAs(() => app).cookie;
  const rpc = async (path: string, input: unknown, cookie: string, key?: string) => {
    const res = await post(
      `/rpc/${path}`,
      { json: input },
      {
        cookie,
        ...(key && { "idempotency-key": key }),
      },
    );
    return { status: res.status, body: Body.parse(await res.json()) };
  };

  it("saves a resent change once and answers the resend with the first result", async () => {
    const office = await cookieFor(DEMO.office);
    const principal = await cookieFor(DEMO.principal);
    const { body: sections } = await rpc("core/sections", {}, principal);
    const sectionId = z.array(z.object({ id: z.string() })).parse(sections.json)[0]!.id;
    const grant = {
      sectionId,
      teacherId: DEMO.teacher,
      startsOn: "2026-12-01",
      endsOn: "2026-12-02",
    };
    const coverCount = async () => {
      const { body } = await rpc("core/permissions", undefined, principal);
      return z
        .array(z.object({ action: z.string() }))
        .parse(obj(body.json)["log"])
        .filter((e) => e.action === "cover.granted").length;
    };
    const before = await coverCount();
    const first = await rpc("core/grantCover", grant, office, "key-1");
    const again = await rpc("core/grantCover", grant, office, "key-1");
    expect(first.status).toBe(200);
    expect(again).toEqual(first);
    expect(await coverCount()).toBe(before + 1);
    // A new key is a new change.
    const other = await rpc("core/grantCover", grant, office, "key-2");
    expect(obj(other.body.json)["id"]).not.toBe(obj(first.body.json)["id"]);
    expect(await coverCount()).toBe(before + 2);
  });

  it("answers two resends sent at once with one saved change", async () => {
    const office = await cookieFor(DEMO.office);
    const principal = await cookieFor(DEMO.principal);
    const { body: sections } = await rpc("core/sections", {}, principal);
    const sectionId = z.array(z.object({ id: z.string() })).parse(sections.json)[0]!.id;
    const grant = {
      sectionId,
      teacherId: DEMO.teacher,
      startsOn: "2026-12-03",
      endsOn: "2026-12-03",
    };
    // The change and its saved answer commit together, so the second waits for the first's answer.
    const [a, b] = await Promise.all([
      rpc("core/grantCover", grant, office, "race-key"),
      rpc("core/grantCover", grant, office, "race-key"),
    ]);
    expect(a.status).toBe(200);
    expect(b).toEqual(a);
  });

  it("refuses a key reused for a different request instead of replaying the first answer", async () => {
    const office = await cookieFor(DEMO.office);
    const { body: sections } = await rpc("core/sections", {}, office);
    const sectionId = z.array(z.object({ id: z.string() })).parse(sections.json)[0]!.id;
    const grant = {
      sectionId,
      teacherId: DEMO.teacher,
      startsOn: "2026-12-04",
      endsOn: "2026-12-04",
    };
    expect((await rpc("core/grantCover", grant, office, "reused-key")).status).toBe(200);
    const changed = await post(
      "/rpc/core/grantCover",
      { json: { ...grant, endsOn: "2026-12-05" } },
      { cookie: office, "idempotency-key": "reused-key" },
    );
    expect(changed.status).toBe(422);
    const answer = obj(await changed.json());
    expect(answer["message"]).toBe("This Idempotency-Key was used for a different request.");
    // The offline queue knows this 422 by its code.
    expect(obj(answer["json"])["code"]).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  it("keeps one person's key away from another person", async () => {
    const office = await cookieFor(DEMO.office);
    const teacher = await cookieFor(DEMO.teacher);
    const note = { page: "/inbox", note: "Same words", category: "idea" };
    const { body } = await rpc("feedback/send", note, office, "shared-key");
    const mine = await rpc("feedback/send", note, teacher, "shared-key");
    expect(mine.status).toBe(200);
    expect(obj(mine.body.json)["id"]).not.toBe(obj(body.json)["id"]);
  });

  it("forgets a failed change, so a retry runs it again", async () => {
    const teacher = await cookieFor(DEMO.teacher);
    const grant = {
      sectionId: "x",
      teacherId: DEMO.teacher,
      startsOn: "2026-12-01",
      endsOn: "2026-12-01",
    };
    expect((await rpc("core/grantCover", grant, "", "retry-key")).status).toBe(401);
    expect((await rpc("core/grantCover", grant, teacher, "retry-key")).status).toBe(403);
  });

  it("counts a key once per procedure, so reusing it elsewhere never replays another answer", async () => {
    const office = await cookieFor(DEMO.office);
    const note = { page: "/inbox", note: "Same key", category: "idea" };
    const sent = await rpc("feedback/send", note, office, "same-key");
    const language = await rpc("core/setLanguage", { language: "en" }, office, "same-key");
    expect([sent.status, language.status]).toEqual([200, 200]);
    expect(language.body.json).not.toEqual(sent.body.json);
  });

  it("forgets saved answers past their retention", async () => {
    const { eq, sql } = await import("drizzle-orm");
    const r = index.schoolSchema.idempotentRequest;
    const db = index.schoolDb(dbUrl("a"));
    const office = await cookieFor(DEMO.office);
    const key = "/rpc/core/setLanguage old";
    const change = (k: string) => rpc("core/setLanguage", { language: "en" }, office, k);
    expect((await change("old")).status).toBe(200);
    expect(await db.select().from(r).where(eq(r.key, key))).toHaveLength(1);
    // A saved answer older than 30 days is deleted (docs/privacy.md, Retention).
    await db
      .update(r)
      .set({ at: sql`now() - interval '31 days'` })
      .where(eq(r.key, key));
    await change("another");
    expect(await db.select().from(r).where(eq(r.key, key))).toEqual([]);
  });

  // Issue 720. Every procedure in the contract, so a new one is covered without a list here. A claim
  // comes before the input is checked, so an empty input shows whether the key would be saved.
  it("claims a key for changes only, never for a read, on /rpc and /api", async () => {
    // Three calls to every procedure is more than one person may make in a minute, so each form has its own.
    const cookies = {
      rpc: await cookieFor(DEMO.principal),
      "rpc/": await cookieFor(DEMO.office),
      api: await cookieFor(DEMO.teacher),
    };
    const procedures: { path: string[]; method: string; url: string; reads: boolean }[] = [];
    const walk = (node: object, path: string[]) => {
      for (const [name, value] of Object.entries(node)) {
        const found = Procedure.safeParse(value);
        if (!found.success) {
          walk(value, [...path, name]);
          continue;
        }
        const { route, meta } = found.data["~orpc"];
        procedures.push({
          path: [...path, name],
          method: route.method,
          url: route.path.replace(/\{[^}]+\}/g, "x"),
          reads: route.method === "GET" || meta.reads,
        });
      }
    };
    walk(contract, []);
    expect(procedures.length).toBeGreaterThan(190);

    let claims = 0;
    const restore = wrapQueries(Client.prototype, ({ sql }, send) => {
      if (sql.startsWith('insert into "idempotent_request"')) claims++;
      return send();
    });
    const claimed: string[] = [];
    const missing: string[] = [];
    try {
      for (const { path, method, url } of procedures)
        for (const [name, verb, to] of [
          ["rpc", "POST", `/rpc/${path.join("/")}`],
          // A trailing slash reaches the same procedure.
          ["rpc/", "POST", `/rpc/${path.join("/")}/`],
          ["api", method, `/api${url}`],
        ] as const) {
          const before = claims;
          const res = await app.fetch(
            new Request(`http://localhost${to}`, {
              method: verb,
              headers: {
                cookie: cookies[name],
                "content-type": "application/json",
                "idempotency-key": "walk",
              },
              ...(verb !== "GET" && { body: name === "api" ? "{}" : '{"json":{}}' }),
            }),
          );
          // Not a procedure's own NOT_FOUND: the request must reach the procedure.
          if (res.status === 404 && !(await res.text()).includes("NOT_FOUND"))
            missing.push(`${name} ${path.join(".")}`);
          if (claims > before) claimed.push(`${name} ${path.join(".")}`);
        }
    } finally {
      restore();
    }
    expect(missing).toEqual([]);
    // Survey answers, Staff Hub changes and replies that hold a secret are never saved (app.ts: savesReply).
    const saved = procedures.filter(
      (p) =>
        !p.reads &&
        p.path[0] !== "staffHub" &&
        !["surveys.answer", "webhooks.create", "calendar.resetFeed"].includes(p.path.join(".")),
    );
    expect(claimed).toEqual(
      saved.flatMap(({ path, method }) => [
        `rpc ${path.join(".")}`,
        `rpc/ ${path.join(".")}`,
        ...(method === "POST" ? [`api ${path.join(".")}`] : []),
      ]),
    );
    // Three calls to every procedure, one after another: about 4 s in CI, and more with each new one.
  }, 30_000);

  it("never saves a reply that holds a secret, and a resend runs again", async () => {
    const principal = await cookieFor(DEMO.principal);
    const hook = { url: "https://example.com/hook", events: ["student.enrolled"] };
    const calls = [
      ["webhooks/create", hook, "secret"],
      ["calendar/resetFeed", {}, "url"],
    ] as const;
    const client = new Client({ connectionString: dbUrl("a") });
    await client.connect();
    try {
      for (const [path, input, field] of calls) {
        const first = await rpc(path, input, principal, `secret-${path}`);
        const again = await rpc(path, input, principal, `secret-${path}`);
        expect(first.status).toBe(200);
        expect(again.status).toBe(200);
        const [a, b] = [first, again].map((r) => String(obj(r.body.json)[field]));
        expect(a).not.toBe(b);
        const { rows } = await client.query("select body from idempotent_request");
        for (const secret of [a, b]) expect(JSON.stringify(rows)).not.toContain(secret);
      }
    } finally {
      await client.end();
    }
  });
});
