// Teacher Home in one call (issue 766): what "Needs you" and the countdown are given.
import { DEMO } from "@school-os/fake-data";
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
    const first = meetings.find((m) => m.kind === "class");
    if (first?.kind !== "class") throw new Error("Expected a class today");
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

  it("gives unread family conversations, Staff Hub mentions and direct messages, and nothing else", async () => {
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
    // A mention and a direct message; an unread channel post that names no one is not one.
    expect(topics).toEqual(expect.arrayContaining(["demo-tests-six", "demo-chat-elif"]));
    expect(topics).not.toContain("demo-math-january");
  });

  it("gives an assistant without message access no family conversations", async () => {
    const { messages } = await as(DEMO.assistant).home.teacher();
    expect(messages.filter((m) => m.kind === "family")).toEqual([]);
  });
});
