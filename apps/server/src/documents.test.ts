import { PersonId } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

describePostgres("documents on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let setNow: typeof import("./clock.ts").setNow;
  const dbs = suiteDatabases("documents");

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    ({ setNow } = await import("./clock.ts"));
    setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    const appModule = await import("./app.ts");
    ({ app } = appModule);
    const { createNotifications } = await import("./notifications.ts");
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbs.url("a") });
    // Invites land in the inbox; nothing is delivered.
    appModule.setNotifications(
      createNotifications({
        schoolFor: async () => {
          throw new Error("not delivering in this test");
        },
        enqueue: async () => {},
        email: async () => {},
        signInLink: async () => "",
      }),
    );
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  beforeEach(() => setNow(FAKE_SCHOOL_NOW));

  const as = serverAs(() => app);
  it("keeps one current decision per guardian, child and revision, with private signed history", async () => {
    const teacher = as("staff-science").documents;
    const mother = as("guardian-32").documents;
    const father = as("guardian-33").documents;
    const db = index.schoolDb(dbs.url("a"));
    const { tripReply, notice } = index.schoolSchema;
    const sectionId = (await teacher.list()).sections.find((s) => s.name === "Science 7")!.id;
    const details = {
      title: "Museum trip",
      place: "Museum",
      date: "2026-12-14",
      leavesAt: "09:00",
      returnsAt: "15:00",
      answerBy: "2026-12-10",
      note: "Bring lunch.",
    };
    const { id } = await teacher.create({ sectionId, ...details, newId: crypto.randomUUID() });
    const slips = (await mother.list()).received.filter((s) => s.id === id);
    expect(slips).toHaveLength(2);
    const childId = slips[0]!.child.id;
    const input = { id, revision: 1, childId, allow: true, signature: "Test Guardian" };
    const status = async () =>
      (await teacher.list()).sent
        .find((s) => s.id === id)!
        .students.find((s) => s.student.id === childId)!.status;
    expect(await status()).toBe("pending");
    await Promise.all([mother.answer(input), mother.answer(input)]);
    const saved = () =>
      db.select().from(tripReply).where(eq(tripReply.slipId, id)).orderBy(tripReply.id);
    expect(await saved()).toHaveLength(1);
    expect(await status()).toBe("allowed");
    expect((await father.list()).received.find((s) => s.child.id === childId)!.answer).toBeNull();
    expect(JSON.stringify(await teacher.list())).not.toContain(input.signature);
    await as(DEMO.principal).documents.setRules({ requireAll: true });
    expect(await status()).toBe("pending");
    await father.answer({ ...input, signature: "Other Guardian", allow: false });
    expect(await status()).toBe("conflict");
    await mother.answer({ ...input, allow: false });
    expect(await status()).toBe("denied");
    await mother.answer({ ...input, childId: slips[1]!.child.id, allow: false });
    const notices = () =>
      db
        .select()
        .from(notice)
        .where(eq(notice.recipientId, PersonId.parse("guardian-32")));
    const before = await notices();
    expect(before.length).toBeGreaterThan(0);
    expect((await teacher.remind({ id, revision: 1 })).sent).toBeGreaterThan(0);
    expect(await notices()).toHaveLength(before.length);
    const refused = { code: "FORBIDDEN" };
    await expect(as(DEMO.student612).documents.list()).rejects.toMatchObject(refused);
    await expect(as(DEMO.parent).documents.answer(input)).rejects.toMatchObject(refused);
    await expect(as("staff-english").documents.remind({ id, revision: 1 })).rejects.toMatchObject(
      refused,
    );
    await teacher.revise({ ...details, id, revision: 1, place: "New museum" });
    expect(await status()).toBe("pending");
    expect((await saved())[0]!.details).toEqual(details);
    await expect(mother.answer(input)).rejects.toMatchObject({ code: "CONFLICT" });
    await mother.answer({ ...input, revision: 2 });
    setNow("2026-12-11T15:00:00Z");
    await expect(mother.answer({ ...input, revision: 2, allow: false })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect((await saved()).at(-1)!.details.place).toBe("New museum");
  });

  it("never tells a teacher what the other guardian of their own child said", async () => {
    const teacher = as("staff-science").documents;
    const mother = as("guardian-32").documents;
    const db = index.schoolDb(dbs.url("a"));
    const { guardianship, notice, person, tripReply } = index.schoolSchema;
    const sectionId = (await teacher.list()).sections.find((s) => s.name === "Science 7")!.id;
    const { id } = await teacher.create({
      sectionId,
      newId: crypto.randomUUID(),
      title: "Farm trip",
      place: "Farm",
      date: "2026-12-17",
      leavesAt: "09:00",
      returnsAt: "15:00",
      answerBy: "2026-12-15",
      note: "",
    });
    const slips = (await mother.list()).received.filter((s) => s.id === id);
    const childId = slips[0]!.child.id;
    const siblingId = slips[1]!.child.id;
    const status = async () =>
      (await teacher.list()).sent
        .find((s) => s.id === id)!
        .students.find((s) => s.student.id === childId)!.status;
    expect(await status()).toBe("pending");
    const teacherId = PersonId.parse("staff-science");
    const [link] = await db.select().from(guardianship).where(eq(guardianship.studentId, childId));
    const roles = (await db.select().from(person).where(eq(person.id, teacherId)))[0]!.roles;
    await db.insert(guardianship).values({ ...link!, id: "own-child", guardianId: teacherId });
    await db
      .update(person)
      .set({ roles: [...roles, "parent"] })
      .where(eq(person.id, teacherId));
    try {
      const answer = { id, revision: 1, childId, signature: "Test Guardian" };
      const ownNotices = async () =>
        (await db.select().from(notice).where(eq(notice.recipientId, teacherId))).length;
      // All the teacher can see after pressing "Remind families".
      const seen = async () => {
        const { sent } = await teacher.remind({ id, revision: 1 });
        return { sent, notices: await ownNotices(), status: await status() };
      };
      for (const requireAll of [false, true]) {
        await as(DEMO.principal).documents.setRules({ requireAll });
        await db.delete(tripReply).where(eq(tripReply.slipId, id));
        // With the sibling settled, only this child's slip could change the number.
        await mother.answer({ ...answer, childId: siblingId, allow: true });
        const silent = await seen();
        expect(silent.status).toBe("ownChild");
        for (const allow of [true, false]) {
          await mother.answer({ ...answer, allow });
          expect(await seen()).toEqual(silent);
        }
      }
      await teacher.answer({ ...answer, allow: true });
      expect(await status()).toBe("ownChild");
    } finally {
      await db.delete(guardianship).where(eq(guardianship.id, "own-child"));
      await db.update(person).set({ roles }).where(eq(person.id, teacherId));
    }
  });

  it("keeps one slip and asks families once when the same new slip is sent again", async () => {
    const teacher = as("staff-science").documents;
    const db = index.schoolDb(dbs.url("a"));
    const { notice } = index.schoolSchema;
    const sectionId = (await teacher.list()).sections.find((s) => s.name === "Science 7")!.id;
    const slip = {
      sectionId,
      newId: crypto.randomUUID(),
      title: "Aquarium trip",
      place: "Aquarium",
      date: "2026-12-16",
      leavesAt: "09:00",
      returnsAt: "15:00",
      answerBy: "2026-12-14",
      note: "",
    };
    const asked = async () =>
      (await db.select().from(notice)).filter((n) =>
        n.path?.startsWith(`/documents#slip-${slip.newId}`),
      ).length;
    const [first, second] = await Promise.all([teacher.create(slip), teacher.create(slip)]);
    expect(second.id).toBe(first.id);
    const once = await asked();
    expect(once).toBeGreaterThan(0);
    expect((await teacher.create(slip)).id).toBe(first.id);
    expect(await asked()).toBe(once);
    expect((await teacher.list()).sent.filter((s) => s.title === slip.title)).toHaveLength(1);

    // Changed words, or an ID another class's slip has, are never answered as if they were saved.
    await expect(teacher.create({ ...slip, place: "Zoo" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const english = as("staff-english").documents;
    const otherClass = (await english.list()).sections[0]!.id;
    await expect(english.create({ ...slip, sectionId: otherClass })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect((await teacher.list()).sent.find((s) => s.id === first.id)!.place).toBe("Aquarium");
    expect(await asked()).toBe(once);
  });

  it("lists slips still open first, then by trip date", async () => {
    const teacher = as("staff-science").documents;
    const sectionId = (await teacher.list()).sections.find((s) => s.name === "Science 7")!.id;
    const send = (title: string, date: string, answerBy: string) =>
      teacher.create({
        sectionId,
        newId: crypto.randomUUID(),
        title,
        place: "Town",
        date,
        leavesAt: "09:00",
        returnsAt: "15:00",
        answerBy,
        note: "",
      });
    await send("Later", "2027-01-20", "2027-01-15");
    await send("Closed", "2027-01-12", "2026-12-28");
    await send("Sooner", "2027-01-13", "2027-01-11");
    setNow("2027-01-05T15:00:00Z");
    const names = ["Later", "Closed", "Sooner"];
    const order = (slips: { title: string }[]) => [
      ...new Set(slips.map((s) => s.title).filter((title) => names.includes(title))),
    ];
    const wanted = ["Sooner", "Later", "Closed"];
    expect(order((await teacher.list()).sent)).toEqual(wanted);
    expect(order((await as("guardian-32").documents.list()).received)).toEqual(wanted);
  });
});
