// Curriculum standards on units and assignments (issue 607). Matching subjects runs anywhere; the rest needs
// PostgreSQL.
import { ORPCError } from "@orpc/client";
import { COVERAGE_PAGE, PersonId, type SectionId, STANDARDS_PAGE } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { and, eq, inArray } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

const dbs = suiteDatabases("standardtags");
process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
const { sameSubject } = await import("./standard-tags.ts");

describe("matching a class's subject with a standard's", () => {
  it.each([
    ["math", "Mathematics (B.E.S.T.)"],
    ["Maths", "Mathematics"],
    ["english", "English Language Arts (B.E.S.T.)"],
    ["ELA", "English Language Arts"],
    ["social", "Social Studies"],
    ["Qur'an", "Quran, grade 5"],
    ["Islamic Studies", "islamic"],
    ["رياضيات", "الرياضيات"],
  ])("%s is %s", (ours, theirs) => {
    expect(sameSubject(ours, theirs)).toBe(true);
    expect(sameSubject(theirs, ours)).toBe(true);
  });
  it.each([
    ["Social Studies", "Islamic Studies"],
    ["Art", "Arabic"],
    ["math", "Science"],
    ["", "Science"],
    ["5", "Science 5"],
  ])("%s is not %s", (ours, theirs) => {
    expect(sameSubject(ours, theirs)).toBe(false);
  });
});

