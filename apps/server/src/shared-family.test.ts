// Needs PostgreSQL (CI sets CONTROL_DATABASE_URL). Issue 972: a second parent joined to a family for
// one of its children gets nothing about the others: conversations, notices, search, exports.
import { ORPCError } from "@orpc/client";
import { parseCsv, PersonId, type SectionId } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

describePostgres("a family whose parents don't share every child (issue 972)", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let data: Awaited<ReturnType<typeof import("./db/seed.ts").seed>>;
  let familyId: string;
  let math: SectionId;
  let geometry: SectionId;
  const dbs = suiteDatabases("sharedfamily");
  const emails: string[] = [];
  /** Nadia and her husband are parents of all three children; the two below only of Abdur-Rahman. */
  const [shared, notShared] = [DEMO.student612, DEMO.studentHigh];
  const father = PersonId.parse("guardian-1");
  const second = PersonId.parse("guardian-972");
  /** Teaches at the school, and is in the family for the shared child only. */
  const staffParent = PersonId.parse("staff-972");

  const db = () => index.schoolDb(dbs.url("school"));
  const link = (guardianId: PersonId, studentId: PersonId) => ({
    id: `guardianship-${guardianId}-${studentId}`,
    schoolId: data.school.id,
    guardianId,
    studentId,
    seesGrades: true,
    receivesNotices: false,
    canPickUp: true,
    separateHousehold: false,
  });

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    const appModule = await import("./app.ts");
    app = appModule.app;
    const { createNotifications } = await import("./notifications.ts");
    const notifications = createNotifications({
      schoolFor: index.schoolById,
      enqueue: async (batch) => {
        for (const job of batch) await notifications.deliver(job);
      },
      email: async (mail) => void emails.push(mail.to),
      signInLink: async () => "link",
    });
    appModule.setNotifications(notifications);
    const { seed } = await import("./db/seed.ts");
    data = await seed({ hostname: "localhost", databaseUrl: dbs.url("school") });
    const t = index.schoolSchema;
    familyId = data.families.find((f) => f.guardianIds.includes(DEMO.parent))!.id;
    const taught = (name: string) => data.sections.find((s) => s.courseName === name)!.id;
    [math, geometry] = [taught("Math 7"), taught("Geometry")];
    const person = (id: PersonId, givenName: string, roles: ("parent" | "teacher")[]) => ({
      id,
      schoolId: data.school.id,
      givenName,
      familyName: "Secondhome",
      roles,
      email: `${id}@example.com`,
    });
    await db()
      .insert(t.person)
      .values([
        person(second, "Yusuf", ["parent"]),
        person(staffParent, "Hana", ["parent", "teacher"]),
      ]);
    await db()
      .insert(t.familyMember)
      .values(
        [second, staffParent].map((personId) => ({
          familyId,
          personId,
          kind: "guardian" as const,
        })),
      );
    await db()
      .insert(t.guardianship)
      .values([link(second, shared), link(staffParent, shared)]);
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = serverAs(() => app);
  const code = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
    );
  const start = (sectionId: SectionId, studentIds: PersonId[], subject: string) =>
    as(DEMO.teacher).messaging.start({
      sectionId,
      studentIds,
      subject,
      body: `${subject}, please.`,
    });
  const people = (...ids: PersonId[]) => ids.toSorted();
  const noticesOf = async (id: PersonId) => (await as(id).core.inbox()).length;

  /** Every way a person could come across this conversation. */
  async function finds(id: PersonId, threadId: string, subject: string) {
    const me = as(id);
    const [threads, inbox, hits, unfiltered] = await Promise.all([
      me.messaging.threads(),
      me.messaging.inbox({ phrase: subject }),
      me.core.find({ query: subject }),
      me.messaging.inbox({}),
    ]);
    return {
      threads: threads.some((th) => th.id === threadId),
      inbox: inbox.items.length > 0,
      search: hits.items.some((h) => h.kind === "thread"),
      unread: unfiltered.unread,
      history: await code(me.messaging.history({ threadId })),
      star: await code(me.messaging.update({ threadId, starred: false })),
    };
  }

  /** A conversation from before the rule, with everyone in the family in it. */
  async function oldThread(id: string, studentId: PersonId | undefined, sectionId: SectionId) {
    const t = index.schoolSchema;
    await db()
      .insert(t.messageThread)
      .values({ id, schoolId: data.school.id, subject: `Subject ${id}`, studentId, sectionId });
    await db()
      .insert(t.threadParticipant)
      .values(
        [DEMO.teacher, DEMO.parent, second, staffParent].map((personId, position) => ({
          threadId: id,
          personId,
          position,
        })),
      );
    await db()
      .insert(t.message)
      .values([
        {
          id: `${id}-m0`,
          threadId: id,
          authorId: second,
          body: "From Yusuf",
          sentAt: "2026-12-01T09:00:00",
        },
        {
          id: `${id}-m1`,
          threadId: id,
          authorId: DEMO.teacher,
          body: "Reply",
          sentAt: "2026-12-01T10:00:00",
        },
      ]);
  }

  it("sends a message about a child only to that child's own guardians", async () => {
    const before = { second: await noticesOf(second), staff: await noticesOf(staffParent) };
    emails.length = 0;
    const [layla] = await start(geometry, [notShared], "Compass borrowed");
    expect(layla!.participantIds).toEqual([DEMO.teacher, father, DEMO.parent]);
    expect(await finds(second, layla!.id, "Compass borrowed")).toEqual({
      threads: false,
      inbox: false,
      search: false,
      unread: 0,
      history: "NOT_FOUND",
      star: "NOT_FOUND",
    });
    expect(await noticesOf(second)).toBe(before.second);
    expect(await noticesOf(staffParent)).toBe(before.staff);
    expect(emails).toHaveLength(2);

    // The shared child's reaches all four, those without school notices too.
    const [home, ...more] = await start(math, [shared], "Protractor lost");
    expect(more).toEqual([]);
    expect(people(...home!.participantIds)).toEqual(
      people(DEMO.teacher, father, DEMO.parent, second, staffParent),
    );
    expect(await finds(second, home!.id, "Protractor lost")).toMatchObject({
      threads: true,
      inbox: true,
      search: true,
      unread: 1,
      history: "ok",
    });
    expect(await noticesOf(second)).toBe(before.second + 1);
  });

  it("shows staff only the guardians a message will reach", async () => {
    const offered = (await as(DEMO.teacher).messaging.recipients()).flatMap((c) => c.students);
    const guardians = (id: PersonId) =>
      people(...offered.find((r) => r.student.id === id)!.guardians.map((g) => g.id));
    expect(guardians(notShared)).toEqual(people(father, DEMO.parent));
    expect(guardians(shared)).toEqual(people(DEMO.parent, second, staffParent, father));
  });

  it("closes an old conversation to a guardian who isn't that child's, and follows the link at once", async () => {
    const t = index.schoolSchema;
    const id = "old-layla";
    await oldThread(id, notShared, geometry);
    const closed = {
      threads: false,
      inbox: false,
      search: false,
      history: "NOT_FOUND",
      star: "NOT_FOUND",
    };
    // The other parent, and one who is also staff: being staff doesn't keep them in.
    for (const who of [second, staffParent])
      expect(await finds(who, id, `Subject ${id}`)).toMatchObject(closed);
    expect((await as(second).messaging.inbox({})).classes.map((c) => c.id)).not.toContain(geometry);
    expect(await code(as(second).messaging.send({ threadId: id, body: "x" }))).toBe("NOT_FOUND");
    expect((await finds(DEMO.parent, id, `Subject ${id}`)).history).toBe("ok");

    // Staff see who a reply reaches, still see who wrote, and the reply tells only them.
    const before = await noticesOf(second);
    const seen = await as(DEMO.teacher).messaging.send({ threadId: id, body: "Thank you." });
    expect(seen.participantIds).toEqual([DEMO.teacher, DEMO.parent]);
    expect(seen.participants.map((p) => p.id)).toContain(second);
    expect(await noticesOf(second)).toBe(before);

    // A link added later opens it at the next request; removing the link closes it again.
    const added = link(second, notShared);
    await db().insert(t.guardianship).values(added);
    expect((await finds(second, id, `Subject ${id}`)).history).toBe("ok");
    await as(DEMO.teacher).messaging.send({ threadId: id, body: "Welcome." });
    expect(await noticesOf(second)).toBe(before + 1);
    await db().delete(t.guardianship).where(eq(t.guardianship.id, added.id));
    expect(await finds(second, id, `Subject ${id}`)).toMatchObject(closed);
  });

  it("leaves a conversation about no particular child as it was", async () => {
    await oldThread("old-general", undefined, geometry);
    for (const who of [DEMO.parent, second, staffParent])
      expect((await finds(who, "old-general", "Subject old-general")).history).toBe("ok");
    const [mine] = (await as(DEMO.teacher).messaging.threads()).filter(
      (x) => x.id === "old-general",
    );
    expect(mine!.participantIds).toEqual([DEMO.teacher, DEMO.parent, second, staffParent]);
  });

  it("gives brothers and sisters one conversation only when they have the same guardians", async () => {
    const t = index.schoolSchema;
    const joins = [DEMO.studentK5, notShared].map((personId) => ({
      sectionId: math,
      personId,
      kind: "student" as const,
    }));
    await db().insert(t.sectionMember).values(joins);
    try {
      const threads = (await start(math, [shared, ...joins.map((j) => j.personId)], "Trip money"))
        .filter((th) => th.participantIds.includes(DEMO.parent))
        .map((th) => ({ about: th.studentId, to: people(...th.participantIds) }));
      expect(threads).toHaveLength(2);
      expect(threads).toContainEqual({
        about: shared,
        to: people(DEMO.teacher, father, DEMO.parent, second, staffParent),
      });
      // Maryam and Layla have the same parents: one conversation, as before.
      expect(threads.find((th) => th.about !== shared)!.to).toEqual(
        people(DEMO.teacher, father, DEMO.parent),
      );
    } finally {
      await db()
        .delete(t.sectionMember)
        .where(
          and(
            eq(t.sectionMember.sectionId, math),
            inArray(
              t.sectionMember.personId,
              joins.map((j) => j.personId),
            ),
          ),
        );
    }
  });

  it("keeps a student's conversations open to their guardians after the student left", async () => {
    const t = index.schoolSchema;
    const id = "old-left";
    await oldThread(id, shared, math);
    const child = eq(t.person.id, shared);
    await db().update(t.person).set({ leftOn: "2026-12-01" }).where(child);
    try {
      expect((await finds(second, id, `Subject ${id}`)).history).toBe("ok");
      expect(await code(as(second).messaging.send({ threadId: id, body: "Records?" }))).toBe("ok");
    } finally {
      await db().update(t.person).set({ leftOn: null }).where(child);
    }
  });

  it("keeps the teacher who started it in, and tells only the child's guardians of a cancelled conference", async () => {
    const t = index.schoolSchema;
    // A parent of the shared child who teaches the other one writes as the teacher.
    await db()
      .insert(t.sectionMember)
      .values({ sectionId: geometry, personId: staffParent, kind: "teacher" });
    const [thread] = await as(staffParent).messaging.start({
      sectionId: geometry,
      studentIds: [notShared],
      subject: "Proofs",
      body: "Well done.",
    });
    expect(thread!.participantIds).toEqual([staffParent, father, DEMO.parent]);
    expect((await as(staffParent).messaging.history({ threadId: thread!.id })).id).toBe(thread!.id);

    const before = await noticesOf(second);
    await as(DEMO.parent).conferences.book({ slotId: "conference-1", studentId: notShared });
    await as(DEMO.teacher).conferences.cancel({ slotId: "conference-1" });
    const told = (await as(DEMO.teacher).messaging.threads()).filter((th) =>
      /Conference cancelled: |أُلغي لقاء /.test(th.subject),
    );
    expect(people(...told.flatMap((th) => th.participantIds.slice(1)))).toEqual(
      people(father, DEMO.parent),
    );
    expect(await noticesOf(second)).toBe(before);
  });

  it("names only a student's own guardians in the OneRoster export", async () => {
    const files = await as(DEMO.principal).exports.oneRoster({ email: false, parents: true });
    const [header, ...rows] = parseCsv(files["users.csv"]!);
    const cell = (id: PersonId) =>
      rows.find((r) => r[header!.indexOf("sourcedId")] === id)![
        header!.indexOf("agentSourcedIds")
      ]!;
    expect(
      people(
        ...cell(notShared)
          .split(",")
          .map((id) => PersonId.parse(id)),
      ),
    ).toEqual(people(father, DEMO.parent));
    expect(cell(shared).split(",")).toEqual(expect.arrayContaining([DEMO.parent, second]));
  });
});
