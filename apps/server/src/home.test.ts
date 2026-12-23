// Teacher Home in one call (issue 766): what "Needs you" and the countdown are given.
import type { PersonId } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

describePostgres("teacher Home", () => {
  const dbs = suiteDatabases("home");
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  const as = serverAs(() => app);

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    ({ app } = await import("./app.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ databaseUrl: dbs.url("school") });
  }, 120_000);
  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60000);

  const registerOf = async (sectionId: string) => {
    const { meetings } = await as(DEMO.teacher).home.teacher();
    return meetings.flatMap((m) =>
      m.kind === "class" && m.section.id === sectionId ? [m.register] : [],
    )[0];
  };

  it("counts a register as taken once every student has a mark, and lists the groups they run", async () => {
    const teacher = as(DEMO.teacher);
    const { meetings, now } = await teacher.home.teacher();
    expect(now).toMatch(/^2026-12-09T\d\d:\d\d:\d\d$/);
    expect(meetings.some((m) => m.kind === "group" && m.title.startsWith("Soccer team"))).toBe(
      true,
    );
    // The seeded school has already taken the day's first two registers.
    const first = meetings.find((m) => m.kind === "class" && m.register === "missing");
    if (first?.kind !== "class") throw new Error("Expected a class without a register");
    const sectionId = first.section.id;
    expect(await registerOf(sectionId)).toBe("missing");
    const { entries, date } = await teacher.attendance.sectionToday({ sectionId });
    await teacher.attendance.take({
      sectionId,
      date,
      entries: entries.map((e) => ({ studentId: e.student.id, status: "present" })),
    });
    expect(await registerOf(sectionId)).toBe("taken");
  });

  it("gives unread family conversations and what needs them in Staff Hub, and nothing else", async () => {
    const { messages } = await as(DEMO.teacher).home.teacher();
    const families = messages.filter((m) => m.kind === "family");
    expect(families.length).toBeGreaterThan(0);
    const threads = await as(DEMO.teacher).messaging.threads();
    expect(families.map((m) => m.threadId)).toEqual(
      threads.filter((th) => th.unread && !th.archived).map((th) => th.id),
    );
    expect(families.every((m) => m.role === "parent")).toBe(true);
    expect(families.find((m) => m.from.givenName === "Elif")?.about?.givenName).toBe("Mariam");
    const topics = messages.flatMap((m) => (m.kind === "staffHub" ? [m.topicId] : []));
    // A mention, a direct message and a reply to their own conversation; the same as Staff Hub.
    expect(topics).toEqual(
      expect.arrayContaining(["demo-tests-six", "demo-chat-elif", "demo-math-january"]),
    );
    expect(topics).toEqual((await as(DEMO.teacher).staffHub.front()).items.map((i) => i.topicId));
  });

  it("gives a family conversation only to the staff who take part in it", async () => {
    const familiesOf = async (id: PersonId) =>
      (await as(id).home.teacher()).messages.flatMap((m) =>
        m.kind === "family" ? [m.threadId] : [],
      );
    const mine = await familiesOf(DEMO.teacher);
    expect(mine.length).toBeGreaterThan(0);
    const others = await familiesOf(DEMO.homeroomTeacher);
    expect(others.filter((id) => mine.includes(id))).toEqual([]);
  });

  it("shows the words of a message forwarded to them", async () => {
    const { hubMessage } = index.schoolSchema;
    const db = index.schoolDb(dbs.url("school"));
    const inTopic = async (topicId: string) =>
      (await db.select().from(hubMessage).where(eq(hubMessage.topicId, topicId))).filter(
        (m) => m.senderId !== DEMO.teacher && m.body,
      )[0]!;
    const source = await inTopic("demo-tests-six");
    const { senderId } = await inTopic("demo-chat-elif");
    await db.insert(hubMessage).values({
      id: "home-forward",
      clientId: "home-forward",
      topicId: "demo-chat-elif",
      senderId,
      authorId: source.authorId,
      body: "",
      forwardedFrom: source.id,
      sentAt: source.sentAt,
    });
    const { messages } = await as(DEMO.teacher).home.teacher();
    const row = messages.find((m) => m.kind === "staffHub" && m.messageId === "home-forward");
    expect(row?.excerpt).toBeTruthy();
  });

  it("shows the same rows as Staff Hub when the writer has left the staff list (issue 848)", async () => {
    const teacher = as(DEMO.teacher);
    const before = (await teacher.staffHub.front()).items;
    const { person } = index.schoolSchema;
    const db = index.schoolDb(dbs.url("school"));
    const writer = before[0]!.authorId;
    await db.update(person).set({ disabled: true }).where(eq(person.id, writer));
    const rows = (await teacher.staffHub.front()).items;
    expect(rows.map((i) => i.authorId)).toContain(writer);
    const home = (await teacher.home.teacher()).messages.filter((m) => m.kind === "staffHub");
    expect(home.map((m) => m.topicId)).toEqual(rows.map((i) => i.topicId));
    // Named no further than Staff Hub names them.
    expect(home.find((m) => m.messageId === before[0]!.messageId)?.from).toBeUndefined();
    await db.update(person).set({ disabled: false }).where(eq(person.id, writer));
  });

  it("keeps to their own classes for a teacher whose staff role shows every class", async () => {
    await as(DEMO.principal).core.giveRole({
      roleId: "role-office",
      personId: DEMO.teacher,
      scope: { kind: "school" },
    });
    const teacher = as(DEMO.teacher);
    const everyClass = await teacher.core.sections({});
    expect(everyClass.some((s) => !s.teacherIds.includes(DEMO.teacher))).toBe(true);
    const { meetings } = await teacher.home.teacher();
    const classes = meetings.flatMap((m) => (m.kind === "class" ? [m.section] : []));
    expect(classes.length).toBeGreaterThan(0);
    expect(classes.every((s) => s.teacherIds.includes(DEMO.teacher))).toBe(true);
  });
});
