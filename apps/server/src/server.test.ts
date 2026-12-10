// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Seeds the fake school, then checks that the
// server answers each procedure it serves exactly as the fake client does, over HTTP.
import { createORPCClient, ORPCError } from "@orpc/client";
import { hasRole } from "@school-os/contract";
import { RPCLink } from "@orpc/client/fetch";
import type { ApiClient, Section } from "@school-os/contract";
import { createFakeClient, DEMO } from "@school-os/fake-data";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const enabled = Boolean(process.env.CONTROL_DATABASE_URL);

describe.skipIf(!enabled)("server on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let closeAll: () => Promise<void>;
  // A unique school database per run, so parallel runs can't collide.
  const seedUrl =
    process.env.SEED_DATABASE_URL ??
    Object.assign(new URL(process.env.CONTROL_DATABASE_URL ?? "postgres://x/x"), {
      pathname: `/school_os_test_${process.pid}_${Date.now()}`,
    }).toString();

  beforeAll(async () => {
    ({ app } = await import("./app.ts"));
    ({ closeAll } = await import("./db/index.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: seedUrl });
  }, 60_000);
  afterAll(async () => {
    await closeAll();
    // Drop the per-run database this test created, unless the caller chose one.
    if (process.env.SEED_DATABASE_URL) return;
    const client = new Client(process.env.CONTROL_DATABASE_URL);
    await client.connect();
    await client.query(
      `drop database if exists "${new URL(seedUrl).pathname.slice(1)}" with (force)`,
    );
    await client.end();
  });

  const post = (path: string, body: unknown, cookie?: string) =>
    app.fetch(
      new Request(`http://localhost${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(cookie && { cookie }) },
        body: JSON.stringify(body),
      }),
    );
  const cookieOf = (res: Response) =>
    res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
  /** Signs in with the development picker, as View as does against a local server. */
  const signIn = async (personId: string) => {
    const res = await post("/auth/dev/sign-in", { personId });
    return { status: res.status, cookie: cookieOf(res) };
  };
  const cookies = new Map<string, string>();
  const clientWith = (headers: Record<string, string>): ApiClient =>
    createORPCClient(
      new RPCLink({
        url: "http://localhost/rpc",
        headers,
        fetch: (request, init) => Promise.resolve(app.fetch(new Request(request, init))),
      }),
    );
  const server = (viewerId?: string): ApiClient => {
    if (!viewerId) return clientWith({});
    // Signs in lazily, once per person, on the first call.
    return createORPCClient(
      new RPCLink({
        url: "http://localhost/rpc",
        fetch: async (request, init) => {
          let cookie = cookies.get(viewerId);
          if (cookie === undefined) {
            cookie = (await signIn(viewerId)).cookie;
            cookies.set(viewerId, cookie);
          }
          const req = new Request(request, init);
          req.headers.set("cookie", cookie);
          return app.fetch(req);
        },
      }),
    );
  };
  const fake = (viewerId: string) => createFakeClient({ getViewerId: () => viewerId });
  // Order of classes and of IDs inside a class isn't part of the contract.
  const byId = (sections: Section[]) =>
    sections
      .map((s) => ({
        ...s,
        teacherIds: s.teacherIds.toSorted(),
        studentIds: s.studentIds.toSorted(),
      }))
      .toSorted((a, b) => a.id.localeCompare(b.id));

  it.each(Object.entries(DEMO))(
    "me, sections and a roster match the fake school as %s",
    async (_, id) => {
      const [got, want] = [server(id), fake(id)];
      const { today: _today, ...me } = await got.core.me();
      const { today: _fakeToday, ...fakeMe } = await want.core.me();
      expect(me).toEqual(fakeMe);
      const sections = await got.core.sections({});
      expect(byId(sections)).toEqual(byId(await want.core.sections({})));
      for (const studentId of fakeMe.students.map((s) => s.id))
        expect(byId(await got.core.sections({ studentId }))).toEqual(
          byId(await want.core.sections({ studentId })),
        );
      // Students may not read rosters; everyone else here reads their first class's.
      const first = hasRole(fakeMe.person, "student") ? undefined : sections[0];
      const rosterOf = (client: ApiClient) => first && client.core.roster({ sectionId: first.id });
      expect(await rosterOf(got)).toEqual(await rosterOf(want));
    },
  );

  it("offers the same View as people", async () => {
    expect(await server(DEMO.teacher).core.viewers()).toEqual(
      await fake(DEMO.teacher).core.viewers(),
    );
  });

  it("refuses what the fake school refuses", async () => {
    const code = (p: Promise<unknown>) =>
      p.then(
        () => "ok",
        (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
      );
    const sections = await server(DEMO.principal).core.sections({});
    const notTaught = sections.find((s) => !s.teacherIds.includes(DEMO.teacher))!;
    expect(await code(server(DEMO.teacher).core.roster({ sectionId: notTaught.id }))).toBe(
      "FORBIDDEN",
    );
    expect(await code(server(DEMO.billing).core.roster({ sectionId: notTaught.id }))).toBe(
      "FORBIDDEN",
    );
    expect(await code(server(DEMO.teacher).core.roster({ sectionId: "no-such-class" }))).toBe(
      "NOT_FOUND",
    );
    const children = (await server(DEMO.parent).core.me()).students.map((s) => s.id);
    const stranger = notTaught.studentIds.find((id) => !children.includes(id))!;
    expect(await code(server(DEMO.parent).core.sections({ studentId: stranger }))).toBe(
      "FORBIDDEN",
    );
    expect(await code(server().core.me())).toBe("UNAUTHORIZED");
    expect(await code(server("someone-else").core.me())).toBe("UNAUTHORIZED");
    // The old development header is no longer trusted.
    expect(await code(clientWith({ "x-viewer-id": DEMO.principal }).core.me())).toBe(
      "UNAUTHORIZED",
    );
    // Students and parents read no rosters.
    for (const who of [DEMO.student612, DEMO.parent])
      expect(await code(server(who).core.roster({ sectionId: notTaught.id }))).toBe("FORBIDDEN");
  });

  it("the development picker signs in only people of this school", async () => {
    expect((await signIn("someone-else")).status).toBe(404);
    const { status, cookie } = await signIn(DEMO.teacher);
    expect(status).toBe(200);
    const res = await app.fetch(
      new Request("http://localhost/auth/get-session", { headers: { cookie } }),
    );
    expect(await res.json()).toMatchObject({ user: { personId: DEMO.teacher } });
  });

  it("serves only the school on the request's host", async () => {
    const res = await app.request("http://other-school.example/rpc/core/me", { method: "POST" });
    expect(res.status).toBe(404);
  });

  it("signs in a parent by email link, and only people of this school", async () => {
    const { devOutbox } = await import("./auth.ts");
    const { person } = await server(DEMO.parent).core.me();
    const linkFor = async (email: string) => {
      const res = await post("/auth/sign-in/magic-link", { email });
      expect(res.status).toBe(200);
      return devOutbox.findLast((m) => m.email === email)!.url;
    };
    const follow = async (url: string) => {
      const res = await app.fetch(
        new Request(url.replace(/^https?:\/\/[^/]+/, "http://localhost")),
      );
      return cookieOf(res);
    };
    const cookie = await follow(await linkFor(person.email!.toUpperCase()));
    expect((await clientWith({ cookie }).core.me()).person.id).toBe(DEMO.parent);
    const strangerCookie = await follow(await linkFor("stranger@example.com"));
    const code = await clientWith({ cookie: strangerCookie })
      .core.me()
      .then(
        () => "ok",
        (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
      );
    expect(code).toBe("UNAUTHORIZED");
  });

  it("saves the viewer's language", async () => {
    const client = server(DEMO.office);
    await client.core.setLanguage({ language: "ar" });
    expect((await client.core.me()).person.language).toBe("ar");
  });

  it("grants cover: office only, and the substitute then sees the roster", async () => {
    const office = server(DEMO.office);
    const { today } = await office.core.me();
    const sections = await office.core.sections({});
    const other = sections.find((s) => !s.teacherIds.includes(DEMO.homeroomTeacher))!;
    const grant = {
      sectionId: other.id,
      teacherId: DEMO.homeroomTeacher,
      startsOn: today,
      endsOn: today,
    };
    await expect(server(DEMO.teacher).core.grantCover(grant)).rejects.toThrow("Forbidden");
    await expect(server(DEMO.homeroomTeacher).core.roster(grant)).rejects.toThrow("Forbidden");
    await office.core.grantCover(grant);
    expect(await server(DEMO.homeroomTeacher).core.roster(grant)).not.toHaveLength(0);
  });
});
