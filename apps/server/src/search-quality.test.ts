// Score real RPC responses on the generated school. No access to the database from the
// scorer, no live school queries, and no dependence on the agent evaluation.
import { appendFile } from "node:fs/promises";
import { type SchoolHit, type PersonId } from "@school-os/contract";
import { DEMO, TODAY, type Dataset } from "@school-os/fake-data";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, it, expect } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

type Sample = {
  who: PersonId;
  query: string;
  kind: SchoolHit["kind"];
  expected: string;
  answer?: "teachers" | "meeting";
  blocked?: PersonId;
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
      answer: "teachers",
    });
  }
  cases.push({ who: DEMO.principal, query: "سارة منصور", kind: "staff", expected: DEMO.teacher });
  const { teacher, parent, studentHigh, studentK5, student612, office, homeroomTeacher } = DEMO;
  const geometry = data.sections.find((s) => s.courseName === "Geometry")!;
  cases.push(
    {
      who: studentHigh,
      query: "type:document biodiversity handout",
      kind: "document",
      expected: "attachment:field-trip.txt",
      blocked: studentK5,
    },
    {
      who: parent,
      query: "ملاحظات التنوع الحيوي",
      kind: "document",
      expected: "attachment:field-trip.txt",
      blocked: student612,
    },
    {
      who: teacher,
      query: "When does the soccer team meet?",
      answer: "meeting",
      kind: "group",
      expected: "group-soccer",
      // The team is open to all teachers. A grade 2 pupil outside its roster cannot see it.
      blocked: studentK5,
    },
    {
      who: parent,
      query: "type:group reading intervention",
      kind: "group",
      expected: "group-reading",
      blocked: teacher,
    },
    {
      who: parent,
      query: 'from:"Sara Mansour" before:2026-12-05 "Friday the 18th"',
      kind: "thread",
      expected: "thread-geometry-m1",
      blocked: office,
    },
    {
      who: teacher,
      query: "type:message two homework assignments missing",
      kind: "thread",
      expected: "thread-missing-work-m0",
      blocked: student612,
    },
    {
      who: teacher,
      query: "type:announcement quiz moved to Friday",
      kind: "announcement",
      expected: "ann-quiz-moved",
      blocked: studentK5,
    },
    {
      who: parent,
      query: "slip in the backpack",
      kind: "announcement",
      expected: "ann-trip",
      blocked: studentK5,
    },
    {
      who: teacher,
      query: "type:note First aid refresher",
      kind: "note",
      expected: "link:link-training",
      blocked: parent,
    },
    {
      who: parent,
      query: "type:event museum trip",
      kind: "event",
      expected: "event-trip",
      blocked: homeroomTeacher,
    },
    {
      who: studentHigh,
      query: "type:discussion Congruent shapes",
      kind: "discussion",
      expected: "disc-geometry-congruent",
      blocked: parent,
    },
    {
      who: teacher,
      query: "Confirm the hall booking",
      kind: "project",
      expected: "project-winter-concert",
      blocked: parent,
    },
    {
      who: parent,
      query: "type:document unit tests 50%",
      kind: "document",
      expected: "syllabus:" + geometry.id,
      blocked: homeroomTeacher,
    },
    {
      who: studentHigh,
      query: "type:document two-column proof",
      kind: "document",
      expected: "page:unit-unit-" + geometry.id + "-1-0",
      blocked: homeroomTeacher,
    },
    {
      who: teacher,
      query: "type:document Notes go up in January",
      kind: "document",
      expected: "page:unit-unit-" + geometry.id + "-2-0",
      blocked: studentHigh,
    },
  );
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
    // The default generated school has no stored files. Give one class a real
    // indexed reference so the timing run covers file names and matching text.
    const db = index.schoolDb(dbs.url("school"));
    const { lineItem, fileText } = index.schoolSchema;
    const file = {
      kind: "file",
      key: "field-trip.txt",
      name: "Biodiversity handout.txt",
      type: "text/plain",
    } as const;
    await db
      .update(lineItem)
      .set({ attachments: [file] })
      .where(eq(lineItem.id, "section-51-item-1"));
    await db
      .insert(fileText)
      .values({ key: file.key, content: "اقرأ ملاحظات التنوع الحيوي قبل الرحلة." });
  }, 120_000);
  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);
  it("keeps generated English, Arabic, mixed names and class answers accurate and fast", async () => {
    const queries = samples(data);
    // Check the challenge's expected audience against the original group list.
    const soccer = (who: PersonId) =>
      as(who)
        .groups.list()
        .then((result) => result.groups.some((group) => group.id === "group-soccer"));
    expect(await soccer(DEMO.homeroomTeacher)).toBe(true);
    expect(await soccer(DEMO.studentK5)).toBe(false);
    expect(queries.length).toBeGreaterThanOrEqual(300);
    const find: number[] = [],
      answer: number[] = [];
    let first = 0,
      three = 0,
      leaks = 0;
    const misses: string[] = [];
    let refusals = 0;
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
          (!item.answer || hit.answer?.kind === item.answer),
      );
      if (item.blocked) {
        // Try both the original question and an old identifier, including optional map data.
        const blocked = as(item.blocked).core;
        const recent = [{ kind: item.kind, id: item.expected }];
        const denied = await (item.answer ? blocked.answer : blocked.find)({
          query: item.query,
          includeMap: true,
        });
        const reopened = await blocked.find({ query: "", recent, includeMap: true });
        for (const result of [denied, reopened]) {
          refusals++;
          if (result.kind !== "NOT_FOUND" || result.items.length || "map" in result) {
            console.log("Unexpected disclosure", item.blocked, item.kind, item.query);
            leaks++;
          }
        }
      }
      if (place === 0) first++;
      if (place >= 0 && place < 3) three++;
      else if (misses.length < 12)
        misses.push(item.query + " -> " + (found.items[0]?.title ?? found.kind));
    }
    const count = queries.length;
    const metrics = {
      count,
      first,
      three,
      refusals,
      leaks,
      findP95ms: p95(find),
      answerP95ms: p95(answer),
    };
    const report = "School search " + JSON.stringify(metrics);
    console.log(report);
    if (misses.length) console.log("Top-three misses", misses);
    const output = process.env["GITHUB_STEP_SUMMARY"];
    if (output) await appendFile(output, report + "\n\n");
    expect(refusals).toBeGreaterThanOrEqual(30);
    expect(leaks).toBe(0);
    expect(first / count).toBeGreaterThanOrEqual(0.95);
    expect(three / count).toBeGreaterThanOrEqual(0.98);
    expect(p95(find)).toBeLessThan(150);
    expect(p95(answer)).toBeLessThan(150);
  }, 120_000);

  it("keeps mixed family and staff results separate when the whole pool is busy", async () => {
    const queries = samples(data);
    const burst = [
      ...queries.filter((item) => item.answer).slice(0, 3),
      ...queries
        .filter((item) => item.blocked && ["thread", "document", "group"].includes(item.kind))
        .slice(0, 5),
    ];
    expect(burst).toHaveLength(8);
    const timings = await Promise.all(
      burst.map(async (item) => {
        const api = as(item.who).core;
        const start = performance.now();
        const result = await (item.answer ? api.answer : api.find)({
          query: item.query,
          includeMap: true,
        });
        const elapsed = performance.now() - start;
        expect(result.items.map((hit) => hit.id)).toContain(item.expected);
        return elapsed;
      }),
    );
    // This burst includes queueing. The per-operation CI budget is measured above.
    const report = `Concurrent school search (${burst.length} requests) p95 ${p95(timings)} ms`;
    console.log(report);
    const output = process.env["GITHUB_STEP_SUMMARY"];
    if (output) await appendFile(output, report + "\n\n");
  });

  it("can search more submission files than PostgreSQL accepts as individual parameters", async () => {
    const db = index.schoolDb(dbs.url("school"));
    // 8,192 hand-ins with eight files each. Even the common phrase matches
    // 65,536 keys. Only the viewer's final page needs the contents.
    await db.execute(sql`
      with work as (
        insert into line_item (id, school_id, section_id, category_id, grading_period_id,
          title, kind, assigned_at, due_at, points_possible, source)
        select 'field-trip-'||i, school_id, section_id, category_id, grading_period_id,
          'Field trip', kind, assigned_at, due_at, points_possible, source
        from line_item cross join generate_series(1,8192) i where id='section-51-item-1'
        returning id, school_id, assigned_at
      )
      insert into submission (school_id,line_item_id,student_id,text,attachments,submitted_at)
      select school_id,id,${DEMO.studentHigh},'',(
        select jsonb_agg(jsonb_build_object('kind','file','key',id||'-'||n||'.txt',
          'name','Wetland sample '||id||'-'||n||'.txt','type','text/plain'))
        from generate_series(1,8) n
      ),assigned_at from work
    `);
    const key = "field-trip-8192-8.txt";
    await db.insert(index.schoolSchema.fileText).values({ key, content: "Count the dragonflies." });
    const principal = as(DEMO.principal).core;
    const broad = await principal.find({ query: "type:document wetland sample" });
    expect(broad.items).toHaveLength(10);
    const query = { query: "type:document dragonflies" };
    expect((await principal.find(query)).items).toMatchObject([
      {
        id: "attachment:" + key,
        detail: "Count the dragonflies.",
      },
    ]);
    expect((await as(DEMO.student612).core.find(query)).items).toEqual([]);
  }, 60_000);
});
