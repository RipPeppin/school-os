// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). An older unit or assignment editor can't
// save over newer changes unasked (issue 739).
import {
  changedVersion,
  type AssignmentDraft,
  SectionId,
  type UnitDraft,
} from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

describePostgres("saves from an older editor on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let clock: typeof import("./clock.ts");
  let versions: typeof import("./versions.ts");
  const dbs = suiteDatabases("versions");
  const dbUrl = dbs.url;

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbUrl("control");
    clock = await import("./clock.ts");
    clock.setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    ({ app } = await import("./app.ts"));
    versions = await import("./versions.ts");
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbUrl("a") });
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = serverAs(() => app);
  // The two people who may change this class's work, and its student.
  const teacher = as(DEMO.teacher);
  const principal = as(DEMO.principal);
  const student = as("student-demo-10");
  const sectionId = SectionId.parse("section-49");

  /** "saved", or the version a refusal names, or the refusal's code. */
  const outcome = (save: Promise<unknown>) =>
    save.then(
      () => "saved",
      (error: unknown) =>
        changedVersion(error) ??
        (typeof error === "object" && error && "code" in error ? error.code : error),
    );

  /**
   * Runs `save` while another transaction has changed the record and not committed yet, then commits:
   * the save has to wait for the row, not decide on what it held before.
   */
  async function whileChanging(
    change: (tx: import("./db/index.ts").SchoolDb) => Promise<unknown>,
    save: () => Promise<unknown>,
  ) {
    const db = index.schoolDb(dbUrl("a"));
    let result: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      await change(tx);
      result = outcome(save());
      for (let i = 0; ; i++) {
        const { rows } = await db.execute(
          sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
        );
        if (rows.length) break;
        if (i > 200) throw new Error("the save never waited for the row");
        await new Promise((r) => setTimeout(r, 25));
      }
    });
    return result;
  }

  const page = (text: string) => ({
    kind: "page" as const,
    title: text,
    body: {
      type: "doc" as const,
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    },
  });

  async function newUnit(over: Partial<UnitDraft> = {}) {
    const draft = { sectionId, title: "Angles", hidden: false, items: [page("A")], ...over };
    const { id } = await teacher.units.save(draft);
    const stored = async () => (await teacher.units.list({ sectionId })).find((u) => u.id === id)!;
    const opened = await stored();
    return { form: { ...draft, id, version: opened.version }, id, stored };
  }

  it("refuses an older unit editor, and names the version now stored", async () => {
    const { form, id, stored } = await newUnit();
    const { version: _v, ...unversioned } = form;
    for (const change of [
      { title: "Lines" },
      { hidden: true },
      { items: [page("A"), page("B")] },
    ]) {
      await principal.units.save({ ...unversioned, ...change });
      const now = await stored();
      expect(await outcome(teacher.units.save({ ...form, title: "Mine" }))).toBe(now.version);
      expect(await stored()).toEqual(now);
    }
    // Moving a unit loses nothing, so it refuses nothing.
    const { version } = await stored();
    await principal.units.move({ id, direction: "up" });
    expect(await outcome(teacher.units.save({ ...form, title: "Mine", version }))).toBe("saved");
    // The version named in the refusal saves over that version, and over no later one.
    const mine = { ...form, title: "Mine again", hidden: true };
    await principal.units.save({ ...unversioned, title: "Theirs" });
    const told = String(await outcome(teacher.units.save(mine)));
    await principal.units.save({ ...unversioned, title: "Third" });
    expect(await outcome(teacher.units.save({ ...mine, version: told }))).toBe(
      (await stored()).version,
    );
    expect((await stored()).title).toBe("Third");
    expect(await outcome(teacher.units.save({ ...mine, version: (await stored()).version }))).toBe(
      "saved",
    );
    expect(await stored()).toMatchObject({ title: "Mine again", hidden: true });
    await teacher.units.delete({ id });
    expect(await outcome(teacher.units.save(form))).toBe("NOT_FOUND");
  });

  it("takes a unit sent again after a lost reply, whatever the order of its keys", async () => {
    const { form, id, stored } = await newUnit();
    const { body, title, kind } = page("Typed");
    const sent = { ...form, hidden: true, items: [{ body, title, kind }] };
    await teacher.units.save(sent);
    expect(await outcome(teacher.units.save(sent))).toBe("saved");
    expect((await stored()).items).toEqual([page("Typed")]);
    // Nothing changed, so an editor opened between the two is not refused.
    expect((await stored()).version).toBe("1");
    // Only for what is stored: the same words in a unit someone has since shown are not equal.
    await principal.units.save({ ...sent, version: undefined, hidden: false });
    expect(await outcome(teacher.units.save(sent))).toBe((await stored()).version);
    await teacher.units.delete({ id });
  });

  it("keeps a unit hidden when an older editor's save crosses the save that hid it", async () => {
    const { form, id, stored } = await newUnit();
    const t = index.schoolSchema;
    const result = await whileChanging(
      (tx) => tx.update(t.unit).set({ hidden: true }).where(eq(t.unit.id, id)),
      () => teacher.units.save({ ...form, title: "Typo fixed" }),
    );
    expect(result).toBe((await stored()).version);
    expect(await stored()).toMatchObject({ title: "Angles", hidden: true });
    expect((await student.units.list({ sectionId })).map((u) => u.id)).not.toContain(id);

    // Many at once from one version: one is saved, the others are told.
    const { version } = await stored();
    const all = await Promise.all(
      ["one", "two", "three", "four"].map((title, i) =>
        outcome((i % 2 ? teacher : principal).units.save({ ...form, title, version })),
      ),
    );
    expect(all.filter((r) => r === "saved")).toHaveLength(1);
    expect(new Set(all)).toEqual(new Set(["saved", (await stored()).version]));
    await teacher.units.delete({ id });
  });

  it("refuses a save sent again after the unit was hidden again, though its contents came back", async () => {
    const { form, id, stored } = await newUnit({ hidden: true });
    const { version: _v, ...unversioned } = form;
    const shown = async () => (await student.units.list({ sectionId })).some((u) => u.id === id);
    // It lands and its reply is lost; the principal hides the unit; the teacher saves again.
    const show = { ...form, hidden: false };
    await teacher.units.save(show);
    expect(await shown()).toBe(true);
    await principal.units.save({ ...unversioned, hidden: true });
    const told = String(await outcome(teacher.units.save(show)));
    expect(told).toBe((await stored()).version);
    expect(await shown()).toBe(false);
    // The same after "save mine".
    const mine = { ...show, version: told };
    expect(await outcome(teacher.units.save(mine))).toBe("saved");
    await principal.units.save({ ...unversioned, hidden: true });
    expect(await outcome(teacher.units.save(mine))).toBe((await stored()).version);
    expect(await shown()).toBe(false);
    await teacher.units.delete({ id });
  });

  it("has the database raise the revision for exactly the columns each form saves", async () => {
    const { rows } = await index
      .schoolDb(dbUrl("a"))
      .execute<{ name: string; definition: string }>(
        sql`select tgname as name, pg_get_triggerdef(oid) as definition from pg_trigger where tgname in ('unit_revision', 'line_item_revision')`,
      );
    const watched = (name: string, row: "old" | "new") =>
      [
        ...(rows.find((r) => r.name === name)?.definition ?? "").matchAll(
          new RegExp(`\\b${row}\\.(\\w+)`, "gi"),
        ),
      ].map((m) => m[1]);
    for (const [name, form] of [
      ["unit_revision", versions.unitForm],
      ["line_item_revision", versions.lineItemForm],
    ] as const)
      for (const row of ["old", "new"] as const)
        expect([name, watched(name, row)]).toEqual([
          name,
          Object.values(form).map((column) => column.name),
        ]);
  });

  async function newWork(over: Partial<AssignmentDraft> = {}) {
    const { categories } = await teacher.assignments.list({ sectionId });
    const draft = {
      sectionId,
      categoryId: categories[0]!.id,
      title: "Proofs",
      kind: "homework" as const,
      description: "Page 12",
      dueAt: "2026-12-14T15:00:00",
      pointsPossible: 10,
      submission: "online" as const,
      attachments: [],
      assignedAt: null,
      ...over,
    };
    const id = (await teacher.assignments.save(draft)).lineItem.id;
    const stored = () => teacher.assignments.queue({ assignmentId: id });
    const { version } = await stored();
    return { form: { ...draft, id, version }, id, stored, categories };
  }
  const sees = async (id: string) =>
    (await outcome(student.assignments.get({ assignmentId: id }))) === "saved";

  it("refuses an older assignment form after a change to any field it saves", async () => {
    const { form, id, stored, categories } = await newWork();
    const { version: first, ...unversioned } = form;
    const changes: Partial<AssignmentDraft>[] = [
      { categoryId: categories[1]!.id },
      { title: "Theirs" },
      { kind: "classwork" },
      { description: "" },
      { dueAt: "2026-12-15T15:00:00" },
      { pointsPossible: 12.5 },
      { submission: "paper" },
      { attachments: [{ kind: "link", url: "https://example.org/a" }] },
      { assignedAt: "2026-12-11T00:00:00" },
    ];
    for (const change of changes) {
      await principal.assignments.save({ ...unversioned, ...change });
      const now = await stored();
      expect([change, now.version]).not.toEqual([change, first]);
      expect([change, await outcome(teacher.assignments.save({ ...form, title: "Mine" }))]).toEqual(
        [change, now.version],
      );
      expect((await stored()).assignment).toEqual(now.assignment);
    }
    // The last change scheduled it. Posting scores and one student's date are not the form's.
    expect(await sees(id)).toBe(false);
    const { version } = await stored();
    await principal.assignments.setPosted({ assignmentId: id, posted: true });
    await principal.assignments.setDueDate({
      assignmentId: id,
      studentId: "student-demo-10",
      dueAt: "2026-12-18T15:00:00",
    });
    expect((await stored()).version).toBe(version);
    // A rubric sets the points, which the form would put back.
    await principal.rubrics.save({
      assignmentId: id,
      criteria: [
        {
          title: "Reasons",
          levels: [
            { title: "Full", points: 7 },
            { title: "None", points: 0 },
          ],
        },
      ],
    });
    expect(await outcome(teacher.assignments.save({ ...form, version }))).toBe(
      (await stored()).version,
    );
    // An app from before versions saves as it did.
    expect(await outcome(teacher.assignments.save(unversioned))).toBe("saved");
    expect((await stored()).assignment.lineItem).toMatchObject({
      title: "Proofs",
      pointsPossible: 10,
    });
  });

  it("takes an assignment sent again after a lost reply, also when it was to show now", async () => {
    const { form, id, stored } = await newWork({ assignedAt: "2026-12-11T00:00:00" });
    expect(await sees(id)).toBe(false);
    // The server chooses the moment, so the second save has to land on the first one's.
    const sent = {
      ...form,
      assignedAt: null,
      attachments: [{ kind: "link" as const, url: "https://example.org/a" }],
    };
    await teacher.assignments.save(sent);
    const { assignment } = await stored();
    clock.setNow("2026-12-09T15:05:00Z");
    expect(await outcome(teacher.assignments.save(sent))).toBe("saved");
    clock.setNow(FAKE_SCHOOL_NOW);
    expect((await stored()).assignment).toEqual(assignment);
    // Sent again while the first save, a minute ago, is still running.
    const again = { ...sent, version: (await stored()).version, title: "Again" };
    const t = index.schoolSchema;
    await principal.assignments.save({ ...again, assignedAt: "2026-12-11T00:00:00" });
    const result = await whileChanging(
      (tx) =>
        tx
          .update(t.lineItem)
          .set({ assignedAt: "2026-12-09T09:59:00" })
          .where(eq(t.lineItem.id, id)),
      () => teacher.assignments.save(again),
    );
    expect(result).toBe("saved");
    expect((await stored()).assignment.lineItem.assignedAt).toBe("2026-12-09T09:59:00");
    // Scheduled again since: the older form would show it.
    await principal.assignments.save({
      ...sent,
      version: undefined,
      assignedAt: "2026-12-12T00:00:00",
    });
    expect(await outcome(teacher.assignments.save(sent))).toBe((await stored()).version);
    expect(await sees(id)).toBe(false);
  });

  it("refuses a save sent again after the work was scheduled again, though its contents came back", async () => {
    const LATER = "2026-12-12T00:00:00";
    const { form, id, stored } = await newWork({ assignedAt: LATER });
    const { version: _v, ...unversioned } = form;
    const show = { ...form, assignedAt: null };
    await teacher.assignments.save(show);
    expect(await sees(id)).toBe(true);
    await principal.assignments.save(unversioned);
    const told = String(await outcome(teacher.assignments.save(show)));
    expect(told).toBe((await stored()).version);
    expect(await sees(id)).toBe(false);
    // The same after "save mine".
    const mine = { ...show, version: told };
    expect(await outcome(teacher.assignments.save(mine))).toBe("saved");
    await principal.assignments.save(unversioned);
    expect(await outcome(teacher.assignments.save(mine))).toBe((await stored()).version);
    expect(await sees(id)).toBe(false);
  });

  it("refuses nobody because a scheduled or due day passed", async () => {
    const scheduled = { assignedAt: "2026-12-10T00:00:00", dueAt: "2026-12-11T15:00:00" };
    const { form, id, stored } = await newWork(scheduled);
    clock.setNow("2026-12-14T15:00:00Z");
    expect((await stored()).version).toBe(form.version);
    // A form opened before the day, and one opened after it, which says "now".
    expect(await outcome(teacher.assignments.save({ ...form, title: "Older form" }))).toBe("saved");
    const { version } = await stored();
    expect(await outcome(teacher.assignments.save({ ...form, assignedAt: null, version }))).toBe(
      "saved",
    );
    expect((await stored()).assignment.lineItem.assignedAt).toBe(scheduled.assignedAt);
    clock.setNow(FAKE_SCHOOL_NOW);
    expect(id).toBe(form.id);
  });

  it("keeps an assignment scheduled when an older form's save crosses the save that scheduled it", async () => {
    const { form, id, stored } = await newWork();
    expect(await sees(id)).toBe(true);
    const t = index.schoolSchema;
    const result = await whileChanging(
      (tx) =>
        tx
          .update(t.lineItem)
          .set({ assignedAt: "2026-12-12T00:00:00" })
          .where(eq(t.lineItem.id, id)),
      () => teacher.assignments.save({ ...form, title: "Typo fixed" }),
    );
    expect(result).toBe((await stored()).version);
    expect((await stored()).assignment.lineItem.title).toBe("Proofs");
    expect(await sees(id)).toBe(false);
  });

  const standard = (n: number) => `standards-math-MA.912.GR.1.${n}`;
  const [a, b, c] = [standard(1), standard(2), standard(3)] as const;
  type Edit = { title?: string; standardIds?: string[] | undefined; version?: string | undefined };
  /** A unit or an assignment tagged with `a`, as an editor opened it. `edit` saves the whole form. */
  const tagged = {
    unit: async () => {
      const { form, stored } = await newUnit({ standardIds: [a] });
      const edit = (who: typeof teacher, over: Edit) =>
        outcome(who.units.save({ ...form, ...over }));
      return { edit, stored, title: async () => (await stored()).title };
    },
    assignment: async () => {
      const { form, stored } = await newWork({ standardIds: [a] });
      const edit = (who: typeof teacher, over: Edit) =>
        outcome(who.assignments.save({ ...form, ...over }));
      return { edit, stored, title: async () => (await stored()).assignment.lineItem.title };
    },
  };

  it.each(["unit", "assignment"] as const)(
    "keeps two editors of one %s from dropping each other's standards, in both orders",
    async (kind) => {
      const { edit, stored, title } = await tagged[kind]();
      const tags = async () => (await stored()).standards.map((s) => s.id);
      const first = Number((await stored()).version);
      // The same standards, in any order and twice, change nothing.
      expect(await edit(teacher, { standardIds: [a, a] })).toBe("saved");
      expect((await stored()).version).toBe(String(first));
      // Only the standards change: one more version, however many were ticked and unticked.
      const retagged = { standardIds: [c, b] };
      expect(await edit(principal, retagged)).toBe("saved");
      expect((await stored()).version).toBe(String(first + 1));
      // Sent again after a lost reply, or in another order, it is the same save.
      expect(await edit(principal, retagged)).toBe("saved");
      expect(await edit(principal, { standardIds: [b, c] })).toBe("saved");
      expect((await stored()).version).toBe(String(first + 1));
      // The older editor changed the title, or other standards: refused, and nothing lands.
      for (const over of [{ title: "Mine" }, { standardIds: [a, b] }])
        expect(await edit(teacher, over)).toBe(String(first + 1));
      expect(await tags()).toEqual([b, c]);

      // The other order: the title changes first, then the older editor changes only standards.
      const { version } = await stored();
      expect(await edit(principal, { title: "Theirs", standardIds: [b, c], version })).toBe(
        "saved",
      );
      const told = (await stored()).version;
      expect(await edit(teacher, { standardIds: [a, b, c], version })).toBe(told);
      expect([await title(), await tags()]).toEqual(["Theirs", [b, c]]);
      // Told and choosing their own, they get exactly their list.
      expect(await edit(teacher, { standardIds: [a], version: told })).toBe("saved");
      expect(await tags()).toEqual([a]);

      // An app that doesn't know about standards leaves them alone, with a version or without.
      const old = { title: "Old app", standardIds: undefined };
      const now = (await stored()).version;
      expect(await edit(teacher, { ...old, version: now })).toBe("saved");
      expect(await edit(teacher, { ...old, version: now })).toBe("saved");
      expect(await edit(teacher, { ...old, version: undefined })).toBe("saved");
      expect(await tags()).toEqual([a]);
      // Listing them without a version would replace whatever is there unasked.
      expect(await edit(teacher, { standardIds: [], version: undefined })).toBe("BAD_REQUEST");
      expect(await tags()).toEqual([a]);
    },
  );

  it("gives versions to the class's staff only, also in a refusal", async () => {
    const { id } = await newUnit();
    for (const who of ["student-demo-10", DEMO.parent]) {
      const shown = await as(who).units.list({ sectionId });
      expect(shown.map((u) => u.id)).toContain(id);
      expect(shown.some((u) => "version" in u || "revision" in u)).toBe(false);
    }
    expect((await as(DEMO.office).units.list({ sectionId })).every((u) => u.version)).toBe(true);
    const work = await newWork();
    expect(JSON.stringify(await student.assignments.get({ assignmentId: work.id }))).not.toMatch(
      /"(version|revision)"/,
    );
    // Another class's teacher names their own class with this one's records.
    const other = as("staff-homeroom-2");
    const [own] = await other.core.sections({});
    if (!own) throw new Error("no class");
    const { categories } = await other.assignments.list({ sectionId: own.id });
    const theirs = { sectionId: own.id, version: "guess", standardIds: ["guess"] };
    expect(
      await outcome(
        other.assignments.save({ ...work.form, ...theirs, categoryId: categories[0]!.id }),
      ),
    ).toBe("NOT_FOUND");
    expect(
      await outcome(other.units.save({ id, title: "x", hidden: false, items: [], ...theirs })),
    ).toBe("FORBIDDEN");
    await teacher.units.delete({ id });
  });
});
