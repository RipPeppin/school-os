// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Seeds the fake school, then checks that the
// server answers each procedure it serves exactly as the fake client does, over HTTP.
import { createORPCClient, ORPCError } from "@orpc/client";
import { hasRole } from "@school-os/contract";
import { RPCLink } from "@orpc/client/fetch";
import type { ApiClient, Section } from "@school-os/contract";
import { createFakeClient, DEMO } from "@school-os/fake-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const enabled = Boolean(process.env.CONTROL_DATABASE_URL);

describe.skipIf(!enabled)("server on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let closeAll: () => Promise<void>;

  beforeAll(async () => {
    ({ app } = await import("./app.ts"));
    ({ closeAll } = await import("./db/index.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost" });
  }, 60_000);
  afterAll(() => closeAll());

  const server = (viewerId?: string, host = "localhost"): ApiClient =>
    createORPCClient(
      new RPCLink({
        url: `http://${host}/rpc`,
        headers: viewerId ? { "x-viewer-id": viewerId } : {},
        fetch: (request, init) => Promise.resolve(app.fetch(new Request(request, init))),
      }),
    );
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
  });

  it("serves only the school on the request's host", async () => {
    const res = await app.request("http://other-school.example/rpc/core/me", { method: "POST" });
    expect(res.status).toBe(404);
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
