// Score real RPC responses on the generated school. No access to the database from the
// scorer, no live school queries, and no dependence on the agent evaluation.
import { appendFile } from "node:fs/promises";
import { type SchoolHit, type PersonId } from "@school-os/contract";
import { DEMO, TODAY, type Dataset } from "@school-os/fake-data";
import { afterAll, beforeAll, it, expect } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

type Sample = {
  who: PersonId;
  query: string;
  kind: SchoolHit["kind"];
  expected: string;
  answer?: boolean;
};
function pupilsOf(data: Dataset, teacher: PersonId) {
  const sections = new Set(
    data.sections.filter((s) => s.teacherIds.includes(teacher)).map((s) => s.id),
  );
  return new Set<string>(
    data.enrolments
      .filter(
        (e) =>
          sections.has(e.sectionId) &&
          (!e.startsOn || e.startsOn <= TODAY) &&
          (!e.endsOn || e.endsOn >= TODAY),
      )
      .map((e) => e.studentId),
  );
}
function samples(data: Dataset) {
  const cases: Sample[] = [];
  const students = data.people.filter((p) => p.roles.includes("student") && p.arabicName);
  const taught = pupilsOf(data, DEMO.teacher);
  for (const p of students) {
    const name = p.givenName + " " + p.familyName;
    const ar = p.arabicName!;
    const mixed = p.givenName + " " + ar.split(" ").slice(1).join(" ");
    const mark = ar.replace(/([بتجحخدزر])/gu, "$1َ");
    const partial = p.givenName.slice(0, 3) + " " + p.familyName;
    // An omitted letter inside a surname, not a contrived typo in an identifier.
    const typo = p.givenName + " " + p.familyName.slice(0, 2) + p.familyName.slice(3);
    for (const query of [name, mark, mixed, "type:student " + partial, typo]) {
      cases.push({
        who: taught.has(p.id) ? DEMO.teacher : DEMO.principal,
        query,
        kind: "student",
        expected: p.id,
      });
    }
  }
  for (const s of data.sections) {
    const who = s.teacherIds.includes(DEMO.teacher) ? DEMO.teacher : DEMO.principal;
    cases.push({ who, query: s.courseName, kind: "class", expected: s.id });
    cases.push({
      who,
      query: "من يدرّس " + s.courseName + "؟",
      kind: "class",
      expected: s.id,
      answer: true,
    });
  }
  cases.push({ who: DEMO.principal, query: "سارة منصور", kind: "staff", expected: DEMO.teacher });
  return cases;
}

function p95(ms: number[]) {
  return Math.ceil(ms.toSorted((a, b) => a - b)[Math.ceil(ms.length * 0.95) - 1]!);
}

describePostgres("School search quality", () => {
  const dbs = suiteDatabases("searchquality");
  let index: typeof import("./db/index.ts");
  let app: typeof import("./app.ts").app;
  let data: Dataset;
  const as = serverAs(() => app);
  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    app = (await import("./app.ts")).app;
    const { seed } = await import("./db/seed.ts");
    data = await seed({ hostname: "localhost", databaseUrl: dbs.url("school") });
  }, 120_000);
  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);
  it("keeps generated English, Arabic, mixed names and class answers accurate and fast", async () => {
    const queries = samples(data);
    expect(queries.length).toBeGreaterThanOrEqual(300);
    const find: number[] = [],
      answer: number[] = [];
    let first = 0,
      three = 0,
      leaks = 0;
    const misses: string[] = [];
    const classes = data.sections.filter((s) => s.teacherIds.includes(DEMO.teacher));
    const pupils = pupilsOf(data, DEMO.teacher);
    const ids = new Set<string>(classes.map((s) => s.id));
    await Promise.all([as(DEMO.teacher).core.me(), as(DEMO.principal).core.me()]);
    for (const item of queries) {
      const api = as(item.who).core;
      const start = performance.now();
      const found = await (item.answer ? api.answer : api.find)({ query: item.query });
      (item.answer ? answer : find).push(performance.now() - start);
      if (item.who === DEMO.teacher) {
        leaks += found.items.filter(
          (hit) =>
            (hit.kind === "student" && !pupils.has(hit.id)) ||
            (hit.kind === "class" && !ids.has(hit.id)),
        ).length;
      }
      const place = found.items.findIndex(
        (hit) =>
          hit.kind === item.kind &&
          hit.id === item.expected &&
          (!item.answer || hit.answer?.kind === "teachers"),
      );
      if (place === 0) first++;
      if (place >= 0 && place < 3) three++;
      else if (misses.length < 12)
        misses.push(item.query + " -> " + (found.items[0]?.title ?? found.kind));
    }
    const count = queries.length;
    const metrics = { count, first, three, leaks, findP95ms: p95(find), answerP95ms: p95(answer) };
    const report = "School search " + JSON.stringify(metrics);
    console.log(report);
    if (misses.length) console.log("Top-three misses", misses);
    const output = process.env["GITHUB_STEP_SUMMARY"];
    if (output) await appendFile(output, report + "\n\n");
    expect(leaks).toBe(0);
    expect(first / count).toBeGreaterThanOrEqual(0.95);
    expect(three / count).toBeGreaterThanOrEqual(0.98);
    expect(p95(find)).toBeLessThan(150);
    expect(p95(answer)).toBeLessThan(150);
  }, 120_000);
});