describePostgres("standards on units and assignments", () => {
  let index: typeof import("./db/index.ts");
  let app: typeof import("./app.ts").app;
  let geometry: SectionId;
  let algebra2: SectionId;
  const as = serverAs(() => app);
  const db = () => index.schoolDb(dbs.url("school"));
  const teacher = as(DEMO.teacher);
  const student = as("student-demo-10");
  const parent = as(DEMO.parent);
  const lines = "standards-math-MA.912.GR.1.1";
  const congruence = "standards-math-MA.912.GR.1.2";
  const triangles = "standards-math-MA.912.GR.1.3";
  const code = (call: Promise<unknown>) =>
    call.then(
      () => "ok",
      (e: unknown) => (e instanceof ORPCError ? e.code : "?"),
    );
  /** The IDs a save was refused for. */
  const refused = (call: Promise<unknown>) =>
    call.then(
      () => "ok",
      (e: unknown) => (e instanceof ORPCError ? e.data : e),
    );
  const setRow = (id: string, active: boolean) =>
    db()
      .update(index.schoolSchema.standardSet)
      .set({ active })
      .where(eq(index.schoolSchema.standardSet.id, id));
  const retire = (id: string, retired: boolean) =>
    db()
      .update(index.schoolSchema.standard)
      .set({ retired })
      .where(eq(index.schoolSchema.standard.id, id));
  const unitNow = async (id: string | undefined) =>
    (await teacher.units.list({ sectionId: geometry })).find((u) => u.id === id);
  const saveUnit = async (over: Partial<Parameters<typeof teacher.units.save>[0]> = {}) =>
    teacher.units.save({
      sectionId: geometry,
      title: "Tagged",
      hidden: false,
      items: [],
      version: (await unitNow(over.id))?.version,
      ...over,
    });
  const unitTags = async (id: string, who = teacher) =>
    (await who.units.list({ sectionId: geometry }))
      .find((u) => u.id === id)
      ?.standards.map((s) => s.id);
  const work = async (over: Partial<Parameters<typeof teacher.assignments.save>[0]> = {}) => {
    const { categories } = await teacher.assignments.list({ sectionId: geometry });
    return {
      sectionId: geometry,
      categoryId: categories[0]!.id,
      title: "Tagged work",
      kind: "homework" as const,
      description: "",
      dueAt: "2026-12-11T15:00:00",
      pointsPossible: 10,
      submission: "online" as const,
      attachments: [],
      ...over,
    };
  };

  beforeAll(async () => {
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    ({ app } = await import("./app.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbs.url("school") });
    const sections = await teacher.core.sections({});
    geometry = sections.find((s) => s.courseName === "Geometry")!.id;
    algebra2 = sections.find((s) => s.courseName === "Algebra II")!.id;
  }, 120_000);
  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  it("offers the class's subject and grade first, without headings to pick, and says where each sits", async () => {
    const list = await teacher.standards.choices({ sectionId: geometry });
    expect(list.forClass).toBe(true);
    expect(list.choices.map((c) => c.id)).toEqual([lines, congruence, triangles]);
    expect(list.choices[0]).toMatchObject({
      setTitle: "Mathematics (B.E.S.T.), sample",
      headings: [{ code: "MA.912.GR" }, { code: "MA.912.GR.1" }],
    });
    // The licence asks for its notice wherever the text is.
    expect(list.choices[0]?.notice).toContain("Florida State University");
    // Past its end, the class's list is empty; it doesn't go on to the whole school's.
    expect(await teacher.standards.choices({ sectionId: geometry, offset: 3 })).toEqual({
      choices: [],
      total: 3,
      forClass: true,
      version: "",
    });
    // No set is for biology, so the school's sets that are on show instead of nothing.
    const principal = as(DEMO.principal);
    const biology = (await principal.core.sections({})).find((s) => s.courseName === "Biology")!;
    const all = await principal.standards.choices({ sectionId: biology.id });
    expect(all).toMatchObject({ forClass: false, total: 4 });
  });

  it("searches every set that is on by code, words and headings, the class's own first", async () => {
    const find = async (query: string) =>
      (await teacher.standards.choices({ sectionId: geometry, query })).choices.map((c) => c.code);
    expect(await find("ma.912.gr.1.2")).toEqual(["MA.912.GR.1.2"]);
    expect(await find("congruence SIDE-side")).toEqual(["MA.912.GR.1.2"]);
    // Words from two headings above it, and grade 5, which this class isn't.
    expect(await find("number operations decimals")).toEqual(["MA.5.NSO.1.1"]);
    expect((await find("mathematical")).length).toBe(2);
    expect(await find("value")).toEqual(["MA.5.NSO.1.1"]);
    expect((await find("ma.")).at(0)).toBe("MA.912.GR.1.1");
    // A wildcard is only a character, and a set that is off is not searched.
    expect(await find("%")).toEqual([]);
    expect(await find("zakat")).toEqual([]);
  });

  it("pages through a big set in order, each standard once", async () => {
    const t = index.schoolSchema;
    const schoolId = (await db().select().from(t.school))[0]!.id;
    const big = Array.from({ length: 60 }, (_, i) => `big-${String(i).padStart(2, "0")}`);
    await db().insert(t.standardSet).values({
      id: "big",
      schoolId,
      title: "Big",
      source: "csv",
      importedAt: "2026-12-01T09:00:00Z",
    });
    await db()
      .insert(t.standard)
      .values(
        big.map((id, position) => ({
          id,
          schoolId,
          setId: "big",
          sourceId: id,
          code: id,
          text: "فَهْمُ الكُسور",
          grades: [],
          position,
        })),
      );
    const seen: string[] = [];
    // Arabic without its marks finds text written with them.
    for (let offset = 0; offset < 60; offset += STANDARDS_PAGE) {
      const page = await teacher.standards.choices({
        sectionId: geometry,
        query: "فهم الكسور",
        offset,
      });
      expect(page.total).toBe(60);
      expect(page.choices.length).toBeLessThanOrEqual(STANDARDS_PAGE);
      seen.push(...page.choices.map((c) => c.id));
    }
    expect(seen).toEqual(big);
    await db().delete(t.standard).where(inArray(t.standard.id, big));
    await db().delete(t.standardSet).where(eq(t.standardSet.id, "big"));
  });

  it("gives a page and its version from one moment when a set is turned on meanwhile (issue 849)", async () => {
    const t = index.schoolSchema;
    const principal = as(DEMO.principal);
    const schoolId = (await db().select().from(t.school))[0]!.id;
    const setId = "meanwhile";
    await db().insert(t.standardSet).values({
      id: setId,
      schoolId,
      title: "Meanwhile",
      source: "csv",
      active: false,
      importedAt: "2026-12-01T09:00:00Z",
    });
    await db().insert(t.standard).values({
      id: setId,
      schoolId,
      setId,
      sourceId: setId,
      text: "More math",
      // A name of its own, so the class's subjects differ before and after.
      subject: "Math, more",
      grades: [],
      position: 0,
    });
    const choices = () => teacher.standards.choices({ sectionId: geometry });
    const before = await choices();
    // Turns the set on after the subjects are read, just before the page is.
    // oxlint-disable-next-line typescript/unbound-method -- called with its own `this` below
    const send = Client.prototype.query as (...args: unknown[]) => unknown;
    let turnedOn = false;
    const spy = vi.spyOn(Client.prototype, "query").mockImplementation(function (
      this: Client,
      ...args: unknown[]
    ) {
      if (turnedOn || !JSON.stringify(args[0]).includes("count(*) over ()"))
        return send.apply(this, args);
      turnedOn = true;
      return setRow(setId, true).then(() => send.apply(this, args));
    });
    const during = await choices().finally(() => spy.mockRestore());
    expect(turnedOn).toBe(true);
    expect(during).toEqual(before);
    const after = await choices();
    expect(after.total).toBe(before.total + 1);
    expect(after.version).not.toBe(before.version);
    // Turning on a set that is on changes nothing, so an open list needn't load again.
    await principal.standards.setActive({ setId, active: true });
    expect((await choices()).version).toBe(after.version);
    await db().delete(t.standard).where(eq(t.standard.id, setId));
    await db().delete(t.standardSet).where(eq(t.standardSet.id, setId));
  });

  it("lets only whoever edits the class's work see the choices or change tags", async () => {
    for (const who of [DEMO.office, DEMO.billing, DEMO.parent, "student-demo-10", "staff-science"])
      expect([who, await code(as(who).standards.choices({ sectionId: geometry }))]).toEqual([
        who,
        "FORBIDDEN",
      ]);
    const unit = await saveUnit({ standardIds: [lines] });
    const change = {
      id: unit.id,
      sectionId: geometry,
      title: "x",
      hidden: false,
      items: [],
      standardIds: [],
      version: "0",
    };
    for (const who of [DEMO.office, DEMO.parent, "student-demo-10", "staff-science"])
      expect(await code(as(who).units.save(change))).toBe("FORBIDDEN");
    expect(await unitTags(unit.id)).toEqual([lines]);
    await teacher.units.delete({ id: unit.id });
  });

  it("shows a unit's standards to its students and parents, and a hidden unit's to neither", async () => {
    const unit = await saveUnit({ standardIds: [triangles, lines, lines] });
    for (const who of [student, parent, teacher])
      expect(await unitTags(unit.id, who)).toEqual([lines, triangles]);
    await saveUnit({ id: unit.id, hidden: true });
    expect(await unitTags(unit.id, student)).toBeUndefined();
    expect(await unitTags(unit.id, parent)).toBeUndefined();
    // Saving without `standardIds` left them alone.
    expect(await unitTags(unit.id)).toEqual([lines, triangles]);
    await teacher.units.delete({ id: unit.id });
  });

  it("refuses a standard that can't be picked, says which, and saves nothing", async () => {
    const unit = await saveUnit({ standardIds: [lines] });
    await retire(triangles, true);
    const wrong = [
      triangles, // retired
      "standards-islamic-IS.5.A.1", // its set is off
      "standards-math-MA.912.GR.1", // a heading
      "standards-math-none", // not there
    ];
    for (const id of wrong)
      expect(
        await refused(saveUnit({ id: unit.id, title: "No", standardIds: [congruence, id] })),
      ).toEqual({ reason: "standardUnavailable", ids: [id] });
    const listed = (await teacher.units.list({ sectionId: geometry })).find(
      (u) => u.id === unit.id,
    );
    expect(listed?.title).toBe("Tagged");
    expect(listed?.standards.map((s) => s.id)).toEqual([lines]);
    await retire(triangles, false);
    await teacher.units.delete({ id: unit.id });
  });

  it("keeps a tag when its standard retires or its set is turned off, and lets it be taken off", async () => {
    const unit = await saveUnit({ standardIds: [lines, triangles] });
    await retire(triangles, true);
    await setRow("standards-math", false);
    await saveUnit({ id: unit.id, standardIds: [lines, triangles] });
    const shown = (await student.units.list({ sectionId: geometry })).find((u) => u.id === unit.id);
    expect(shown?.standards.map((s) => [s.id, s.retired, s.pickable])).toEqual([
      [lines, false, false],
      [triangles, true, false],
    ]);
    // Nothing is on: nothing to pick.
    expect(await teacher.standards.choices({ sectionId: geometry })).toMatchObject({ total: 0 });
    await saveUnit({ id: unit.id, standardIds: [lines] });
    expect(await unitTags(unit.id)).toEqual([lines]);
    await setRow("standards-math", true);
    await retire(triangles, false);
    await teacher.units.delete({ id: unit.id });
  });

  it("starts new work in a unit with its own tags, which later changes to the unit leave alone", async () => {
    const unit = await saveUnit({ standardIds: [lines, congruence] });
    const saved = await teacher.assignments.save(
      await work({ unitId: unit.id, standardIds: [lines] }),
    );
    const id = saved.lineItem.id;
    const inUnit = (await student.units.list({ sectionId: geometry })).find(
      (u) => u.id === unit.id,
    );
    expect(inUnit?.items).toMatchObject([{ kind: "assignment", assignmentId: id }]);
    await saveUnit({
      id: unit.id,
      items: [{ kind: "assignment", assignmentId: id }],
      standardIds: [congruence, triangles],
    });
    const seen = async (who = student) =>
      (
        await who.assignments.get({
          assignmentId: id,
          ...(who === parent && { studentId: DEMO.student612 }),
        })
      ).standards.map((s) => s.id);
    expect(await seen()).toEqual([lines]);
    expect((await teacher.assignments.queue({ assignmentId: id })).standards).toMatchObject([
      { id: lines },
    ]);
    // An edit without `standardIds` keeps them; only new work starts in a unit.
    await teacher.assignments.save(await work({ id }));
    expect(await seen()).toEqual([lines]);
    expect(await code(teacher.assignments.save(await work({ id, unitId: unit.id })))).toBe(
      "BAD_REQUEST",
    );

    // Scheduled for a later day, it shows its students nothing.
    await teacher.assignments.save(await work({ id, assignedAt: "2026-12-10T00:00:00" }));
    expect(await code(seen())).toBe("NOT_FOUND");
    await teacher.assignments.save(await work({ id }));

    // A copy for another class has the same standards, a retired one included.
    await retire(lines, true);
    const copy = await teacher.assignments.copy({ assignmentId: id, sectionId: algebra2 });
    const copied = await teacher.assignments.queue({ assignmentId: copy.lineItem.id });
    expect(copied.standards).toMatchObject([{ id: lines, retired: true }]);
    await retire(lines, false);
    await teacher.units.delete({ id: unit.id });
    expect(await seen()).toEqual([lines]);
  });

  it("saves no assignment when its unit or a standard is refused", async () => {
    const other = await teacher.units.save({
      sectionId: algebra2,
      title: "Elsewhere",
      hidden: false,
      items: [],
    });
    const count = async () =>
      (await teacher.assignments.list({ sectionId: geometry })).assignments.length;
    const before = await count();
    for (const over of [{ unitId: other.id }, { unitId: "gone" }, { standardIds: ["nope"] }])
      expect(await code(teacher.assignments.save(await work(over)))).toBe(
        "unitId" in over ? "NOT_FOUND" : "BAD_REQUEST",
      );
    expect(await count()).toBe(before);
    await teacher.units.delete({ id: other.id });
  });

  it("puts the tags in the full export", async () => {
    const files = await as(DEMO.principal).exports.full({});
    for (const file of ["unit.json", "line_item.json"] as const)
      expect(files[file]).toContain(congruence);
  });

  describe("a class's coverage (issue 608)", () => {
    beforeAll(async () => {
      // The tests above leave tagged work behind.
      await db().update(index.schoolSchema.unit).set({ standardIds: [] });
      await db().update(index.schoolSchema.lineItem).set({ standardIds: [] });
    });

    const coverageOf = (id: string, who = teacher, sectionId = geometry) =>
      who.standards
        .coverage({ sectionId })
        .then((c) => ({ ...c, standard: c.standards.find((x) => x.id === id) }));

    it("works out not covered, planned, taught and assessed, and shows the furthest", async () => {
      const state = async () => (await coverageOf(lines)).standard?.state;
      const before = await coverageOf(lines);
      expect(before.forClass).toBe(true);
      expect(before.standard).toMatchObject({
        state: "notCovered",
        work: [],
        setTitle: "Mathematics (B.E.S.T.), sample",
        headings: [{ code: "MA.912.GR" }, { code: "MA.912.GR.1" }],
      });

      const unit = await saveUnit({ standardIds: [lines], hidden: true });
      expect(await state()).toBe("planned");
      const id = (await teacher.assignments.save(await work({ standardIds: [lines] }))).lineItem.id;
      // Students see the assignment, but nobody has a grade.
      expect(await state()).toBe("planned");
      await saveUnit({ id: unit.id, hidden: false });
      expect(await state()).toBe("taught");

      const roster = await teacher.core.roster({ sectionId: geometry });
      const studentId = roster[0]!.id;
      // A mark with no score is not a grade; a held one is.
      await teacher.assignments.grade({
        assignmentId: id,
        studentId,
        score: null,
        status: "excused",
      });
      expect(await state()).toBe("taught");
      await teacher.assignments.grade({ assignmentId: id, studentId, score: 7 });
      const after = await coverageOf(lines);
      expect(after.standard).toMatchObject({
        state: "assessed",
        work: [
          { kind: "unit", id: unit.id, title: "Tagged", hidden: false },
          { kind: "assignment", id, title: "Tagged work" },
        ],
      });
      expect(after.counts.notCovered).toBe(before.counts.notCovered - 1);
      expect(after.counts.assessed).toBe(before.counts.assessed + 1);
      // Nothing about who has the grade, what it is, or how many there are.
      expect(Object.keys(after.standard!.work[1]!).sort()).toEqual(["id", "kind", "title"]);
      expect(JSON.stringify(after)).not.toContain(studentId);

      // Still assessed with its unit hidden, and with the unit gone.
      await saveUnit({ id: unit.id, hidden: true });
      expect(await state()).toBe("assessed");
      await teacher.units.delete({ id: unit.id });
      expect(await state()).toBe("assessed");
      await teacher.assignments.grade({ assignmentId: id, studentId, score: null });
      expect(await state()).toBe("planned");
      const { version } = await teacher.assignments.queue({ assignmentId: id });
      await teacher.assignments.save(await work({ id, standardIds: [], version }));
      expect(await state()).toBe("notCovered");
    });

    it("shows coverage to the class's teachers, principal and office, and refuses everyone else", async () => {
      const see = (who: string) => code(as(who).standards.coverage({ sectionId: geometry }));
      for (const who of [DEMO.teacher, DEMO.principal, DEMO.office])
        expect([who, await see(who)]).toEqual([who, "ok"]);
      for (const who of [
        "student-demo-10",
        DEMO.parent,
        DEMO.billing,
        "staff-science",
        DEMO.homeroomTeacher,
      ])
        expect([who, await see(who)]).toEqual([who, "FORBIDDEN"]);

      // An assistant opens the class's units, but "assessed" would tell them that a grade exists.
      const assistant = as(DEMO.assistant);
      const [mine] = await assistant.core.sections({});
      expect(await code(assistant.units.list({ sectionId: mine!.id }))).toBe("ok");
      expect(await code(assistant.standards.coverage({ sectionId: mine!.id }))).toBe("FORBIDDEN");

      // As with units: a co-teacher sees it, a substitute covering today doesn't.
      const t = index.schoolSchema;
      const schoolId = (await db().select().from(t.school))[0]!.id;
      const teacherId = PersonId.parse("staff-science");
      const sub = as("staff-science");
      const both = async () => [
        await code(sub.units.list({ sectionId: geometry })),
        await code(sub.standards.coverage({ sectionId: geometry })),
      ];
      await as(DEMO.office).core.grantCover({
        sectionId: geometry,
        teacherId,
        startsOn: "2026-12-09",
        endsOn: "2026-12-09",
      });
      expect(await code(sub.core.roster({ sectionId: geometry }))).toBe("ok");
      expect(await both()).toEqual(["FORBIDDEN", "FORBIDDEN"]);
      const co = { schoolId, sectionId: geometry, personId: teacherId, kind: "teacher" as const };
      await db()
        .insert(t.sectionMember)
        .values({ ...co, startsOn: "2026-08-01" });
      expect(await both()).toEqual(["ok", "ok"]);
      await db()
        .delete(t.sectionMember)
        .where(
          and(eq(t.sectionMember.sectionId, geometry), eq(t.sectionMember.personId, teacherId)),
        );
    });

    it("keeps a tagged standard in the coverage when it retires, its set is off or it is for another grade", async () => {
      const fifth = "standards-math-MA.5.NSO.1.1";
      const unit = await saveUnit({ standardIds: [lines, fifth] });
      expect((await coverageOf(fifth)).standard?.state).toBe("taught");
      await retire(lines, true);
      expect((await coverageOf(lines)).standard).toMatchObject({ state: "taught", retired: true });
      await setRow("standards-math", false);
      const off = await coverageOf(lines);
      expect(off.standard).toMatchObject({ state: "taught", retired: true, active: false });
      // Nothing is on, so nothing can be "not covered".
      expect(off).toMatchObject({ forClass: false, counts: { notCovered: 0 } });
      // Untagged, a retired standard is no longer the class's to cover.
      await setRow("standards-math", true);
      await teacher.units.delete({ id: unit.id });
      expect((await coverageOf(lines)).standard).toBeUndefined();
      await retire(lines, false);
    });

    it("lists all as not covered for a class that tags nothing, and nothing where no set matches", async () => {
      const other = await teacher.standards.coverage({ sectionId: algebra2 });
      expect(other.standards.filter((x) => x.state === "notCovered").map((x) => x.id)).toContain(
        congruence,
      );
      const principal = as(DEMO.principal);
      const biology = (await principal.core.sections({})).find((x) => x.courseName === "Biology")!;
      expect(await principal.standards.coverage({ sectionId: biology.id })).toEqual({
        standards: [],
        counts: { assessed: 0, taught: 0, planned: 0, notCovered: 0 },
        forClass: false,
      });
    });

    it("leaves out what a teacher whose child is in the class can't see, and nothing their Assignments tab lists", async () => {
      const both = as(DEMO.teacherParent);
      const kids = (await both.core.me()).students.map((x) => x.id);
      const own = (await both.core.sections({})).find(
        (x) =>
          x.teacherIds.includes(PersonId.parse(DEMO.teacherParent)) &&
          x.studentIds.some((id) => kids.includes(id)),
      )!;
      const principal = as(DEMO.principal);
      // Work scheduled for a later day is on their Assignments tab, so it is in the coverage too.
      const { categories } = await principal.assignments.list({ sectionId: own.id });
      const scheduled = await principal.assignments.save({
        ...(await work({ standardIds: [congruence], assignedAt: "2027-01-10T00:00:00" })),
        sectionId: own.id,
        categoryId: categories[0]!.id,
      });
      const { id } = scheduled.lineItem;
      const listedWork = (await both.assignments.list({ sectionId: own.id })).assignments;
      expect(listedWork.map((a) => a.assignment.lineItem.id)).toContain(id);
      const before = await both.standards.coverage({ sectionId: own.id });
      expect(before.standards.find((x) => x.id === congruence)).toMatchObject({
        state: "planned",
        work: [{ kind: "assignment", id }],
      });
      // That same work in a hidden unit changes nothing either.
      const unit = await principal.units.save({
        sectionId: own.id,
        title: "Not yet",
        hidden: true,
        items: [{ kind: "assignment", assignmentId: id }],
        standardIds: [lines, congruence],
      });
      const listed = (await both.units.list({ sectionId: own.id })).some((u) => u.id === unit.id);
      expect(listed).toBe(false);
      expect(await both.standards.coverage({ sectionId: own.id })).toEqual(before);
      expect((await coverageOf(lines, principal, own.id)).standard).toMatchObject({
        state: "planned",
        work: [{ kind: "unit", id: unit.id, title: "Not yet", hidden: true }],
      });
      // Students seeing the unit is what puts it in this teacher's coverage.
      const shown = { id: unit.id, sectionId: own.id, title: "Now", hidden: false, items: [] };
      await principal.units.save(shown);
      expect((await coverageOf(lines, both, own.id)).standard?.state).toBe("taught");
      await principal.units.delete({ id: unit.id });
    });

    it("pages through thousands of standards with no more queries than a few", async () => {
      const queries = async () => {
        const spy = vi.spyOn(Client.prototype, "query");
        const page = await teacher.standards.coverage({ sectionId: geometry });
        const sent = spy.mock.calls.length;
        spy.mockRestore();
        return { page, sent };
      };
      // The first call fills the caches.
      await queries();
      const small = await queries();
      const t = index.schoolSchema;
      const schoolId = (await db().select().from(t.school))[0]!.id;
      const big = Array.from({ length: 5000 }, (_, i) => `big-${String(i).padStart(4, "0")}`);
      await db().insert(t.standardSet).values({
        id: "big",
        schoolId,
        title: "Math, big",
        source: "csv",
        importedAt: "2026-12-01T09:00:00Z",
      });
      const rows = big.map((id, position) => ({
        id,
        schoolId,
        setId: "big",
        sourceId: id,
        text: id,
        grades: [],
        position,
      }));
      for (let i = 0; i < rows.length; i += 1000)
        await db()
          .insert(t.standard)
          .values(rows.slice(i, i + 1000));
      const large = await queries();
      // A new connection sends a few of its own; a query for each standard would add thousands.
      expect(large.sent).toBeLessThan(small.sent + 10);
      expect(large.page.standards).toHaveLength(COVERAGE_PAGE);
      expect(large.page.counts.notCovered).toBe(small.page.counts.notCovered + big.length);
      // The last page follows on, in the sets' order.
      const total = Object.values(large.page.counts).reduce((sum, n) => sum + n, 0);
      const last = await teacher.standards.coverage({ sectionId: geometry, offset: total - 1 });
      expect(last.standards).toHaveLength(1);
      expect(last.counts).toEqual(large.page.counts);
      expect(
        (await teacher.standards.coverage({ sectionId: geometry, offset: total })).standards,
      ).toEqual([]);
      await db().delete(t.standard).where(eq(t.standard.setId, "big"));
      await db().delete(t.standardSet).where(eq(t.standardSet.id, "big"));
    });
  });
});
