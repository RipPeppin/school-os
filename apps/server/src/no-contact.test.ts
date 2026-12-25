// Needs PostgreSQL (CI sets CONTROL_DATABASE_URL). Issue 789: "No school contact" for one guardian and
// one child closes every conversation about that child to that guardian, by every way in.
import { readFile } from "node:fs/promises";
import { ORPCError } from "@orpc/client";
import { type Ability, PersonId, type SectionId } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { DeliveryJob } from "./notifications.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

describePostgres("No school contact (issue 789)", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let data: Awaited<ReturnType<typeof import("./db/seed.ts").seed>>;
  let math: SectionId;
  const dbs = suiteDatabases("nocontact");
  const sent: { by: "email" | "push" | "sms"; to: string }[] = [];
  /** While set, delivery jobs wait here instead of running. */
  let held: DeliveryJob[] | undefined;
  let deliver: (job: DeliveryJob) => Promise<void>;
  /** Sisters, with the same two parents. The office closes contact with him about Layla. */
  const [layla, maryam] = [DEMO.studentHigh, DEMO.studentK5];
  const father = PersonId.parse("guardian-1");
  const mother = DEMO.parent;
  /** Works at the school through a group's role, and starts conversations. */
  const groupStaff = DEMO.newStaff;
  /** A teacher who is also Layla's guardian, in the same family. */
  const staffParent = PersonId.parse("staff-789");
  const reason = "Order 789 on file";

  const db = () => index.schoolDb(dbs.url("school"));
  const as = serverAs(() => app);
  const code = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
    );
  const set = (guardianId: PersonId, on: boolean, by = DEMO.office, studentId = layla) =>
    as(by).students.setNoContact({ studentId, guardianId, on, reason, was: on ? null : reason });
  /** Runs `check` while the office has closed contact with this guardian about Layla. */
  const during = async (guardianId: PersonId, check: () => Promise<void>, studentId = layla) => {
    await set(guardianId, true, DEMO.office, studentId);
    try {
      await check();
    } finally {
      await set(guardianId, false, DEMO.office, studentId);
    }
  };
  /** Runs `inside` while nobody else can write to this table, or read it with "access exclusive". */
  const holding = <T>(
    table: "message" | "audit_entry",
    mode: "share" | "access exclusive",
    inside: () => Promise<T>,
  ) =>
    db().transaction(async (tx) => {
      await tx.execute(sql.raw(`lock table ${table} in ${mode} mode`));
      return inside();
    });
  /** How many statements wait for a lock. */
  const blocked = async () => {
    const locks = await db().execute<{ n: number }>(
      sql`select count(distinct pid)::int as n from pg_locks where not granted and pid in (select pid from pg_stat_activity where datname = current_database())`,
    );
    return locks.rows[0]!.n;
  };
  // A slow machine gets most of the test's own limit.
  const waiting = (n: number) => expect.poll(blocked, { timeout: 4_000 }).toBeGreaterThanOrEqual(n);
  /** Did it finish, or join the one statement already waiting for a lock? Asks the database, not a clock. */
  const finishes = async (p: Promise<unknown>) => {
    let done = false;
    const settled = () => void (done = true);
    p.then(settled, settled);
    await expect.poll(async () => done || (await blocked()) > 1, { timeout: 4_000 }).toBe(true);
    return done;
  };
  const give = (personId: PersonId, roleId: string) =>
    as(DEMO.principal).core.giveRole({ personId, roleId, scope: { kind: "school" } });
  const start = async (by: PersonId, studentIds: PersonId[], subject: string) => {
    const threads = await as(by).messaging.start({
      sectionId: math,
      studentIds,
      subject,
      body: `${subject}, please.`,
    });
    expect(threads).toHaveLength(1);
    return threads[0]!;
  };
  /** Makes this person Layla's guardian too. */
  const linkTo = (id: string, guardianId: PersonId) => ({
    id,
    schoolId: data.school.id,
    guardianId,
    studentId: layla,
    seesGrades: true,
    receivesNotices: true,
    canPickUp: true,
    separateHousehold: false,
  });
  const addresses = (by: "email" | "push" | "sms") =>
    sent.flatMap((s) => (s.by === by ? [s.to] : []));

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
        if (held) held.push(...batch);
        else for (const job of batch) await notifications.deliver(job);
      },
      push: async (sub) => void sent.push({ by: "push", to: sub.endpoint }),
      email: async (mail) => void sent.push({ by: "email", to: mail.to }),
      sms: async (to) => {
        sent.push({ by: "sms", to });
        return { kind: "accepted", status: "queued" };
      },
      signInLink: async () => "link",
    });
    appModule.setNotifications(notifications);
    deliver = (job) => notifications.deliver(job);
    const { seed } = await import("./db/seed.ts");
    data = await seed({ hostname: "localhost", databaseUrl: dbs.url("school") });
    math = data.sections.find((s) => s.courseName === "Math 7")!.id;
    const t = index.schoolSchema;
    const familyId = data.families.find((f) => f.guardianIds.includes(mother))!.id;
    await db()
      .insert(t.sectionMember)
      .values(
        [layla, maryam].map((personId) => ({
          sectionId: math,
          personId,
          kind: "student" as const,
        })),
      );
    await db()
      .insert(t.person)
      .values({
        id: staffParent,
        schoolId: data.school.id,
        givenName: "Hana",
        familyName: "Secondhome",
        roles: ["parent", "teacher"],
        email: "staff-789@example.com",
      });
    const { core } = as(DEMO.principal);
    const role = await core.saveRole({ name: "Family contact", abilities: ["startConversations"] });
    await core.saveGroup({
      name: "Family contacts",
      members: { kind: "people", personIds: [groupStaff] },
      roles: [{ roleId: role.id, scope: { kind: "school" } }],
    });
    await db().insert(t.familyMember).values({ familyId, personId: staffParent, kind: "guardian" });
    const { savePushSubscription } = await import("./notifications.ts");
    for (const who of [father, mother])
      await savePushSubscription(db(), who, { endpoint: who, keys: { p256dh: "k", auth: "a" } });
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  /** The conversations whose notices this person's list shows. */
  async function noticed(id: PersonId) {
    const { notice } = index.schoolSchema;
    const shown = new Set((await as(id).core.inbox()).map((n) => n.id));
    const rows = await db().select().from(notice).where(eq(notice.recipientId, id));
    return rows.flatMap((n) => (shown.has(n.id) ? [n.path?.split("?c=")[1] ?? ""] : []));
  }

  /** Every way a person could come across this conversation. */
  async function ways(id: PersonId, th: { id: string; subject: string; messageId: string }) {
    const me = as(id);
    const listed = async (filter: Parameters<typeof me.messaging.inbox>[0]) =>
      (await me.messaging.inbox(filter)).items.some((x) => x.id === th.id);
    // The number on the menu, and on Home, with and without this one marked unread.
    const marked = await code(me.messaging.update({ threadId: th.id, unread: true }));
    const unread = async () => (await me.messaging.inbox({})).unread;
    const withIt = await unread();
    const list = await me.messaging.threads();
    const found = await me.core.find({ query: th.subject });
    const recent = await me.core.find({
      query: "",
      recent: [{ kind: "thread", id: th.messageId }],
    });
    const home =
      id === father || id === mother
        ? undefined
        : (await me.home.teacher()).messages.some(
            (m) => m.kind === "family" && m.threadId === th.id,
          );
    const result = {
      list: list.some((x) => x.id === th.id),
      inbox: await listed({}),
      unreadFolder: await listed({ folder: "unread" }),
      classFilter: await listed({ sectionId: math }),
      find: await listed({ phrase: th.subject }),
      search: found.items.some((h) => h.kind === "thread"),
      history: await code(me.messaging.history({ threadId: th.id })),
      directLink: await code(me.messaging.history({ threadId: th.id, anchor: th.messageId })),
      star: marked,
      recent: recent.items.length > 0,
      notice: (await noticed(id)).includes(th.id),
      counted: 0,
      send: "",
    };
    await code(me.messaging.update({ threadId: th.id, unread: false }));
    result.counted = withIt - (await unread());
    result.send = await code(me.messaging.send({ threadId: th.id, body: "Reply." }));
    return { ...result, ...(home !== undefined && { home }) };
  }
  const shut = {
    list: false,
    inbox: false,
    unreadFolder: false,
    classFilter: false,
    find: false,
    search: false,
    recent: false,
    history: "NOT_FOUND",
    directLink: "NOT_FOUND",
    star: "NOT_FOUND",
    notice: false,
    counted: 0,
    send: "NOT_FOUND",
  };
  const open = {
    list: true,
    inbox: true,
    unreadFolder: true,
    classFilter: true,
    find: true,
    search: true,
    recent: true,
    history: "ok",
    directLink: "ok",
    star: "ok",
    notice: true,
    counted: 1,
    send: "ok",
  };

  it("closes every way into conversations about that child, for that guardian only, until it is turned off", async () => {
    const [abouts, starters] = [
      { layla: [layla], sisters: [layla, maryam], maryam: [maryam] },
      { teacher: DEMO.teacher, office: DEMO.office, group: groupStaff },
    ];
    for (const [starter, by] of Object.entries(starters)) {
      const threads: { about: string; id: string; subject: string; messageId: string }[] = [];
      for (const [about, ids] of Object.entries(abouts)) {
        const subject = `Trip ${about} ${starter}`;
        const { id, messages } = await start(by, ids, subject);
        // Everyone has something unread and a notice to lose.
        await as(father).messaging.send({ threadId: id, body: "From him." });
        await as(mother).messaging.send({ threadId: id, body: "From her." });
        threads.push({ about, id, subject, messageId: messages[0]!.id });
      }
      const all = async (closed: boolean) => {
        for (const th of threads) {
          const hidden = closed && th.about !== "maryam";
          expect([th.subject, await ways(father, th)]).toEqual([th.subject, hidden ? shut : open]);
          expect([th.subject, await ways(mother, th)]).toEqual([th.subject, open]);
          expect([th.subject, await ways(by, th)]).toEqual([th.subject, { ...open, home: true }]);
          // Staff see who a reply reaches, and still who wrote.
          const seen = await as(by).messaging.history({ threadId: th.id });
          expect(seen.participantIds.includes(father)).toBe(!hidden);
          expect(seen.participants.map((p) => p.id)).toContain(father);
        }
      };
      await all(false);
      await during(father, () => all(true));
      await all(false);
    }
  }, 120_000);

  it("offers and starts no conversation with them, and tells staff only that they can't write", async () => {
    const offered = async (by: PersonId, id: PersonId) =>
      (await as(by).messaging.recipients())
        .find((c) => c.section.id === math)!
        .students.find((s) => s.student.id === id);
    await during(father, async () => {
      for (const by of [DEMO.teacher, DEMO.office, groupStaff]) {
        const row = await offered(by, layla);
        expect(row!.guardians.map((g) => g.id)).toEqual([mother]);
        expect(row!.unreachable.map((g) => g.id)).toEqual([father]);
        expect(Object.keys(row!.unreachable[0]!).toSorted()).not.toContain("disabled");
        expect((await offered(by, maryam))!.unreachable).toEqual([]);
      }
      sent.length = 0;
      expect((await start(DEMO.teacher, [layla], "Only her")).participantIds).toEqual([
        DEMO.teacher,
        mother,
      ]);
      expect(addresses("email")).toHaveLength(1);
      // The sisters no longer have the same guardians to write to: one conversation each.
      const two = await as(DEMO.teacher).messaging.start({
        sectionId: math,
        studentIds: [layla, maryam],
        subject: "Apart now",
        body: "Hello.",
      });
      expect(two.map((th) => [th.studentId, th.participantIds.includes(father)])).toEqual(
        expect.arrayContaining([
          [layla, false],
          [maryam, true],
        ]),
      );
      expect(two).toHaveLength(2);
      // Nobody left to write to: shown, but it can't be sent.
      await during(mother, async () => {
        const row = await offered(DEMO.teacher, layla);
        expect(row).toMatchObject({ guardians: [] });
        expect(row!.unreachable).toHaveLength(2);
        expect(await code(start(DEMO.teacher, [layla], "Nobody"))).toBe("FORBIDDEN");
        expect((await as(DEMO.office).students.get({ studentId: layla })).messageSectionId).toBe(
          undefined,
        );
      });
    });
    // Someone whose account is disabled looks the same to staff, so this never says why.
    const { person } = index.schoolSchema;
    await db().update(person).set({ disabled: true }).where(eq(person.id, father));
    try {
      const row = await offered(DEMO.teacher, layla);
      expect(row!.unreachable.map((g) => g.id)).toEqual([father]);
    } finally {
      await db().update(person).set({ disabled: false }).where(eq(person.id, father));
    }
  });

  it("checks again when a stored notice, email or push goes out", async () => {
    held = [];
    sent.length = 0;
    try {
      const { id } = await start(DEMO.teacher, [layla], "Queued");
      const stays = await start(DEMO.teacher, [maryam], "Queued too");
      const jobs = held;
      expect(jobs).toHaveLength(4);
      await during(father, async () => {
        for (const job of jobs) await deliver(job);
        const his = await noticed(father);
        expect(his).not.toContain(id);
        expect(his).toContain(stays.id);
      });
      expect(addresses("push").toSorted()).toEqual([father, mother, mother].toSorted());
      expect(addresses("email")).toHaveLength(3);
    } finally {
      held = undefined;
    }
  });

  it("keeps today's rule for emergency alerts and school news", async () => {
    await during(father, async () => {
      sent.length = 0;
      const { storeNotices } = await import("./notifications.ts");
      const conn = await index.schoolById(data.school.id);
      const plain = { title: "T", body: "B", guardiansOf: [layla] };
      const ids = await storeNotices(conn, [{ ...plain, emergency: true }, plain]);
      for (const noticeId of ids) await deliver({ schoolId: conn.schoolId, noticeId });
      const [him] = await db()
        .select()
        .from(index.schoolSchema.person)
        .where(eq(index.schoolSchema.person.id, father));
      expect(addresses("email").filter((to) => to === him!.email)).toHaveLength(2);
      expect(addresses("sms")).toContain(him!.phone);
    });
  });

  it("tells them of a cancelled conference in a plain notice, with no conversation", async () => {
    await as(mother).conferences.book({ slotId: "conference-1", studentId: layla });
    await during(father, async () => {
      const [threads, notices] = [
        (await as(father).messaging.threads()).length,
        (await as(father).core.inbox()).length,
      ];
      await as(DEMO.teacher).conferences.cancel({ slotId: "conference-1" });
      expect((await as(father).messaging.threads()).length).toBe(threads);
      const now = await as(father).core.inbox();
      expect(now).toHaveLength(notices + 1);
      expect(`${now[0]!.title} ${now[0]!.body}`).not.toContain("Layla");
    });
    const about = (await as(DEMO.teacher).messaging.threads()).filter((th) =>
      /Conference cancelled: |أُلغي لقاء /.test(th.subject),
    );
    expect(about.flatMap((th) => th.participantIds.slice(1))).toEqual([mother]);
  });

  it("sends the family a plain notice when it is closed to the teacher who cancels", async () => {
    const t = index.schoolSchema;
    const { conferenceSlot: slot } = t;
    const [free] = await db()
      .select()
      .from(slot)
      .where(and(eq(slot.teacherId, DEMO.teacher), isNull(slot.studentId)))
      .orderBy(sql`${slot.startsAt} desc`)
      .limit(1);
    await as(mother).conferences.book({ slotId: free!.id, studentId: layla });
    await db().insert(t.guardianship).values(linkTo("guardianship-792", DEMO.teacher));
    try {
      await during(DEMO.teacher, async () => {
        const threads = async () => (await db().select().from(t.messageThread)).length;
        const [before, notices] = [await threads(), (await as(mother).core.inbox()).length];
        await as(DEMO.teacher).conferences.cancel({ slotId: free!.id });
        expect(await threads()).toBe(before);
        const now = await as(mother).core.inbox();
        expect(now).toHaveLength(notices + 1);
        expect(now[0]!.body).not.toContain("Layla");
      });
    } finally {
      await db().delete(t.guardianship).where(eq(t.guardianship.guardianId, DEMO.teacher));
    }
  });

  it("doesn't resend a saved answer once it is closed", async () => {
    const { id } = await start(DEMO.teacher, [layla], "Saved answer");
    const other = await start(DEMO.teacher, [maryam], "Saved answer kept");
    const again = as(father, { "idempotency-key": "retry-789" });
    const reply = () => again.messaging.send({ threadId: id, body: "Once." });
    const [key, body] = ["retry-789-kept", "Once too."];
    const kept = () =>
      as(father, { "idempotency-key": key }).messaging.send({ threadId: other.id, body });
    const first = await reply();
    const second = await kept();
    expect(await reply()).toEqual(first);
    await during(father, async () => {
      expect(await code(reply())).toBe("NOT_FOUND");
      expect(await kept()).toEqual(second);
    });
    // Opened again: the same answer, and still one message.
    expect(await reply()).toEqual(first);
    const { messages } = await as(DEMO.teacher).messaging.history({ threadId: id });
    expect(messages.filter((m) => m.body === "Once.")).toHaveLength(1);
  });

  it("closes it to a guardian who is staff too, even what they started or could open with a reason", async () => {
    const t = index.schoolSchema;
    await db().insert(t.sectionMember).values({
      sectionId: math,
      personId: staffParent,
      kind: "teacher",
    });
    await db().insert(t.guardianship).values(linkTo("guardianship-789", staffParent));
    await give(staffParent, "role-office");
    try {
      const mine = await start(staffParent, [layla], "She started it");
      const others = await start(DEMO.teacher, [layla], "She got it");
      const her = as(staffParent);
      const oversee = (threadId: string) =>
        code(her.messaging.oversee({ threadId, reason: "Asked to look" }));
      const offers = async () =>
        (await her.messaging.recipients())
          .find((c) => c.section.id === math)!
          .students.map((s) => s.student.id);
      expect(await offers()).toContain(layla);
      await during(staffParent, async () => {
        for (const { id, subject, messages } of [mine, others]) {
          const th = { id, subject, messageId: messages[0]!.id };
          expect(await ways(staffParent, th)).toEqual({ ...shut, home: false });
          expect(await oversee(id)).toBe("NOT_FOUND");
        }
        expect(await offers()).not.toContain(layla);
        expect(await offers()).toContain(maryam);
        expect(await code(start(staffParent, [layla], "Not now"))).toBe("FORBIDDEN");
        // Nor does their own office role tell them, or let them undo it: for no parent of Layla.
        const page = await her.students.get({ studentId: layla });
        expect(JSON.stringify(page)).not.toMatch(/noContact|789 on file/);
        expect(await code(set(staffParent, false, staffParent))).toBe("FORBIDDEN");
        expect(await code(set(father, true, staffParent))).toBe("FORBIDDEN");
        // About a child who isn't theirs, they may.
        expect(await code(set(father, true, staffParent, maryam))).toBe("ok");
        expect(await code(set(father, false, staffParent, maryam))).toBe("ok");
      });
      expect((await ways(staffParent, { ...mine, messageId: mine.messages[0]!.id })).history).toBe(
        "ok",
      );
      expect(await oversee(others.id)).toBe("ok");
    } finally {
      await db().delete(t.roleGrant).where(eq(t.roleGrant.personId, staffParent));
      await db().delete(t.guardianship).where(eq(t.guardianship.guardianId, staffParent));
      await db().delete(t.sectionMember).where(eq(t.sectionMember.personId, staffParent));
    }
  });

  it("hides an old conversation that may also have been about that child", async () => {
    const t = index.schoolSchema;
    const geometry = data.sections.find((s) => s.courseName === "Geometry")!.id;
    // From before every child was kept (migration 0078): it names Maryam, in a class Layla is in too.
    // In the class too, and from another family.
    const others = data.sections
      .find((s) => s.id === math)!
      .studentIds.find(
        (id) => !data.families.some((f) => [id, layla].every((x) => f.studentIds.includes(x))),
      )!;
    const future = data.sections.find(
      (s) => s.id !== geometry && s.id !== math && !s.studentIds.includes(layla),
    )!.id;
    const old: {
      id: string;
      sectionId?: SectionId;
      studentId?: PersonId;
      otherStudentIds?: PersonId[];
    }[] = [
      { id: "old-no-child", sectionId: math },
      { id: "old-nothing" },
      { id: "old-both", sectionId: math, studentId: maryam },
      // Migration 0078 kept both children, so it isn't about Layla.
      {
        id: "old-complete",
        sectionId: math,
        studentId: maryam,
        otherStudentIds: [DEMO.student612],
      },
      // Layla joins this class later, so it can't be about her.
      { id: "old-other-class", sectionId: future, studentId: maryam },
    ];
    await db()
      .insert(t.sectionMember)
      .values({ sectionId: future, personId: layla, kind: "student", startsOn: "2999-01-01" });
    await db()
      .insert(t.messageThread)
      .values(old.map((th) => ({ ...th, schoolId: data.school.id, subject: th.id })));
    await db()
      .insert(t.threadParticipant)
      .values(
        old.flatMap((th) =>
          [DEMO.teacher, father, mother].map((personId, position) => ({
            threadId: th.id,
            personId,
            position,
          })),
        ),
      );
    // What migration 0080 does to the conversations it finds.
    const file = new URL("../drizzle/school/0080_no_school_contact.sql", import.meta.url);
    for (const statement of (await readFile(file, "utf8")).split("--> statement-breakpoint"))
      if (statement.includes('UPDATE "message_thread"')) await db().execute(sql.raw(statement));
    const reads = (who: PersonId, threadId: string) =>
      code(as(who).messaging.history({ threadId }));
    expect.soft(await reads(father, "old-both")).toBe("ok");
    await during(father, async () => {
      expect.soft(await reads(father, "old-both")).toBe("NOT_FOUND");
      expect.soft(await reads(father, "old-no-child")).toBe("NOT_FOUND");
      expect.soft(await reads(father, "old-nothing")).toBe("ok");
      expect.soft(await reads(father, "old-complete")).toBe("ok");
      expect.soft(await reads(father, "old-other-class")).toBe("ok");
      expect.soft(await reads(mother, "old-both")).toBe("ok");
    });
    expect.soft(await reads(father, "old-both")).toBe("ok");
    await db()
      .delete(t.sectionMember)
      .where(and(eq(t.sectionMember.sectionId, future), eq(t.sectionMember.personId, layla)));

    // A teacher who is Layla's guardian, not Maryam's, loses those of Layla's family, no one else's.
    await db()
      .insert(t.messageThread)
      .values(
        [maryam, others].map((studentId) => ({
          id: `old-staff-${studentId}`,
          sectionId: math,
          schoolId: data.school.id,
          subject: "Old",
          studentId,
        })),
      );
    await db()
      .insert(t.threadParticipant)
      .values(
        [maryam, others].map((id) => ({
          threadId: `old-staff-${id}`,
          personId: staffParent,
          position: 0,
        })),
      );
    await db().insert(t.guardianship).values(linkTo("guardianship-791", staffParent));
    try {
      await during(staffParent, async () => {
        expect.soft(await reads(staffParent, `old-staff-${maryam}`)).toBe("NOT_FOUND");
        expect.soft(await reads(staffParent, `old-staff-${others}`)).toBe("ok");
      });
    } finally {
      await db().delete(t.guardianship).where(eq(t.guardianship.guardianId, staffParent));
    }
  });

  it("lets no reply, conversation or read in flight past it", async () => {
    const { id } = await start(DEMO.teacher, [layla], "In flight");
    const reply = (body: string) => code(as(father).messaging.send({ threadId: id, body }));
    const bodies = async () =>
      (await as(DEMO.teacher).messaging.history({ threadId: id })).messages.map((m) => m.body);

    // A reply already let through is saved first; the restriction waits for it.
    const passed = await holding("message", "share", async () => {
      const replied = reply("Let through");
      await waiting(1);
      const closing = set(father, true);
      return { replied, closing, early: await finishes(closing) };
    });
    await passed.closing;
    expect.soft([await passed.replied, passed.early]).toEqual(["ok", false]);
    expect(await bodies()).toContain("Let through");
    await set(father, false);

    // The restriction first: a reply and a new conversation wait, and then find it closed.
    const late = await holding("audit_entry", "share", async () => {
      const closing = set(father, true);
      await waiting(1);
      const replied = reply("Too late");
      const started = start(DEMO.teacher, [layla], "Meanwhile");
      await waiting(3);
      return { closing, replied, started };
    });
    await late.closing;
    expect.soft(await late.replied).toBe("NOT_FOUND");
    expect.soft(await bodies()).not.toContain("Too late");
    expect.soft((await late.started).participantIds).toEqual([DEMO.teacher, mother]);
    await set(father, false);

    // A read that began before it answers nothing once it is closed.
    for (const read of [
      () => as(father).messaging.history({ threadId: id }),
      () => as(father).messaging.update({ threadId: id, starred: true }),
    ]) {
      const { answer } = await holding("message", "access exclusive", async () => {
        const reading = code(read());
        await waiting(1);
        await set(father, true);
        return { answer: reading };
      });
      expect.soft(await answer).toBe("NOT_FOUND");
      await set(father, false);
    }
  });

  it("never waits for a staff import, nor the import for a message", async () => {
    const { person } = index.schoolSchema;
    // The import updates them in this order; the last is also a parent in the class written to.
    const ids = [DEMO.office, DEMO.teacher, PersonId.parse("staff-homeroom-4")];
    const rows = await db().select().from(person).where(inArray(person.id, ids));
    const csv = [
      "staff_id,given_name,family_name,email,phone,title",
      ...ids.map((id) => {
        const p = rows.find((r) => r.id === id)!;
        return `${id},${p.givenName},${p.familyName},${p.email},,New ${id}`;
      }),
    ].join("\n");
    const kindergarten = data.sections.find((s) => s.id === "section-3")!;
    // Holds the second person, so the import stops with the first one changed.
    const paused = await db().transaction(async (tx) => {
      await tx.select().from(person).where(eq(person.id, ids[1]!)).for("update");
      const importing = code(as(DEMO.office).imports.commitRecords({ kind: "staff", csv }));
      await waiting(1);
      const sending = code(
        as(DEMO.office).messaging.start({
          sectionId: kindergarten.id,
          studentIds: kindergarten.studentIds,
          subject: "During an import",
          body: "To the whole class.",
        }),
      );
      return { importing, sending, sent: await finishes(sending) };
    });
    expect([paused.sent, await paused.sending, await paused.importing]).toEqual([true, "ok", "ok"]);
    const after = await db().select().from(person).where(inArray(person.id, ids));
    expect(new Set(after.map((p) => p.title))).toEqual(new Set(ids.map((id) => `New ${id}`)));
  });

  it("asks whether a notice stands only for one about a conversation", async () => {
    const { createNotifications } = await import("./notifications.ts");
    const { THREAD_PATH } = await import("./notice-text.ts");
    const { notice } = index.schoolSchema;
    const checks = async (recipientId: PersonId, path: string) => {
      const id = `checked-${recipientId}-${path}`;
      await db().insert(notice).values({
        id,
        schoolId: data.school.id,
        recipientId,
        title: "News",
        body: "News",
        path,
      });
      const out: string[] = [];
      const spy = vi.spyOn(Client.prototype, "query");
      try {
        await createNotifications({
          schoolFor: index.schoolById,
          enqueue: async () => {},
          signInLink: async () => "link",
          email: async () => void out.push("email"),
          push: async () => void out.push("push"),
        }).deliver({ schoolId: data.school.id, noticeId: id });
        const asked = spy.mock.calls.filter((c) => JSON.stringify(c[0]).includes("starts_with"));
        return [out, asked.length];
      } finally {
        spy.mockRestore();
      }
    };
    const { id } = await start(DEMO.teacher, [layla], "Counted");
    expect.soft(await checks(mother, "/announcements")).toEqual([["email", "push"], 0]);
    expect.soft(await checks(mother, `${THREAD_PATH}${id}`)).toEqual([["email", "push"], 3]);
    // Without a device, nothing is asked for push.
    expect.soft(await checks(DEMO.teacher, `${THREAD_PATH}${id}`)).toEqual([["email"], 2]);
  });

  it("asks again before each channel of a notice being delivered", async () => {
    const { createNotifications } = await import("./notifications.ts");
    const { notice } = index.schoolSchema;
    for (const closes of ["link", "email", "never"]) {
      held = [];
      const { id } = await start(DEMO.teacher, [layla], `Slow ${closes}`);
      const jobs = held;
      held = undefined;
      const rows = await db().select().from(notice).where(eq(notice.recipientId, father));
      const his = rows.find((n) => n.path?.endsWith(id))!.id;
      const out: string[] = [];
      const slow = async (step: string) => {
        if (step === closes) await set(father, true);
      };
      await createNotifications({
        schoolFor: index.schoolById,
        enqueue: async () => {},
        signInLink: async () => slow("link").then(() => "link"),
        email: async () => {
          out.push("email");
          await slow("email");
        },
        push: async () => void out.push("push"),
      }).deliver(jobs.find((j) => j.noticeId === his)!);
      expect
        .soft([closes, out])
        .toEqual([closes, { link: [], email: ["email"], never: ["email", "push"] }[closes]]);
      if (closes !== "never") await set(father, false);
    }
  });

  it("never follows from a custody note, pick-up or living apart", async () => {
    const { guardianship: g } = index.schoolSchema;
    const { id } = await start(DEMO.teacher, [layla], "Custody");
    const his = and(eq(g.guardianId, father), eq(g.studentId, layla));
    await db()
      .update(g)
      .set({ canPickUp: false, custodyNote: "Order", separateHousehold: true, seesGrades: false })
      .where(his);
    try {
      expect(await code(as(father).messaging.history({ threadId: id }))).toBe("ok");
      // The family record says one home, his link says apart: written to, but each alone.
      const threads = await as(DEMO.teacher).messaging.start({
        sectionId: math,
        studentIds: [layla, maryam],
        subject: "Two homes",
        body: "Hello.",
      });
      expect(threads).toHaveLength(2);
      expect(threads.map((th) => th.participantIds.slice(1))).toEqual(
        expect.arrayContaining([[father], [mother]]),
      );
      const { households } = await as(DEMO.office).students.get({ studentId: maryam });
      expect(households.map((h) => h.length)).toEqual([1, 1]);
    } finally {
      await db()
        .update(g)
        .set({ canPickUp: true, custodyNote: null, separateHousehold: false, seesGrades: true })
        .where(his);
    }
  });

  it("is set, seen and logged only by those the school lets, and exports follow the same rule", async () => {
    const page = async (by: PersonId) =>
      (await as(by).students.get({ studentId: layla })).households
        .flat()
        .find((p) => p.id === father)!;
    const { core } = as(DEMO.principal);
    /** This staff member with only these abilities. */
    const helper = DEMO.billing;
    let last = "role-billing";
    const only = async (abilities: Ability[]) => {
      const role = await core.saveRole({
        name: `R ${abilities.join()}`.slice(0, 40),
        abilities,
        confirmed: true,
      });
      await give(helper, role.id);
      await core.takeRole({ roleId: last, personId: helper });
      last = role.id;
    };
    const audited = () =>
      db()
        .select()
        .from(index.schoolSchema.auditEntry)
        .where(eq(index.schoolSchema.auditEntry.action, "student.noContact"))
        .orderBy(index.schoolSchema.auditEntry.at);
    const before = (await audited()).length;
    expect((await page(DEMO.office)).noContact).toBeNull();
    await during(father, async () => {
      expect((await page(DEMO.office)).noContact).toEqual({ reason });
      expect((await page(DEMO.principal)).noContact).toEqual({ reason });
      // From a page that shows something else, nothing changes: not the reason, not on or off.
      const stale = (on: boolean, was: string | null) =>
        code(
          as(DEMO.principal).students.setNoContact({
            studentId: layla,
            guardianId: father,
            on,
            reason: "Another",
            was,
          }),
        );
      expect(await stale(true, null)).toBe("CONFLICT");
      expect(await stale(false, null)).toBe("CONFLICT");
      expect(await stale(false, "An earlier reason")).toBe("CONFLICT");
      expect((await page(DEMO.office)).noContact).toEqual({ reason });

      await only(["managePeople", "exportRecords", "readAudit", "viewStudents"]);
      expect(await page(helper)).not.toHaveProperty("noContact");
      expect(await code(set(father, false, helper))).toBe("FORBIDDEN");
      const partly = await as(helper).exports.full({ messagesReason: "Moving systems" });
      expect(Object.keys(partly)).not.toContain("no_school_contact.json");
      expect(JSON.stringify(partly)).not.toMatch(/student\.noContact|789 on file/);
      const { read } = await import("./audit.ts");
      const { withAccess } = await import("./access.ts");
      const viewer = async (id: PersonId) => {
        const { person } = index.schoolSchema;
        const rows = await db().select().from(person).where(eq(person.id, id));
        return (await withAccess(db(), rows))[0]!;
      };
      const logged = async (id: PersonId) =>
        (await read(db(), await viewer(id))).some((e) => e.action === "student.noContact");
      expect(await logged(helper)).toBe(false);
      expect(await logged(DEMO.principal)).toBe(true);

      await only(["setNoContact", "viewStudents"]);
      // Needs the student's page too, so the role gets that with it.
      expect((await page(helper)).noContact).toEqual({ reason });

      const whole = await as(DEMO.principal).exports.full();
      expect(whole["no_school_contact.json"]).toContain(reason);
      expect(whole["audit_entry.json"]).toContain("student.noContact");
      expect(whole["guardianship.json"]).not.toContain(reason);
      for (const who of [DEMO.teacher, father, mother, groupStaff]) {
        expect(await code(set(father, false, who))).toBe("FORBIDDEN");
        expect(await code(as(who).students.get({ studentId: layla }))).toBe("FORBIDDEN");
      }
    });
    const entries = (await audited()).slice(before);
    expect(entries.map((e) => [e.actorId, e.subjectId, e.details["on"]])).toEqual([
      [DEMO.office, layla, true],
      [DEMO.office, layla, false],
    ]);
    expect(entries[0]!.details).toMatchObject({ guardianId: father, reason });
    // Not this child's guardian: nothing to set.
    expect(await code(set(DEMO.teacher, true))).toBe("NOT_FOUND");
    expect(
      await code(
        as(DEMO.office).students.setNoContact({
          studentId: layla,
          guardianId: father,
          on: true,
          reason: " ",
          was: null,
        }),
      ),
    ).toBe("BAD_REQUEST");
  });

  it("leaves a conversation closed to the person exporting out of their export", async () => {
    const t = index.schoolSchema;
    await give(staffParent, "role-principal");
    await db().insert(t.guardianship).values(linkTo("guardianship-790", staffParent));
    const { id, messages } = await start(DEMO.teacher, [layla], "Exported");
    // The log's reason for opening it can quote it.
    const quoted = "She wrote: see you at nine";
    await as(DEMO.principal).messaging.oversee({ threadId: id, reason: quoted });
    const logs = async () => {
      const files = await as(staffParent).exports.full({ messagesReason: "Moving systems" });
      const { withAccess } = await import("./access.ts");
      const rows = await db().select().from(t.person).where(eq(t.person.id, staffParent));
      const { read } = await import("./audit.ts");
      const list = await read(db(), (await withAccess(db(), rows))[0]!);
      return [files["audit_entry.json"]!, JSON.stringify(list)].map((x) => x.includes(quoted));
    };
    const exported = async () => {
      const files = await as(staffParent).exports.full({ messagesReason: "Moving systems" });
      return JSON.stringify([
        files["message_thread.json"],
        files["thread_participant.json"],
        files["message.json"],
      ]);
    };
    try {
      expect(await exported()).toContain(id);
      expect(await logs()).toEqual([true, true]);
      await during(staffParent, async () => {
        expect(await logs()).toEqual([false, false]);
        const text = await exported();
        expect(text).not.toContain(id);
        expect(text).not.toContain(messages[0]!.id);
        const files = await as(staffParent).exports.full();
        expect(files["no_school_contact.json"]).toBe("[]");
        const log: { action: string; subjectId: string }[] = JSON.parse(files["audit_entry.json"]!);
        expect(
          log.filter((e) => e.action === "student.noContact" && e.subjectId === layla),
        ).toEqual([]);
      });
    } finally {
      await db().delete(t.roleGrant).where(eq(t.roleGrant.personId, staffParent));
      await db()
        .delete(t.guardianship)
        .where(inArray(t.guardianship.guardianId, [staffParent]));
    }
  });
});
