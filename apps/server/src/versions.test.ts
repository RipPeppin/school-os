// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). An older unit or assignment editor can't
// save over newer changes unasked (issue 739).
import {
  changedVersion,
  type AssignmentDraft,
  PersonId,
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
    // The answer says the version it made, for a form that stays open.
    expect((await teacher.assignments.save(show)).version).toBe((await stored()).version);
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

  const office = as(DEMO.office);
  const question = (prompt: string, points = 5) =>
    ({ kind: "trueFalse", id: "q1", prompt, points, correct: true }) as const;
  const criteria = (title: string) => [
    {
      title,
      levels: [
        { title: "Full", points: 7 },
        { title: "None", points: 0 },
      ],
    },
  ];

  it("refuses an older quiz builder, and takes a repeat, save mine and an app without versions", async () => {
    const { id: assignmentId } = await newWork({ submission: "quiz" });
    const draft = { assignmentId, questions: [question("Is 2 even?")], attempts: 2 };
    // Two first saves at once, with no quiz to lock yet: one is told.
    const first = await Promise.all(
      [teacher, principal].map((who, i) =>
        outcome(who.quizzes.save({ ...draft, questions: [question(`First ${i}`)], version: "" })),
      ),
    );
    expect(first.filter((r) => r === "saved")).toHaveLength(1);
    const opened = (await teacher.quizzes.get({ assignmentId }))!;
    expect(first).toContain(opened.version);
    expect(await office.quizzes.get({ assignmentId })).not.toHaveProperty("version");

    const theirs = { ...draft, questions: [question("Theirs")] };
    await principal.quizzes.save(theirs);
    const mine = { ...draft, questions: [question("  Mine  ")], version: opened.version };
    const told = (await teacher.quizzes.get({ assignmentId }))!.version!;
    expect(await outcome(teacher.quizzes.save(mine))).toBe(told);
    expect((await teacher.quizzes.get({ assignmentId }))!.questions[0]!.prompt).toBe("Theirs");

    // A second change after the refusal is told again, and then saving mine lands.
    await principal.quizzes.save({ ...draft, questions: [question("Third")] });
    const third = String(await outcome(teacher.quizzes.save({ ...mine, version: told })));
    expect(third).not.toBe(told);
    expect(await outcome(teacher.quizzes.save({ ...mine, version: third }))).toBe("saved");
    // Sent again after a lost reply, untrimmed and without its defaults, it is the same save.
    expect(await outcome(teacher.quizzes.save(mine))).toBe("saved");
    const saved = await teacher.quizzes.save(mine);
    expect(saved.version).toBe((await teacher.quizzes.get({ assignmentId }))!.version);

    // The assignment's points and students' attempts are not the builder's.
    await teacher.assignments.setPosted({ assignmentId, posted: true });
    await student.quizzes.start({ assignmentId });
    await student.quizzes.submit({ assignmentId, answers: [{ kind: "trueFalse", value: true }] });
    expect((await teacher.quizzes.get({ assignmentId }))!.version).toBe(saved.version);
    expect(await outcome(teacher.quizzes.save(theirs))).toBe("saved");
  });

  it("refuses an older rubric builder, also after the rubric was removed", async () => {
    const { id: assignmentId } = await newWork();
    const stored = async () => (await teacher.rubrics.get({ assignmentId })).rubric;
    const save = (who: typeof teacher, title: string | null, version?: string) =>
      outcome(
        who.rubrics.save({
          assignmentId,
          criteria: title === null ? [] : criteria(title),
          version,
        }),
      );
    const first = await Promise.all([save(teacher, "Mine", ""), save(principal, "Theirs", "")]);
    expect(first.filter((r) => r === "saved")).toHaveLength(1);
    const opened = (await stored())!.version!;
    expect(first).toContain(opened);
    expect((await office.rubrics.get({ assignmentId })).rubric).not.toHaveProperty("version");

    await save(principal, "Changed");
    const told = (await stored())!.version!;
    expect(await save(teacher, "Older", opened)).toBe(told);
    expect(await save(teacher, null, opened)).toBe(told);
    expect((await stored())!.criteria[0]!.title).toBe("Changed");
    expect(await save(teacher, "Older", told)).toBe("saved");
    expect(await save(teacher, " Older ", told)).toBe("saved");

    // Removed meanwhile: the older builder is told, and may put it back.
    const { version } = (await stored())!;
    await save(principal, null);
    expect(await save(teacher, "Again", version)).toBe("");
    expect(await stored()).toBeNull();
    // Removing what is already removed is no loss.
    expect(await save(teacher, null, version)).toBe("saved");
    expect(await save(teacher, "Again", "")).toBe("saved");
    expect(await save(teacher, "Old app")).toBe("saved");
  });

  it("refuses an older lunch week editor, and not because someone ordered", async () => {
    const startsOn = "2027-03-01";
    const meal = (name: string) => ({
      date: startsOn,
      name,
      caterer: "Cafe",
      priceCents: 500,
    });
    const week = { startsOn, deadline: "2027-02-26T12:00", options: [meal("Soup")] };
    const stored = async () =>
      (await office.lunch.menus()).weeks.find((w) => w.startsOn === startsOn)!;
    // Two offices add the week at once, with no row to lock yet.
    const first = await Promise.all(
      ["Soup", "Rice"].map((name) =>
        outcome(office.lunch.saveWeek({ ...week, options: [meal(name)], version: "" })),
      ),
    );
    expect(first.filter((r) => r === "saved")).toHaveLength(1);
    const opened = await stored();
    expect(first).toContain(opened.version);
    for (const who of [teacher, as(DEMO.parent)])
      expect((await who.lunch.menus()).weeks.filter((w) => w.version !== undefined)).toEqual([]);

    await teacher.lunch.order({
      personId: DEMO.teacher,
      date: startsOn,
      optionId: opened.options[0]!.id,
    });
    expect((await stored()).version).toBe(opened.version);

    const added = [...opened.options, meal("Salad")];
    await office.lunch.saveWeek({ ...opened, options: added, version: opened.version });
    const theirs = await stored();
    const mine = { ...opened, deadline: "2027-02-25T12:00" };
    expect(await outcome(office.lunch.saveWeek(mine))).toBe(theirs.version);
    // Its new meal was sent without an ID: sent again it is the same save, and keeps its ID.
    expect(
      await outcome(
        office.lunch.saveWeek({ ...opened, options: [meal("Salad"), ...opened.options] }),
      ),
    ).toBe("saved");
    expect(await stored()).toEqual(theirs);
    // Save mine goes over the version named, unless it drops a meal someone ordered.
    expect(await outcome(office.lunch.saveWeek({ ...mine, version: theirs.version }))).toBe(
      "saved",
    );
    const now = await stored();
    expect(
      await outcome(
        office.lunch.saveWeek({ ...now, options: [meal("Other")], version: now.version }),
      ),
    ).toBe("CONFLICT");
    expect(await outcome(office.lunch.saveWeek(week))).toBe("CONFLICT");
    const { version: _v, ...old } = now;
    expect(await outcome(office.lunch.saveWeek(old))).toBe("saved");
  });

  it("adds again a meal someone removed, when mine is saved over that", async () => {
    const meal = (date: string, name: string) => ({ date, name, caterer: "Cafe", priceCents: 500 });
    const make = async (startsOn: string) => {
      const options = [meal(startsOn, "Soup"), meal(startsOn, "Rice")];
      await office.lunch.saveWeek({ startsOn, deadline: `${startsOn}T07:00`, options });
      return (await office.lunch.menus()).weeks.find((w) => w.startsOn === startsOn)!;
    };
    const opened = await make("2027-03-08");
    const elsewhere = await make("2027-03-15");
    const soup = opened.options.find((o) => o.name === "Soup")!;
    const without = opened.options.filter((o) => o.id !== soup.id);
    const theirs = await office.lunch.saveWeek({ ...opened, options: without });
    const mine = { ...opened, deadline: "2027-03-01T12:00" };
    expect(await outcome(office.lunch.saveWeek(mine))).toBe(theirs.version);

    // Another week's meal, one meal twice, and a removed meal from an app without versions.
    for (const options of [
      [...mine.options, elsewhere.options[0]!],
      [soup, soup],
    ])
      expect(
        await outcome(office.lunch.saveWeek({ ...mine, options, version: theirs.version })),
      ).toBe("BAD_REQUEST");
    expect(await outcome(office.lunch.saveWeek({ ...mine, version: undefined }))).toBe(
      "BAD_REQUEST",
    );

    const saved = await office.lunch.saveWeek({ ...mine, version: theirs.version });
    const added = saved.options.find((o) => o.name === "Soup")!;
    expect(added.id).not.toBe(soup.id);
    expect(saved.options).toHaveLength(2);
  });

  it("refuses a closed quarter before saying what changed in it, and gives no version", async () => {
    const quizWork = (await newWork({ submission: "quiz" })).id;
    const quiz = { assignmentId: quizWork, questions: [question("Is 2 even?")], attempts: 1 };
    const { version: quizVersion } = await teacher.quizzes.save(quiz);
    await teacher.quizzes.save({ ...quiz, attempts: 2 });
    const { id: assignmentId, form } = await newWork();
    const rubric = { assignmentId, criteria: criteria("First") };
    const { version: rubricVersion } = (await teacher.rubrics.save(rubric))!;
    await teacher.rubrics.save({ ...rubric, criteria: criteria("Second") });
    await teacher.assignments.save({ ...form, title: "Renamed", version: undefined });

    clock.setNow("2027-02-15T16:00:00Z");
    try {
      expect(
        await outcome(teacher.quizzes.save({ ...quiz, attempts: 3, version: quizVersion })),
      ).toBe("FORBIDDEN");
      expect(
        await outcome(
          teacher.rubrics.save({
            ...rubric,
            criteria: criteria("Third"),
            version: rubricVersion,
          }),
        ),
      ).toBe("FORBIDDEN");
      expect(await teacher.quizzes.get({ assignmentId: quizWork })).not.toHaveProperty("version");
      expect((await teacher.rubrics.get({ assignmentId })).rubric).not.toHaveProperty("version");
      expect(await principal.quizzes.get({ assignmentId: quizWork })).toHaveProperty("version");
      // Points can't change in a closed quarter; the title still can, so that save hears of newer ones.
      expect(await outcome(teacher.assignments.save({ ...form, pointsPossible: 20 }))).toBe(
        "FORBIDDEN",
      );
      expect(await outcome(teacher.assignments.save({ ...form, title: "Mine" }))).not.toBe(
        "FORBIDDEN",
      );
    } finally {
      clock.setNow(FAKE_SCHOOL_NOW);
    }
  });

  it("refuses an older group editor, and not for the attendance switch", async () => {
    const form = {
      name: "Readers",
      kindId: "activity",
      ownerId: DEMO.teacher,
      staffIds: [],
      studentIds: ["student-demo-10", "student-demo-7"].map((id) => PersonId.parse(id)),
      schedule: { days: [3, 1], startsAt: 900, endsAt: 960 },
    };
    const { id } = await principal.groups.save(form);
    const stored = async () => (await principal.groups.get({ id })).groups[0]!;
    const opened = await stored();
    const mine = { ...form, id, version: opened.version };
    expect((await student.groups.list()).groups.filter((g) => g.version !== undefined)).toEqual([]);
    expect(await student.groups.list()).not.toHaveProperty("kindsVersion");

    // A called-off day is not part of what the editor saves, so it doesn't refuse a rename.
    const { date } = (await principal.groups.callOffChoices({ id })).meetings[0]!;
    await principal.groups.callOff({ id, changeId: "readers-off", date });
    expect((await stored()).version).toBe(opened.version);
    expect(await outcome(principal.groups.save({ ...mine, name: "Renamed" }))).toBe("saved");
    // Neither change undoes the other: new hours keep the day off, and putting it on keeps them.
    const later = { days: [3, 1], startsAt: 930, endsAt: 990 };
    const off = (await stored()).version;
    await principal.groups.save({ ...form, id, schedule: later, version: off });
    expect((await stored()).calledOff.map((day) => day.date)).toEqual([date]);
    const hours = (await stored()).version;
    await principal.groups.putBack({ id, changeId: "readers-off" });
    const back = await stored();
    expect([back.calledOff, back.schedule, back.version]).toEqual([[], later, hours]);
    expect(await outcome(principal.groups.save({ ...mine, version: hours }))).toBe("saved");

    await principal.groups.allowAttendance({ allowed: true });
    await principal.groups.setAttendance({ id, on: true });
    expect((await stored()).version).toBe(opened.version);

    await principal.groups.save({ ...form, id, name: "Theirs" });
    const told = (await stored()).version;
    expect(await outcome(principal.groups.save({ ...mine, name: "Mine" }))).toBe(told);
    expect((await stored()).name).toBe("Theirs");
    expect(await outcome(principal.groups.save({ ...mine, name: "Mine", version: told }))).toBe(
      "saved",
    );
    // Sent again, with its lists in another order, it is the same save.
    const again = {
      ...mine,
      name: " Mine ",
      studentIds: mine.studentIds.toReversed(),
      schedule: { days: [1, 3], startsAt: 900, endsAt: 960 },
    };
    expect(await outcome(principal.groups.save(again))).toBe("saved");
    expect(await outcome(principal.groups.save({ ...form, id, name: "Old app" }))).toBe("saved");
    await principal.groups.delete({ id });
    expect(await outcome(principal.groups.save(mine))).toBe("NOT_FOUND");
  });

  it("keeps a rename and a student change from getting in each other's way", async () => {
    const form = {
      name: "Chess",
      kindId: "activity",
      ownerId: DEMO.teacher,
      staffIds: [],
      schedule: null,
    };
    const made = { ...form, newId: "a-new-chess-group" };
    const { id } = await principal.groups.save(made);
    // A new group sent again after a lost answer: neither refused nor made twice.
    expect(await outcome(principal.groups.save(made))).toBe("saved");
    const named = (await principal.groups.list()).groups.filter((g) => g.name === "Chess");
    expect(named.map((g) => g.id)).toEqual([id]);

    const { version } = named[0]!;
    const added = PersonId.parse("student-demo-7");
    await principal.groups.changeStudents({
      id,
      changeId: "add-one-student",
      add: [added],
      remove: [],
    });
    // A caller that still sends the students would take that one out, so it is told.
    const now = (await principal.groups.get({ id })).groups[0]!.version;
    expect(
      await outcome(principal.groups.save({ ...form, id, name: "Old", studentIds: [], version })),
    ).toBe(now);
    // The editor sends none: its rename goes through and the student stays.
    await principal.groups.save({ ...form, id, name: "Chess club", version });
    const { name, studentIds } = (await principal.groups.get({ id })).groups[0]!;
    expect([name, studentIds]).toEqual(["Chess club", [added]]);
  });

  it("refuses an older list of group kinds", async () => {
    const { kinds, kindsVersion: opened } = await principal.groups.list();
    const renamed = (name: string) => kinds.map((k, i) => (i === 0 ? { ...k, name } : k));
    const theirs = await principal.groups.saveKinds({ kinds: renamed("Theirs") });
    const save = (name: string, version?: string) =>
      outcome(principal.groups.saveKinds({ kinds: renamed(name), version }));
    expect(await save("Mine", opened)).toBe(theirs.version);
    // Two over one version at once: one lands.
    const both = await Promise.all([save("One", theirs.version), save("Two", theirs.version)]);
    expect(both.filter((r) => r === "saved")).toHaveLength(1);
    const { kindsVersion: now, kinds: stored } = await principal.groups.list();
    expect(both).toContain(now);
    expect(await save(stored[0]!.name, opened)).toBe("saved");
    expect(await save("Mine", now)).toBe("saved");
    expect(await save("Old app")).toBe("saved");
  });

  it("refuses an older announcement edit, and gives the version only to who may edit", async () => {
    const audience = { scope: "section" as const, sectionId };
    const { id } = await teacher.announcements.create({ audience, title: "Trip", body: "Friday" });
    const seenBy = async (who: typeof teacher) =>
      (await who.announcements.list({ announcementId: id }))[0]!;
    expect((await seenBy(student)).version).toBeUndefined();
    const opened = String((await seenBy(teacher)).version);
    const mine = { id, title: "Trip", body: "Mine", version: opened };

    await principal.announcements.update({ id, title: "Trip", body: "Theirs", urgent: true });
    const told = String((await seenBy(teacher)).version);
    expect(await outcome(teacher.announcements.update(mine))).toBe(told);
    expect(await seenBy(teacher)).toMatchObject({ body: "Theirs", urgent: true });
    // Who may not edit is told nothing of the version.
    expect(await outcome(student.announcements.update(mine))).toBe("FORBIDDEN");
    // The urgent mark was taken off meanwhile: the person is asked, not refused outright.
    expect(await outcome(teacher.announcements.update({ ...mine, urgent: true }))).toBe(told);
    expect(await outcome(teacher.announcements.update({ ...mine, version: told }))).toBe("saved");
    // Sent again after a lost reply, and from a client that sends no version.
    expect(await outcome(teacher.announcements.update({ ...mine, title: " Trip " }))).toBe("saved");
    expect(await outcome(teacher.announcements.update({ id, title: "Old", body: "app" }))).toBe(
      "saved",
    );

    const t = index.schoolSchema.announcement;
    expect(
      await whileChanging(
        (tx) => tx.update(t).set({ body: "Changing" }).where(eq(t.id, id)),
        () => teacher.announcements.update({ ...mine, version: opened }),
      ),
    ).not.toBe("saved");
    await teacher.announcements.delete({ id });
    expect(await outcome(teacher.announcements.update(mine))).toBe("NOT_FOUND");
  });

  it("refuses an older staff group editor, and no version for who may not change it", async () => {
    const form = {
      name: "Hall duty",
      members: {
        kind: "people" as const,
        personIds: [DEMO.office, DEMO.teacher].map((id) => PersonId.parse(id)),
      },
      roles: [],
    };
    const { id } = await principal.core.saveGroup(form);
    const stored = async () =>
      (await principal.core.permissions()).groups.find((g) => g.id === id)!;
    const opened = String((await stored()).version);
    const mine = { ...form, id, name: "Mine", version: opened };

    await principal.core.saveGroup({ ...form, id, members: { kind: "teachers" } });
    const told = String((await stored()).version);
    expect(await outcome(principal.core.saveGroup(mine))).toBe(told);
    expect((await stored()).members).toEqual({ kind: "teachers" });
    expect(await outcome(principal.core.saveGroup({ ...mine, version: told }))).toBe("saved");
    // Sent again with the people in another order, and from a client that sends no version.
    const members = { kind: "people" as const, personIds: form.members.personIds.toReversed() };
    expect(await outcome(principal.core.saveGroup({ ...mine, members }))).toBe("saved");
    expect(await outcome(principal.core.saveGroup({ ...form, id }))).toBe("saved");

    // Someone who manages roles may not change a group they are in, so gets no version for it.
    const role = await principal.core.saveRole({
      name: "Role keeper",
      abilities: ["manageRoles"],
      confirmed: true,
    });
    await principal.core.giveRole({
      roleId: role.id,
      personId: PersonId.parse(DEMO.office),
      scope: { kind: "school" },
    });
    const theirs = (await as(DEMO.office).core.permissions()).groups.find((g) => g.id === id)!;
    expect(theirs.version).toBeUndefined();
    expect(await outcome(as(DEMO.office).core.saveGroup(mine))).toBe("FORBIDDEN");
    // Forbidden for what it sends, so never told it changed, however old its version.
    await principal.core.saveGroup({ ...form, id, members: { kind: "teachers" } });
    expect(await outcome(as(DEMO.office).core.saveGroup(mine))).toBe("FORBIDDEN");
    await principal.core.deleteGroup({ groupId: id });
    expect(await outcome(principal.core.saveGroup(mine))).toBe("NOT_FOUND");
  });

  it("keeps who read a staff notice when an older edit is refused", async () => {
    const notice = { title: "Keys", body: "Return them" };
    const audience = { scope: "staff" as const };
    const { id } = await principal.announcements.create({ audience, ...notice });
    const { version } = (await principal.announcements.list({ announcementId: id }))[0]!;
    await principal.announcements.update({ id, ...notice, body: "By Friday" });
    await teacher.announcements.markRead({ id });
    const before = await principal.announcements.readers({ id });
    expect(before.read.map((p) => p.id)).toContain(DEMO.teacher);
    expect(await outcome(principal.announcements.update({ id, ...notice, version }))).not.toBe(
      "saved",
    );
    expect(await principal.announcements.readers({ id })).toEqual(before);
  });
});
