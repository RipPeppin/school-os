// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Issue 963: who may change a group's students,
// what they can find out while doing it, Undo, and the one message a new member's family gets.
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { PersonId } from "@school-os/contract";
import { and, eq, inArray } from "drizzle-orm";
import { DEMO, generateDataset } from "@school-os/fake-data";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { serverAs, suiteDatabases } from "./test-databases.ts";

describePostgres("changing a group's students on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let groupsModule: typeof import("./groups.ts");
  let notifications: import("./notifications.ts").Notifications;
  let school: import("./db/index.ts").SchoolConnection;
  let setNow: (typeof import("./clock.ts"))["setNow"];
  const dbs = suiteDatabases("group_students");
  const data = generateDataset();
  const soccer = data.groups.find((g) => g.id === "group-soccer")!;
  const reading = data.groups.find((g) => g.id === "group-reading")!;
  const coach = DEMO.teacher;
  const emails: { to: string; subject: string; text: string }[] = [];
  const pushes: string[] = [];
  const NOW = Date.parse("2026-12-09T15:00:00Z");
  let clock = NOW;

  beforeAll(async () => {
    // Before any import that loads the config: clock.ts does.
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    ({ setNow } = await import("./clock.ts"));
    setNow(new Date(NOW));
    index = await import("./db/index.ts");
    const appModule = await import("./app.ts");
    app = appModule.app;
    groupsModule = await import("./groups.ts");
    const { createNotifications } = await import("./notifications.ts");
    notifications = createNotifications({
      schoolFor: index.schoolById,
      enqueue: async (batch) => {
        for (const job of batch) await notifications.deliver(job);
      },
      email: async (mail) => void emails.push(mail),
      push: async (_sub, payload) => void pushes.push(payload),
      signInLink: async () => "link",
    });
    appModule.setNotifications(notifications);
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbs.url("a") });
    school = await index.schoolById(data.school.id);
  }, 120_000);

  afterAll(async () => {
    setNow(undefined);
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const Refusal = z.object({ reason: z.string() });
  const as = serverAs(() => app);
  const code = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) =>
        e instanceof ORPCError ? (Refusal.safeParse(e.data).data?.reason ?? e.code) : String(e),
    );
  const ids = (list: string[]) => list.map((id) => PersonId.parse(id));
  let changes = 0;
  const change = (who: string, id: string, add: string[] = [], remove: string[] = []) => {
    const changeId = `change-${++changes}-xxxx`;
    return {
      changeId,
      done: as(who).groups.changeStudents({ id, changeId, add: ids(add), remove: ids(remove) }),
    };
  };
  const members = async (id: string) =>
    (await as(DEMO.principal).groups.get({ id })).groups[0]!.studentIds.map(String).sort();
  const t = () => index.schoolSchema;
  /** Moves the clock past the wait and sends what is due. */
  const sweep = async (minutes = 3) => {
    clock += minutes * 60_000;
    setNow(new Date(clock));
    await groupsModule.sendGroupMessages(school, notifications);
  };
  const noticesTo = async (personIds: string[], groupId: string) =>
    (
      await school.db
        .select()
        .from(t().notice)
        .where(inArray(t().notice.recipientId, ids(personIds)))
    ).filter((n) => n.path === `/groups/${groupId}`);
  const parentsOf = (studentId: string) =>
    data.guardianships
      .filter((g) => g.studentId === studentId && g.receivesNotices)
      .map((g) => g.guardianId);
  /** Students the coach may add who aren't in soccer and have a parent who gets notices. */
  const newcomers = async () => {
    const { students, inGroup } = await as(coach).groups.candidates({ id: soccer.id });
    const free = students.filter((s) => !inGroup.includes(s.id) && parentsOf(s.id).length > 0);
    return free.map((s) => String(s.id));
  };

  beforeEach(async () => {
    emails.length = 0;
    pushes.length = 0;
    await school.db.delete(t().groupStudentChange);
    await school.db.delete(t().noticeDelivery);
    await school.db.delete(t().notice);
    for (const g of [soccer, reading])
      await school.db
        .update(t().studentGroup)
        .set({ studentIds: g.studentIds, kindId: g.kindId })
        .where(eq(t().studentGroup.id, g.id));
    await school.db
      .update(t().school)
      .set({ groupRunnersChange: true })
      .where(eq(t().school.id, data.school.id));
  });

  it("lets managers always, and the people who run an open group while the school allows it", async () => {
    const [one] = await newcomers();
    // The coach of an open group, and someone who manages groups.
    expect(await code(change(coach, soccer.id, [one!]).done)).toBe("ok");
    expect(await code(change(DEMO.principal, soccer.id, [], [one!]).done)).toBe("ok");
    // Another teacher, the office without manageGroups, a parent and a student.
    for (const who of [DEMO.homeroomTeacher, DEMO.office, DEMO.parent, DEMO.student612])
      expect(await code(change(who, soccer.id, [one!]).done)).toBe("FORBIDDEN");
    // A private kind never through running it.
    const readers = reading.studentIds[0]!;
    expect(await code(change(DEMO.homeroomTeacher, reading.id, [], [readers]).done)).toBe(
      "FORBIDDEN",
    );
    expect(await code(as(DEMO.homeroomTeacher).groups.candidates({ id: reading.id }))).toBe(
      "FORBIDDEN",
    );
    expect(await code(change(DEMO.principal, reading.id, [], [readers]).done)).toBe("ok");
    // Turned off, only managers.
    await as(DEMO.principal).groups.allowRunners({ allowed: false });
    expect(await code(change(coach, soccer.id, [one!]).done)).toBe("FORBIDDEN");
    expect(await code(as(coach).groups.candidates({ id: soccer.id }))).toBe("FORBIDDEN");
    expect((await as(coach).groups.get({ id: soccer.id })).groups[0]?.mayChangeStudents).toBe(
      false,
    );
    expect(await code(change(DEMO.principal, soccer.id, [one!]).done)).toBe("ok");
    expect(await code(as(coach).groups.allowRunners({ allowed: true }))).toBe("FORBIDDEN");
  });

  it("stops the coach when the kind becomes private, or the group changes kind", async () => {
    const [one] = await newcomers();
    const principal = as(DEMO.principal);
    const { kinds } = await principal.groups.list();
    await principal.groups.saveKinds({
      kinds: kinds.map((k) => (k.id === soccer.kindId ? { ...k, private: true } : k)),
    });
    expect(await code(change(coach, soccer.id, [one!]).done)).toBe("FORBIDDEN");
    await principal.groups.saveKinds({ kinds });
    const { id, name, ownerId, staffIds, schedule } = soccer;
    await principal.groups.save({ id, name, ownerId, staffIds, schedule, kindId: reading.kindId });
    expect(await code(change(coach, soccer.id, [one!]).done)).toBe("FORBIDDEN");
  });

  it("shows a coach only students they already see, and keeps the others in the group", async () => {
    const { students, inGroup } = await as(coach).groups.candidates({ id: soccer.id });
    const seen = new Set(students.map((s) => String(s.id)));
    const all = (await as(DEMO.principal).groups.candidates({ id: soccer.id })).students;
    expect(students.length).toBeLessThan(all.length);
    // Someone in the group, and someone outside it, the coach's classes don't include.
    const hidden = all.filter((s) => !seen.has(s.id)).map((s) => String(s.id));
    const hiddenOutside = hidden.find((id) => !soccer.studentIds.some((x) => x === id))!;
    const inside = all.find((s) => !seen.has(s.id) && soccer.studentIds.includes(s.id));
    if (!inside) {
      // Put one there, as the office would.
      await change(DEMO.principal, soccer.id, [hiddenOutside]).done;
    }
    const held = inside?.id ?? hiddenOutside;
    expect(inGroup.map(String)).not.toContain(held);
    // Adding or removing a student they don't see is refused the same way, in the group or not.
    const stranger = hidden.find((id) => id !== held && !soccer.studentIds.some((x) => x === id))!;
    expect(await code(change(coach, soccer.id, [stranger]).done)).toBe("groupStudentNotYours");
    expect(await code(change(coach, soccer.id, [], [held]).done)).toBe("groupStudentNotYours");
    expect(await code(change(coach, soccer.id, [], [stranger]).done)).toBe("groupStudentNotYours");
    const [one] = await newcomers();
    await change(coach, soccer.id, [one!], [String(inGroup[0]!)]).done;
    expect(await members(soccer.id)).toContain(held);
  });

  it("refuses someone who has left or is locked out, and names no one else", async () => {
    const [one] = await newcomers();
    const person = t().person;
    await school.db
      .update(person)
      .set({ disabled: true })
      .where(eq(person.id, ids([one!])[0]!));
    try {
      expect(await code(change(coach, soccer.id, [one!]).done)).toBe("groupStudentNotYours");
      expect(await code(change(DEMO.principal, soccer.id, [one!]).done)).toBe(
        "groupStudentNotYours",
      );
      expect(await code(change(DEMO.principal, soccer.id, [DEMO.teacher]).done)).toBe(
        "groupStudentNotYours",
      );
    } finally {
      await school.db
        .update(person)
        .set({ disabled: false })
        .where(eq(person.id, ids([one!])[0]!));
    }
  });

  it("loses nothing when two people change a group at once, and logs who did what", async () => {
    const [a, b] = await newcomers();
    await Promise.all([
      change(coach, soccer.id, [a!]).done,
      change(DEMO.principal, soccer.id, [b!], [soccer.studentIds[0]!]).done,
    ]);
    const now = await members(soccer.id);
    expect(now).toEqual(expect.arrayContaining([a, b]));
    expect(now).not.toContain(soccer.studentIds[0]);
    const log = await school.db
      .select()
      .from(t().auditEntry)
      .where(
        and(eq(t().auditEntry.subjectId, soccer.id), eq(t().auditEntry.action, "group.students")),
      );
    expect(log).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actorId: coach,
          details: expect.objectContaining({ added: [a], removed: [] }),
        }),
      ]),
    );
  });

  it("undoes only its own change, never a later one", async () => {
    const [a, b] = await newcomers();
    const gone = soccer.studentIds[0]!;
    const mine = change(coach, soccer.id, [a!, b!], [gone]);
    await mine.done;
    // Someone else takes b out again, and puts them back: that stands.
    await change(DEMO.principal, soccer.id, [], [b!]).done;
    await change(DEMO.principal, soccer.id, [b!]).done;
    const undo = () => as(coach).groups.undoStudents({ id: soccer.id, changeId: mine.changeId });
    expect(await undo()).toEqual({ messageSent: false });
    expect(await members(soccer.id)).toEqual([...soccer.studentIds, b].map(String).sort());
    // Sent again after a lost answer: the same answer, nothing more.
    expect(await undo()).toEqual({ messageSent: false });
    expect(await members(soccer.id)).toEqual([...soccer.studentIds, b].map(String).sort());
    expect(
      await code(
        as(DEMO.homeroomTeacher).groups.undoStudents({ id: soccer.id, changeId: mine.changeId }),
      ),
    ).toBe("FORBIDDEN");
  });

  it("tells a new family once, after the wait, with the group's times", async () => {
    const [a] = await newcomers();
    const parents = parentsOf(a!);
    const first = change(coach, soccer.id, [a!]);
    await first.done;
    // Sent again with the same id, as after a lost answer.
    await as(coach).groups.changeStudents({
      id: soccer.id,
      changeId: first.changeId,
      add: ids([a!]),
      remove: [],
    });
    await sweep(1);
    expect(await noticesTo(parents, soccer.id)).toEqual([]);
    // Removed and added again within the wait.
    await change(coach, soccer.id, [], [a!]).done;
    await change(coach, soccer.id, [a!]).done;
    await sweep(5);
    await sweep(5);
    const sent = await noticesTo(parents, soccer.id);
    expect(sent.map((n) => n.recipientId).sort()).toEqual([...parents].sort());
    for (const notice of sent) {
      expect(notice.title).toContain(soccer.name);
      expect(notice.body).toMatch(/Monday|الاثنين/);
      expect(notice.outsideTitle).toBeNull();
    }
    // Changing the times later tells no one anew.
    const { id, name, kindId, ownerId, staffIds, schedule } = soccer;
    await as(DEMO.principal).groups.save({
      id,
      name,
      kindId,
      ownerId,
      staffIds,
      schedule: { ...schedule!, days: [5] },
    });
    await sweep(5);
    expect(await noticesTo(parents, soccer.id)).toHaveLength(sent.length);
    await as(DEMO.principal).groups.save({ id, name, kindId, ownerId, staffIds, schedule });
  });

  it("waits again for a student removed before the message and added back days later", async () => {
    const [student = ""] = await newcomers();
    await change(coach, soccer.id, [student]).done;
    await change(coach, soccer.id, [], [student]).done;
    await sweep(3 * 24 * 60);
    await change(coach, soccer.id, [student]).done;
    await sweep(0);
    expect(await noticesTo(parentsOf(student), soccer.id)).toEqual([]);
    await sweep();
    expect(await noticesTo(parentsOf(student), soccer.id)).not.toEqual([]);
  });

  it("says the message went when Undo lands while it is being sent", async () => {
    const [student = ""] = await newcomers();
    const { changeId, done } = change(coach, soccer.id, [student]);
    await done;
    let undo: Promise<{ messageSent: boolean }> | undefined;
    clock += 3 * 60_000;
    setNow(new Date(clock));
    await groupsModule.sendGroupMessages(school, {
      enqueue: notifications.enqueue,
      store: async (...args) => {
        undo = as(coach).groups.undoStudents({ id: soccer.id, changeId });
        // Long enough for the Undo to reach the row the sweep holds.
        await new Promise((resolve) => setTimeout(resolve, 500));
        return notifications.store(...args);
      },
    });
    expect((await undo)?.messageSent).toBe(true);
  });

  it("answers someone who can't see a private group as if it didn't exist", async () => {
    const calls = (who: string, id: string) => [
      as(who).groups.candidates({ id }),
      change(who, id).done,
      as(who).groups.undoStudents({ id, changeId: "change-none-xxxx" }),
    ];
    // The coach sees none of the private reading group; its owner sees it but may not change it.
    for (const id of [reading.id, "group-none"])
      expect(await Promise.all(calls(coach, id).map(code))).toEqual(Array(3).fill("NOT_FOUND"));
    expect(await Promise.all(calls(reading.ownerId, reading.id).map(code))).toEqual(
      Array(3).fill("FORBIDDEN"),
    );
  });

  it("won't bring back a group whose kind has been removed", async () => {
    const office = as(DEMO.principal).groups;
    const { kinds } = await office.list();
    const kind = { id: "kind-temp", name: "Temporary", private: false };
    await office.saveKinds({ kinds: [...kinds, kind] });
    const { id } = await office.save({
      newId: "kind-gone-xxxx",
      name: "Gone kind",
      kindId: kind.id,
      ownerId: PersonId.parse(coach),
      staffIds: [],
      schedule: null,
    });
    await office.delete({ id });
    await office.saveKinds({ kinds });
    expect(await code(office.restore({ id }))).toBe("groupKindUnknown");
    expect((await office.list()).groups.map((g) => g.id)).not.toContain(id);
  });

  it("sends nothing when Undo comes first, and says so when it comes too late", async () => {
    const [a, b] = await newcomers();
    const quick = change(coach, soccer.id, [a!]);
    await quick.done;
    expect(
      await as(coach).groups.undoStudents({ id: soccer.id, changeId: quick.changeId }),
    ).toEqual({ messageSent: false });
    await sweep(5);
    expect(await noticesTo(parentsOf(a!), soccer.id)).toEqual([]);
    const late = change(coach, soccer.id, [b!]);
    await late.done;
    await sweep(5);
    expect(await as(coach).groups.undoStudents({ id: soccer.id, changeId: late.changeId })).toEqual(
      {
        messageSent: true,
      },
    );
  });

  it("keeps a private group's name off email and a locked phone", async () => {
    const [a] = (await as(DEMO.principal).groups.candidates({ id: reading.id })).students
      .map((s) => String(s.id))
      .filter((id) => !reading.studentIds.some((x) => x === id) && parentsOf(id).length > 0);
    const parent = parentsOf(a!)[0]!;
    await notifications.savePushSubscription(school, PersonId.parse(parent), {
      endpoint: "https://push.example/one",
      keys: { p256dh: "p", auth: "a" },
    });
    await change(DEMO.principal, reading.id, [a!]).done;
    await sweep(5);
    const [notice] = await noticesTo([parent], reading.id);
    expect(notice?.body).toContain(reading.name);
    const outside = [...pushes, ...emails.map((m) => `${m.subject} ${m.text}`)];
    expect(outside.length).toBeGreaterThan(0);
    for (const text of outside) expect(text).not.toContain(reading.name);
  });

  it("follows who gets a child's notices, a stopped guardian included", async () => {
    const [a] = await newcomers();
    const [parent] = parentsOf(a!);
    // Stopping messages closes conversations only; school notices still go (docs/privacy.md).
    await school.db.insert(t().noSchoolContact).values({
      guardianId: PersonId.parse(parent!),
      studentId: PersonId.parse(a!),
      schoolId: data.school.id,
      reason: "test",
    });
    try {
      await change(coach, soccer.id, [a!]).done;
      await sweep(5);
      expect(await noticesTo([parent!], soccer.id)).toHaveLength(1);
      // Never a guardian who takes no notices.
      const silent = data.guardianships.filter((g) => g.studentId === a && !g.receivesNotices);
      expect(
        await noticesTo(
          silent.map((g) => g.guardianId),
          soccer.id,
        ),
      ).toEqual([]);
    } finally {
      await school.db.delete(t().noSchoolContact);
    }
  });

  it("makes one group however often the save is sent, and brings a deleted one back whole", async () => {
    const principal = as(DEMO.principal);
    const draft = {
      newId: "abcdefabcdef123456",
      name: "Science club",
      kindId: "activity",
      ownerId: PersonId.parse(coach),
      staffIds: [],
      schedule: { days: [3], startsAt: 930, endsAt: 990, room: "Lab" },
    };
    const made = await principal.groups.save(draft);
    expect((await principal.groups.save(draft)).id).toBe(made.id);
    expect(made.studentIds).toEqual([]);
    expect(
      (await principal.groups.list()).groups.filter((g) => g.name === "Science club"),
    ).toHaveLength(1);
    const [a] = await newcomers();
    await change(DEMO.principal, made.id, [a!]).done;
    await school.db
      .update(t().studentGroup)
      .set({ takesAttendance: true })
      .where(eq(t().studentGroup.id, made.id));
    const [nickname] = await school.db
      .insert(t().nameAlias)
      .values({
        id: "alias-science",
        schoolId: data.school.id,
        name: "The scientists",
        script: "Latin",
        studentGroupId: made.id,
        addedBy: PersonId.parse(DEMO.principal),
        addedAt: "2026-12-09T15:00:00.000Z",
      })
      .returning();
    const before = (await principal.groups.get({ id: made.id })).groups[0];
    expect(await code(as(coach).groups.delete({ id: made.id }))).toBe("FORBIDDEN");
    await principal.groups.delete({ id: made.id });
    expect(await code(principal.groups.get({ id: made.id }))).toBe("NOT_FOUND");
    expect(await code(as(coach).groups.restore({ id: made.id }))).toBe("FORBIDDEN");
    await principal.groups.restore({ id: made.id });
    await principal.groups.restore({ id: made.id });
    expect((await principal.groups.get({ id: made.id })).groups[0]).toEqual(before);
    expect(
      await school.db.select().from(t().nameAlias).where(eq(t().nameAlias.id, nickname!.id)),
    ).toEqual([nickname]);
  });
});
