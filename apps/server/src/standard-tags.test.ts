// Curriculum standards on units and assignments (issue 607). Matching subjects runs anywhere; the rest needs
// PostgreSQL.
import { ORPCError } from "@orpc/client";
import { type SectionId, STANDARDS_PAGE } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
  const saveUnit = (over: Partial<Parameters<typeof teacher.units.save>[0]> = {}) =>
    teacher.units.save({ sectionId: geometry, title: "Tagged", hidden: false, items: [], ...over });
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

  it("lets only whoever edits the class's work see the choices or change tags", async () => {
    for (const who of [DEMO.office, DEMO.billing, DEMO.parent, "student-demo-10", "staff-science"])
      expect([who, await code(as(who).standards.choices({ sectionId: geometry }))]).toEqual([
        who,
        "FORBIDDEN",
      ]);
    const unit = await saveUnit({ standards: { add: [lines], remove: [] } });
    const change = {
      id: unit.id,
      sectionId: geometry,
      title: "x",
      hidden: false,
      items: [],
      standards: { add: [], remove: [lines] },
    };
    for (const who of [DEMO.office, DEMO.parent, "student-demo-10", "staff-science"])
      expect(await code(as(who).units.save(change))).toBe("FORBIDDEN");
    expect(await unitTags(unit.id)).toEqual([lines]);
    await teacher.units.delete({ id: unit.id });
  });

  it("shows a unit's standards to its students and parents, and a hidden unit's to neither", async () => {
    const unit = await saveUnit({ standards: { add: [triangles, lines, lines], remove: [] } });
    for (const who of [student, parent, teacher])
      expect(await unitTags(unit.id, who)).toEqual([lines, triangles]);
    await saveUnit({ id: unit.id, hidden: true });
    expect(await unitTags(unit.id, student)).toBeUndefined();
    expect(await unitTags(unit.id, parent)).toBeUndefined();
    // Saving without `standards` left them alone. Deleting the unit takes its tags.
    expect(await unitTags(unit.id)).toEqual([lines, triangles]);
    await teacher.units.delete({ id: unit.id });
    const { standardTag } = index.schoolSchema;
    expect(await db().select().from(standardTag).where(eq(standardTag.unitId, unit.id))).toEqual(
      [],
    );
  });

  it("keeps what someone else tagged when an old tab saves, and a save sent twice changes nothing", async () => {
    const unit = await saveUnit({ standards: { add: [lines, congruence], remove: [] } });
    // Two tabs open with those two: one swaps a standard, then the other unticks the first.
    await saveUnit({ id: unit.id, standards: { add: [triangles], remove: [congruence] } });
    const stale = { id: unit.id, standards: { add: [], remove: [lines] } };
    await saveUnit(stale);
    expect(await unitTags(unit.id)).toEqual([triangles]);
    await saveUnit(stale);
    await saveUnit({ id: unit.id, standards: { add: [triangles], remove: [congruence] } });
    expect(await unitTags(unit.id)).toEqual([triangles]);
    // At the same moment, too.
    await Promise.all(
      [lines, congruence, lines].map((id) =>
        saveUnit({ id: unit.id, standards: { add: [id], remove: [] } }),
      ),
    );
    expect(await unitTags(unit.id)).toEqual([lines, congruence, triangles]);
    await teacher.units.delete({ id: unit.id });
  });

  it("refuses a standard that can't be picked, says which, and saves nothing", async () => {
    const unit = await saveUnit({ standards: { add: [lines], remove: [] } });
    await retire(triangles, true);
    const wrong = [
      triangles, // retired
      "standards-islamic-IS.5.A.1", // its set is off
      "standards-math-MA.912.GR.1", // a heading
      "standards-math-none", // not there
    ];
    for (const id of wrong)
      expect(
        await refused(
          saveUnit({ id: unit.id, title: "No", standards: { add: [congruence, id], remove: [] } }),
        ),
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
    const unit = await saveUnit({ standards: { add: [lines, triangles], remove: [] } });
    await retire(triangles, true);
    await setRow("standards-math", false);
    // An editor that ticks one already there, from a tab that didn't know, is not refused.
    await saveUnit({ id: unit.id, standards: { add: [lines, triangles], remove: [] } });
    const shown = (await student.units.list({ sectionId: geometry })).find((u) => u.id === unit.id);
    expect(shown?.standards.map((s) => [s.id, s.retired, s.pickable])).toEqual([
      [lines, false, false],
      [triangles, true, false],
    ]);
    // Nothing is on: nothing to pick.
    expect(await teacher.standards.choices({ sectionId: geometry })).toMatchObject({ total: 0 });
    await saveUnit({ id: unit.id, standards: { add: [], remove: [triangles] } });
    expect(await unitTags(unit.id)).toEqual([lines]);
    await setRow("standards-math", true);
    await retire(triangles, false);
    await teacher.units.delete({ id: unit.id });
  });

  it("starts new work in a unit with its own tags, which later changes to the unit leave alone", async () => {
    const unit = await saveUnit({ standards: { add: [lines, congruence], remove: [] } });
    const saved = await teacher.assignments.save(
      await work({ unitId: unit.id, standards: { add: [lines], remove: [] } }),
    );
    const id = saved.lineItem.id;
    const inUnit = (await student.units.list({ sectionId: geometry })).find(
      (u) => u.id === unit.id,
    );
    expect(inUnit?.items).toMatchObject([{ kind: "assignment", assignmentId: id }]);
    await saveUnit({
      id: unit.id,
      items: [{ kind: "assignment", assignmentId: id }],
      standards: { add: [triangles], remove: [lines] },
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
    // An edit without `standards` keeps them; only new work starts in a unit.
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

  it("changes only what an old editor sends, and refuses contents written over someone else's", async () => {
    const page = (title: string) => ({
      kind: "page" as const,
      title,
      body: { type: "doc" as const, content: [{ type: "paragraph" as const }] },
    });
    const unit = await saveUnit({ items: [page("Read this")] });
    const now = async (who = teacher) =>
      (await who.units.list({ sectionId: geometry })).find((u) => u.id === unit.id);
    const contents = async () => (await now())?.items.map((i) => ("title" in i ? i.title : i.kind));
    const edit = (over: Omit<Parameters<typeof teacher.units.save>[0], "id" | "sectionId">) =>
      teacher.units.save({ id: unit.id, sectionId: geometry, ...over });
    const opened = (await now())?.itemsVersion ?? "";
    expect((await now(student))?.itemsVersion).toBeNull();
    expect((await now(parent))?.itemsVersion).toBeNull();

    // Someone hides the unit and replaces its contents; an older editor then only ticks a standard.
    await edit({ hidden: true, items: [page("Answers")], itemsVersion: opened });
    await edit({ standards: { add: [lines], remove: [] } });
    expect(await now()).toMatchObject({
      title: "Tagged",
      hidden: true,
      standards: [{ id: lines }],
    });
    expect(await contents()).toEqual(["Answers"]);
    expect(await now(student)).toBeUndefined();
    // Each field on its own leaves the others.
    await edit({ title: "Renamed" });
    expect(await now()).toMatchObject({ title: "Renamed", hidden: true });
    expect(await contents()).toEqual(["Answers"]);

    // Contents changed in the old editor: refused with the version there is now, and nothing lands.
    const mine = { title: "Mine", items: [page("Mine")], itemsVersion: opened };
    const told = (await now())?.itemsVersion ?? "";
    expect(await refused(edit(mine))).toEqual({ reason: "unitChanged", version: told });
    expect((await now())?.title).toBe("Renamed");
    // A third change after that refuses the overwrite too; with the newest version it goes through.
    await edit({ items: [page("Third")], itemsVersion: told });
    const newest = (await now())?.itemsVersion ?? "";
    expect(await refused(edit({ ...mine, itemsVersion: told }))).toEqual({
      reason: "unitChanged",
      version: newest,
    });
    await edit({ ...mine, itemsVersion: newest });
    expect(await contents()).toEqual(["Mine"]);

    // Its reply was lost and it is sent again: it landed already, so it succeeds and changes nothing.
    await edit({ ...mine, itemsVersion: newest });
    expect(await contents()).toEqual(["Mine"]);

    // Two at the same moment from one version: one wins, the other is told.
    const { itemsVersion } = (await now()) ?? {};
    const both = await Promise.all(
      ["One", "Two"].map((title) =>
        code(edit({ items: [page(title)], itemsVersion: itemsVersion ?? "" })),
      ),
    );
    expect(new Set(both)).toEqual(new Set(["BAD_REQUEST", "ok"]));

    // An app from before the version sends everything, and still saves.
    await saveUnit({ id: unit.id, items: [page("Old app")] });
    expect(await now()).toMatchObject({ title: "Tagged", hidden: false });
    expect(await contents()).toEqual(["Old app"]);
    await teacher.units.delete({ id: unit.id });
    expect(await code(edit({ title: "Gone" }))).toBe("NOT_FOUND");
    // A new unit can't go without a title.
    expect(await code(teacher.units.save({ sectionId: geometry, hidden: false }))).toBe(
      "BAD_REQUEST",
    );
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
    for (const over of [
      { unitId: other.id },
      { unitId: "gone" },
      { standards: { add: ["nope"], remove: [] } },
    ])
      expect(await code(teacher.assignments.save(await work(over)))).toBe(
        "unitId" in over ? "NOT_FOUND" : "BAD_REQUEST",
      );
    expect(await count()).toBe(before);
    await teacher.units.delete({ id: other.id });
  });

  it("puts the tags in the full export", async () => {
    const files = await as(DEMO.principal).exports.full({});
    expect(files["standard_tag.json"]).toContain(congruence);
  });
});
