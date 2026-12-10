import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { makeClient } from "../src/client.js";
import { db, schema } from "../src/db/index.js";
import { boss, startWorker } from "../src/jobs.js";
import { seed, SEED_PASSWORD } from "../src/seed.js";

const call = (path: string, init: RequestInit = {}) => app.request(`http://localhost${path}`, init);

async function signIn(email: string) {
  const res = await call("/api/auth/sign-in/email", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SEED_PASSWORD }),
  });
  expect(res.status).toBe(200);
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

let cookieA: string, cookieB: string;
let classA: typeof schema.classSection.$inferSelect;
let quizA: typeof schema.assignment.$inferSelect;
let studentA: string;

beforeAll(async () => {
  await seed();
  await startWorker();
  cookieA = await signIn("teacher-a@example.test");
  cookieB = await signIn("teacher-b@example.test");
  [classA] = await db.select().from(schema.classSection).where(eq(schema.classSection.name, "Maths A")) as [typeof classA];
  [quizA] = await db.select().from(schema.assignment)
    .where(and(eq(schema.assignment.classSectionId, classA.id), eq(schema.assignment.title, "Quiz 1"))) as [typeof quizA];
  const [e] = await db.select().from(schema.enrolment).where(eq(schema.enrolment.classSectionId, classA.id));
  studentA = e!.studentId;
});

afterAll(() => boss.stop({ graceful: false }));

const putGrade = (cookie: string, body: object) => call("/v1/grades", {
  method: "PUT", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body),
});

describe("backend slice", () => {
  it("roster happy path (typed oRPC client)", async () => {
    const client = makeClient("http://localhost/rpc", { headers: () => ({ cookie: cookieA }), fetch: async (r, i) => app.request(r as Request, i) });
    const r = await client.roster({ classId: classA.id });
    expect(r.className).toBe("Maths A");
    expect(r.students).toHaveLength(5);
    expect(r.students[0]!.name).toBe("Student A1");
  });

  it("unauthenticated is denied", async () => {
    expect((await call(`/v1/classes/${classA.id}/roster`)).status).toBe(401);
  });

  it("teacher from another school cannot read the roster", async () => {
    expect((await call(`/v1/classes/${classA.id}/roster`, { headers: { cookie: cookieB } })).status).toBe(404);
  });

  it("teacher from another school cannot grade", async () => {
    expect((await putGrade(cookieB, { assignmentId: quizA.id, studentId: studentA, score: 5 })).status).toBe(404);
  });

  it("rejects bad scores", async () => {
    expect((await putGrade(cookieA, { assignmentId: quizA.id, studentId: studentA, score: 11 })).status).toBe(400);
    expect((await putGrade(cookieA, { assignmentId: quizA.id, studentId: studentA, score: -1 })).status).toBe(400);
  });

  it("saves (upserts) a grade and the job writes a notification", async () => {
    expect((await putGrade(cookieA, { assignmentId: quizA.id, studentId: studentA, score: 7 })).status).toBe(200);
    expect((await putGrade(cookieA, { assignmentId: quizA.id, studentId: studentA, score: 8.5 })).status).toBe(200);
    const grades = await db.select().from(schema.grade).where(eq(schema.grade.studentId, studentA));
    expect(grades.map((g) => g.score)).toEqual([8.5]);

    let notes: (typeof schema.notification.$inferSelect)[] = [];
    for (let i = 0; i < 40 && notes.length < 2; i++) {
      await new Promise((r) => setTimeout(r, 250));
      notes = await db.select().from(schema.notification).where(eq(schema.notification.personId, studentA));
    }
    expect(notes).toHaveLength(2);
    expect(notes.map((n) => n.body)).toContain("Grade posted for Quiz 1: 8.5/10");
  });
});
