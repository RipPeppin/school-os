// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). The gradebook (issue 129): weighted grades,
// held vs posted scores, audit-logged grade edits and family grade views, the same as the fake school.
import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ApiClient } from "@school-os/contract";
import { createFakeClient, DEMO } from "@school-os/fake-data";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe.skipIf(!process.env.CONTROL_DATABASE_URL)("gradebook on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let audit: typeof import("./audit.ts");
  let schoolDb: import("./db/index.ts").SchoolDb;
  const queued: unknown[] = [];
  const run = `${process.pid}_${Date.now().toString(36)}`;
  const dbUrl = (name: string) => {
    const u = new URL(process.env.CONTROL_DATABASE_URL!);
    u.pathname = `/school_os_gradebook_${name}_${run}`;
    return u.toString();
  };

  beforeAll(async () => {
    const control = dbUrl("control");
    const { Client } = await import("pg");
    const pg = new Client({ connectionString: process.env.CONTROL_DATABASE_URL });
    await pg.connect();
    await pg.query(`CREATE DATABASE "${new URL(control).pathname.slice(1)}"`);
    await pg.end();
    process.env.CONTROL_DATABASE_URL = control;
    index = await import("./db/index.ts");
    audit = await import("./audit.ts");
    const { createNotifications } = await import("./notifications.ts");
    let setNotifications: typeof import("./app.ts").setNotifications;
    ({ app, setNotifications } = await import("./app.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbUrl("a") });
    schoolDb = index.schoolDb(dbUrl("a"));
    setNotifications(
      createNotifications({
        schoolFor: async () => {
          throw new Error("not delivering in this test");
        },
        enqueue: async (job) => void queued.push(job),
        email: async () => {},
        signInLink: async () => "",
      }),
    );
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
  const fake = (viewerId: string) => createFakeClient({ getViewerId: () => viewerId });
  /** The result, or the error code, so allowed and refused calls compare alike. */
  const settle = <T>(p: Promise<T>) =>
    p.catch((e: unknown) => (e instanceof ORPCError ? e.code : String(e)));

  it("serves the same grades as the fake school to everyone before any change", async () => {
    const sections = await fake(DEMO.principal).core.sections({});
    const students = [DEMO.student612, sections[0]!.studentIds[0]!];
    for (const id of Object.values(DEMO)) {
      const [got, want] = [await as(id), fake(id)];
      for (const studentId of students) {
        expect([id, await settle(got.gradebook.studentGrades({ studentId }))]).toEqual([
          id,
          await settle(want.gradebook.studentGrades({ studentId })),
        ]);
        expect([id, await settle(got.gradebook.trend({ studentId }))]).toEqual([
          id,
          await settle(want.gradebook.trend({ studentId })),
        ]);
      }
      for (const { id: sectionId } of sections.slice(0, 3)) {
        expect([id, await settle(got.gradebook.section({ sectionId }))]).toEqual([
          id,
          await settle(want.gradebook.section({ sectionId })),
        ]);
        expect([id, await settle(got.gradebook.glance({ sectionId }))]).toEqual([
          id,
          await settle(want.gradebook.glance({ sectionId })),
        ]);
      }
    }
  }, 60_000);

  it("a held score reaches the teacher's gradebook but not the student's or parent's grades, and is logged", async () => {
    const teacher = await as(DEMO.teacher);
    const [section] = await teacher.core.sections({});
    const book = await teacher.gradebook.section({ sectionId: section!.id });
    const t = index.schoolSchema;
    const links = await schoolDb
      .select()
      .from(t.guardianship)
      .where(eq(t.guardianship.seesGrades, true));
    const student = book.students.find((s) => links.some((g) => g.studentId === s.id))!;
    const guardianId = links.find((g) => g.studentId === student.id)!.guardianId;
    const item = book.lineItems.at(-1)!;
    await teacher.assignments.setPosted({ assignmentId: item.id, posted: false });
    const saved = await teacher.gradebook.setResult({
      lineItemId: item.id,
      studentId: student.id,
      score: 1,
    });
    expect(saved).toMatchObject({ score: 1, status: "graded" });

    const after = await teacher.gradebook.section({ sectionId: section!.id });
    expect(after.results.find((r) => r.id === saved.id)).toMatchObject({ score: 1 });
    for (const viewer of [student.id, guardianId]) {
      const seen = await (await as(viewer)).gradebook.studentGrades({ studentId: student.id });
      const own = seen.find((g) => g.section.id === section!.id)!;
      expect(own.recent.some((x) => x.result.id === saved.id && x.result.score !== null)).toBe(
        false,
      );
      const trend = await (await as(viewer)).gradebook.trend({ studentId: student.id });
      expect(trend.find((x) => x.sectionId === section!.id)).toBeDefined();
    }
    // Posting shows it to the family.
    await teacher.assignments.setPosted({ assignmentId: item.id, posted: true });
    const posted = await (await as(student.id)).gradebook.studentGrades({ studentId: student.id });
    expect(
      posted.find((g) => g.section.id === section!.id)!.recent.find((x) => x.result.id === saved.id)
        ?.result.score,
    ).toBe(1);

    const entries = await audit.read(schoolDb, {
      id: DEMO.principal,
      roles: ["admin"],
      permissions: ["principal"],
    });
    expect(entries).toContainEqual(
      expect.objectContaining({
        action: "grade.changed",
        actorId: DEMO.teacher,
        subjectId: student.id,
        assignmentId: item.id,
        after: 1,
      }),
    );
  }, 30_000);
});
