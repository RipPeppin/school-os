// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Issue 925: a student who left the school,
// and their family through them, gets no more news. Their records stay open to the parent.
import { ORPCError } from "@orpc/server";
import { PersonId, SectionId } from "@school-os/contract";
import { DEMO, generateDataset } from "@school-os/fake-data";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import type { DeliveryJob, Notifications } from "./notifications.ts";

const TODAY = "2026-12-09";
const MEMO_WEEK = "2026-12-07";

describePostgres("families of students who left (issue 925)", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let admin: typeof import("./admin.ts");
  let notifications: Notifications;
  let schoolId: string;
  const dbs = suiteDatabases("departed");
  const data = generateDataset();
  const emails: string[] = [];
  const pushes: string[] = [];
  const texts: string[] = [];
  let held: DeliveryJob[] | undefined;

  // A parent, and only a parent, with one child: the one who will leave.
  const parentsOnly = data.people.filter((p) => p.roles.join() === "parent");
  const childrenOf = (id: string) => data.guardianships.filter((g) => g.guardianId === id);
  const solos = parentsOnly.filter((p) => childrenOf(p.id).length === 1);
  const soloChild = childrenOf(solos[0]!.id)[0]!.studentId;
  const person = (id: string) => data.people.find((p) => p.id === id)!;
  const solo = solos[0]!.id;
  // A guardian of the only child's family who also guards a student of another family.
  const both = solos.find(
    (p) =>
      p.id !== solo &&
      !childrenOf(p.id).some((g) => g.studentId === soloChild) &&
      childrenOf(p.id)[0]!.studentId !== soloChild,
  )!.id;
  const otherChild = childrenOf(both)[0]!.studentId;
  // DEMO.parent has three children: one leaves, two stay.
  const sibling = DEMO.student612;
  const leavers = [soloChild, sibling];
  const section = data.sections.find((s) => s.studentIds.includes(soloChild))!;
  // Families with no student left once the leavers go: a child can have a second household.
  const emptied = data.families.filter((f) => f.studentIds.every((id) => leavers.includes(id)));

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    const appModule = await import("./app.ts");
    app = appModule.app;
    admin = await import("./admin.ts");
    const { createNotifications } = await import("./notifications.ts");
    notifications = createNotifications({
      schoolFor: index.schoolById,
      enqueue: async (batch) => {
        if (held) held.push(...batch);
        else for (const job of batch) await notifications.deliver(job);
      },
      email: async (mail) => void emails.push(mail.to),
      sms: async (to) => {
        texts.push(to);
        return { kind: "accepted", status: "queued" };
      },
      push: async (sub) => void pushes.push(sub.endpoint),
      signInLink: async () => "link",
    });
    appModule.setNotifications(notifications);
    const { seed } = await import("./db/seed.ts");
    schoolId = (await seed({ hostname: "localhost", databaseUrl: dbs.url("a") })).school.id;
    const t = index.schoolSchema;
    // `both` also guards the only child, so belongs to two families.
    const [family] = await db()
      .select({ id: t.familyMember.familyId })
      .from(t.familyMember)
      .where(and(eq(t.familyMember.personId, soloChild), eq(t.familyMember.kind, "student")));
    await db()
      .insert(t.familyMember)
      .values({ familyId: family!.id, personId: both, kind: "guardian" })
      .onConflictDoNothing();
    await db().insert(t.guardianship).values({
      id: "guardianship-925",
      schoolId,
      guardianId: both,
      studentId: soloChild,
      seesGrades: true,
      receivesNotices: true,
      canPickUp: false,
      separateHousehold: false,
    });
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = serverAs(() => app);
  const db = () => index.schoolDb(dbs.url("a"));
  const code = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
    );
  const cli = async (command: string, personId: string, ...more: string[]) =>
    admin.main(
      ["admin", command, "--school", schoolId, "--person", personId, "--reason", "test", ...more],
      () => {},
    );
  const leave = async (on: string) => {
    for (const id of leavers) expect(await cli("set-leaving-date", id, "--on", on)).toBe(0);
  };
  /** A date recorded before saving one cancelled bookings (issue 948), so they still stand. */
  const leftBefore948 = async (on: string) => {
    const { person } = index.schoolSchema;
    await db().update(person).set({ leftOn: on }).where(inArray(person.id, leavers));
  };
  const comeBack = async () => {
    for (const id of leavers) expect(await cli("enable-person", id)).toBe(0);
  };
  /** Who got a notice with this title. */
  const told = async (title: string) => {
    const { notice } = index.schoolSchema;
    const rows = await db()
      .select({ id: notice.recipientId })
      .from(notice)
      .where(eq(notice.title, title));
    return new Set<string>(rows.map((r) => r.id));
  };

  let sent = 0;
  const title = () => `News ${++sent}`;
  type News = "school" | "grade" | "class" | "group" | "survey families" | "survey students";
  /** Sends one kind of news; returns its notice title. */
  const send: Record<News, () => Promise<string>> = {
    school: () => announce({ scope: "school" }),
    grade: () => announce({ scope: "grade", gradeLevel: person(soloChild).gradeLevel! }),
    class: () => announce({ scope: "section", sectionId: SectionId.parse(section.id) }),
    group: async () => {
      const t = index.schoolSchema;
      await db()
        .update(t.studentGroup)
        .set({ studentIds: [...leavers, otherChild] })
        .where(eq(t.studentGroup.id, data.groups[0]!.id));
      return announce({ scope: "group", groupId: data.groups[0]!.id, to: "families" });
    },
    "survey families": () => survey("families"),
    "survey students": () => survey("students"),
  };
  const announce = async (audience: Parameters<typeof announceTo>[0]) => {
    const name = title();
    await announceTo(audience, name);
    return name;
  };
  const announceTo = (
    audience: Parameters<ReturnType<typeof as>["announcements"]["create"]>[0]["audience"],
    name: string,
  ) => as(DEMO.principal).announcements.create({ title: name, body: "Body.", audience });
  const survey = async (kind: "families" | "students") => {
    const name = title();
    await as(DEMO.principal).surveys.create({
      title: name,
      audience: { kind, grades: [] },
      questions: [{ kind: "short", text: "Why?" }],
      closesOn: "2026-12-18",
    });
    return (await notices()).find((n) => n.title.includes(name))!.title;
  };
  const notices = () => db().select().from(index.schoolSchema.notice);

  /** Whether each of these people got it. */
  const got = (all: Set<string>, ids: string[]) => ids.map((id) => all.has(id));
  const WHO = () => [soloChild, solo, sibling, DEMO.parent, DEMO.studentK5, both];

  it.each<[News, boolean]>([
    ["school", false],
    ["grade", false],
    ["class", false],
    ["group", false],
    ["survey families", false],
    ["survey students", true],
  ])("%s news reaches nobody through a student who left", async (kind, studentsOnly) => {
    await leave(TODAY);
    const all = await told(await send[kind]());
    expect(all.has(soloChild)).toBe(false);
    expect(all.has(sibling)).toBe(false);
    expect(all.has(solo)).toBe(false);
    await comeBack();
    const back = await told(await send[kind]());
    expect(back.has(studentsOnly ? soloChild : solo)).toBe(true);
  });

  it("keeps the news of a child who stayed, for a parent and a guardian of two families", async () => {
    await leave(TODAY);
    const all = await told(await send.school());
    expect(got(all, WHO())).toEqual([false, false, false, true, true, true]);
    // Through the child who stayed, their grade's news; not the grade only the leaver is in.
    const grade = await told(await announce({ scope: "grade", gradeLevel: 0 }));
    expect(grade.has(DEMO.parent)).toBe(person(DEMO.studentK5).gradeLevel === 0);
    const left = await told(
      await announce({ scope: "grade", gradeLevel: person(sibling).gradeLevel! }),
    );
    expect(left.has(DEMO.parent)).toBe(false);
    await comeBack();
  });

  it("counts a leaving date from that day, by the school's time zone", async () => {
    const { setNow } = await import("./clock.ts");
    await leave("2026-12-10");
    // Already the 10th in UTC, still the 9th at the school.
    setNow("2026-12-10T03:00:00Z");
    expect((await told(await send.school())).has(solo)).toBe(true);
    setNow("2026-12-10T15:00:00Z");
    expect((await told(await send.school())).has(solo)).toBe(false);
    setNow(FAKE_SCHOOL_NOW);
    await comeBack();
  });

  it("counts them out of the reach line, the emergency alert and the memo", async () => {
    const principal = as(DEMO.principal);
    const audience = { scope: "school" as const };
    const before = {
      reach: (await principal.announcements.reach({ audience })).families,
      alert: await principal.alerts.audience(),
    };
    await leave(TODAY);
    // The only child's family drops out; DEMO.parent's and `both`'s other family stay.
    expect(emptied.map((f) => f.guardianIds).flat()).toContain(solo);
    expect(emptied.map((f) => f.guardianIds).flat()).not.toContain(DEMO.parent);
    const counted = before.reach - emptied.length;
    expect((await principal.announcements.reach({ audience })).families).toBe(counted);
    expect((await principal.alerts.audience()).families).toBe(
      before.alert.families - emptied.length,
    );
    texts.length = 0;
    const alert = await principal.alerts.send({
      template: "closure",
      message: "School is closed today.",
      test: false,
    });
    expect(alert.report.sent).toBeGreaterThan(0);
    expect(texts).not.toContain(person(solo).phone);
    const item = await principal.memo.add({
      weekOf: MEMO_WEEK,
      heading: "Winter",
      body: "Coats.",
      audience: { scope: "school", to: "both" },
    });
    await code(principal.memo.review({ id: item.id, decision: { kind: "approve" } }));
    await principal.memo.publish({ weekOf: MEMO_WEEK });
    const memo = await told(`Memo, week of ${MEMO_WEEK}`);
    expect(got(memo, WHO())).toEqual([false, false, false, true, true, true]);
    await comeBack();
    expect((await principal.alerts.audience()).families).toBe(before.alert.families);
  });

  it("closes new school, grade and class pages, and keeps the child's records", async () => {
    const principal = as(DEMO.principal);
    const teacherId = section.teacherIds[0]!;
    const soloView = as(solo);
    const range = { from: "2026-12-01", to: "2027-01-31" };
    const name = title();
    await announceTo({ scope: "school" }, name);
    await as(teacherId).conferences.offer({
      date: "2027-01-12",
      time: "13:00",
      count: 2,
      minutes: 20,
    });
    const listed = async () => ({
      news: (await soloView.announcements.list({})).some((a) => a.title === name),
      studentNews: (await soloView.announcements.list({ studentId: soloChild })).length > 0,
      events: (await soloView.calendar.events(range)).some((e) => e.audience.scope === "school"),
      conferences: (await soloView.conferences.list()).length > 0,
      lunch: (await soloView.lunch.menus()).orderFor.some((e) => e.personId === soloChild),
      units: await code(soloView.units.list({ sectionId: SectionId.parse(section.id) })),
      grades: await code(soloView.gradebook.studentGrades({ studentId: soloChild })),
    });
    const before = await listed();
    expect(before).toMatchObject({ news: true, events: true, units: "ok", grades: "ok" });
    await leave(TODAY);
    expect(await listed()).toEqual({
      news: false,
      studentNews: false,
      events: false,
      conferences: false,
      lunch: false,
      units: "FORBIDDEN",
      grades: "ok",
    });
    // The child is still theirs: the page's student list keeps them.
    expect((await soloView.core.me()).students.map((s) => s.id)).toContain(soloChild);
    // The parent with another child here reads on.
    expect((await as(DEMO.parent).announcements.list({})).some((a) => a.title === name)).toBe(true);
    await comeBack();
    expect(await listed()).toEqual(before);
    expect((await principal.announcements.list({})).length).toBeGreaterThan(0);
  });

  it("sends no absence notice about them", async () => {
    await leave(TODAY);
    const teacher = as(DEMO.principal);
    const before = (await notices()).length;
    // No mark is saved for a day after they left (issue 947), so nothing to send.
    const taken = teacher.attendance.take({
      sectionId: SectionId.parse(section.id),
      date: TODAY,
      entries: [{ studentId: soloChild, status: "absent" }],
    });
    expect(await code(taken)).toBe("FORBIDDEN");
    expect((await notices()).length).toBe(before);
    expect(
      (await as(DEMO.office).attendance.absencesToday()).absences.map((a) => a.student.id),
    ).not.toContain(soloChild);
    await comeBack();
  });

  it("keeps the office's messages to the family, and drops the student at the last step", async () => {
    await leave(TODAY);
    const before = await notices();
    await as(DEMO.principal).messaging.start({
      sectionId: SectionId.parse(section.id),
      studentIds: [soloChild],
      subject: "Records",
      body: "Your records are ready.",
    });
    const fresh = (await notices()).filter((n) => !before.some((b) => b.id === n.id));
    expect(fresh.map((n) => n.recipientId)).toContain(solo);
    // Whatever a feature lists, nothing is stored for someone who left.
    const school = await index.schoolById(schoolId);
    await notifications.send(school, {
      title: "Listed by id",
      body: "x",
      people: [soloChild, sibling, solo],
    });
    expect([...(await told("Listed by id"))]).toEqual([solo]);
    await comeBack();
  });

  it("drops a notice stored before they left and delivered after, by email and push", async () => {
    const t = index.schoolSchema;
    await db()
      .update(t.person)
      .set({ email: "leaver@example.test" })
      .where(eq(t.person.id, soloChild));
    await db()
      .insert(t.pushSubscription)
      .values({
        endpoint: "https://push.example.test/1",
        personId: PersonId.parse(soloChild),
        keys: { p256dh: "a", auth: "b" },
      });
    held = [];
    const school = await index.schoolById(schoolId);
    await notifications.send(school, { title: "Held", body: "x", people: [soloChild] });
    const jobs = held;
    held = undefined;
    expect(jobs.length).toBe(1);
    emails.length = 0;
    pushes.length = 0;
    await leave(TODAY);
    for (const job of jobs) await notifications.deliver(job);
    expect([emails, pushes]).toEqual([[], []]);
    await comeBack();
    for (const job of jobs) await notifications.deliver(job);
    expect([emails, pushes]).toEqual([["leaver@example.test"], ["https://push.example.test/1"]]);
  });

  it("takes a leaving date only for a student, and only a real date", async () => {
    expect(await cli("set-leaving-date", solo, "--on", TODAY)).not.toBe(0);
    expect(await cli("set-leaving-date", soloChild, "--on", "2026-13-40")).not.toBe(0);
    const t = index.schoolSchema;
    const rows = await db()
      .select({ leftOn: t.person.leftOn })
      .from(t.person)
      .where(inArray(t.person.id, [PersonId.parse(solo), PersonId.parse(soloChild)]));
    expect(rows.map((r) => r.leftOn)).toEqual([null, null]);
  });

  // Every list that takes a studentId, for the child asked about: one child leaving must change
  // nothing about a sibling who stayed, or about the family's own news.
  const k5 = DEMO.studentK5;
  const range = { from: "2026-12-01", to: "2027-01-31" };
  it("answers each list by the asked child, and school news by the whole family", async () => {
    const t = index.schoolSchema;
    const group = data.groups[0]!.id;
    await db()
      .update(t.studentGroup)
      .set({
        studentIds: [soloChild, sibling, k5],
        schedule: { days: [1, 2, 3, 4, 5], startsAt: 900, endsAt: 960 },
      })
      .where(eq(t.studentGroup.id, group));
    const school = await announce({ scope: "school" });
    const grade: Record<string, string> = {};
    for (const id of [sibling, k5, soloChild])
      grade[id] = await announce({ scope: "grade", gradeLevel: person(id).gradeLevel! });
    await leave(TODAY);
    const answers = async (viewer: string, studentId: PersonId) => {
      const me = as(viewer);
      const news = (await me.announcements.list({ studentId })).map((a) => a.title);
      const events = await me.calendar.events({ ...range, studentId });
      return {
        "school news": news.includes(school),
        "grade news": news.includes(grade[studentId]!),
        "school events": events.some((e) => e.audience.scope === "school" && e.kind !== "meeting"),
        "group meetings": events.some((e) => e.id.includes(group)),
        "class list": (await me.core.sections({ studentId })).length > 0,
        todo: await code(me.assignments.todo({ studentId })),
        grades: await code(me.gradebook.studentGrades({ studentId })),
        attendance: await code(me.attendance.forStudent({ studentId })),
      };
    };
    const records = { "class list": true, todo: "ok", grades: "ok", attendance: "ok" };
    const table = {
      "left, sibling stayed": await answers(DEMO.parent, PersonId.parse(sibling)),
      "stayed, sibling left": await answers(DEMO.parent, PersonId.parse(k5)),
      "only child left": await answers(solo, PersonId.parse(soloChild)),
    };
    const news = (family: boolean, own: boolean) => ({
      "school news": family,
      "grade news": own,
      "school events": family,
      "group meetings": own,
      ...records,
    });
    expect(table).toEqual({
      "left, sibling stayed": news(true, false),
      "stayed, sibling left": news(true, true),
      "only child left": news(false, false),
    });
    // Their own calendar, with no child asked about, has no meetings either.
    const own = await as(soloChild).calendar.events(range);
    expect(own.some((e) => e.id.includes(group))).toBe(false);
    const parent = await as(solo).calendar.events(range);
    expect(parent.some((e) => e.id.includes(group))).toBe(false);
    await comeBack();
  });

  it("lists children still here first, and marks who left", async () => {
    const before = (await as(DEMO.parent).core.me()).students.map((s) => s.id);
    await db()
      .update(index.schoolSchema.person)
      .set({ leftOn: TODAY })
      .where(eq(index.schoolSchema.person.id, PersonId.parse(before[0])));
    const after = (await as(DEMO.parent).core.me()).students;
    expect(after.map((s) => [s.id, s.left])).toEqual(
      [...before.slice(1), before[0]!].map((id) => [id, id === before[0] ? true : undefined]),
    );
    expect(await cli("enable-person", before[0]!)).toBe(0);
  });

  it("keeps a booked conference listed and cancellable, and names it in a sibling's clash", async () => {
    const taught = (student: PersonId) =>
      data.sections.filter((s) => s.studentIds.includes(student)).flatMap((s) => s.teacherIds);
    const teacherA = taught(PersonId.parse(sibling)).find(
      (id) => !taught(PersonId.parse(k5)).includes(id),
    )!;
    const teacherB = taught(PersonId.parse(k5)).find(
      (id) => !taught(PersonId.parse(sibling)).includes(id),
    )!;
    const at = { date: "2027-01-13", time: "13:00", count: 1, minutes: 20 };
    const [first] = await as(teacherA).conferences.offer(at);
    const [second] = await as(teacherB).conferences.offer(at);
    const parent = as(DEMO.parent);
    await parent.conferences.book({ slotId: first!.id, studentId: PersonId.parse(sibling) });
    await leftBefore948(TODAY);
    const listed = (await parent.conferences.list()).find((s) => s.id === first!.id);
    expect(listed?.studentIds).toContain(sibling);
    const clash = await parent.conferences
      .book({ slotId: second!.id, studentId: PersonId.parse(k5) })
      .catch((e: unknown) => (e instanceof ORPCError ? e.data : e));
    expect(clash).toEqual({ clashWith: first!.id });
    await parent.conferences.cancel({ slotId: first!.id });
    // Cancelled, no new booking through a child who left.
    const after = (await parent.conferences.list()).find((x) => x.id === first!.id);
    expect(after?.studentIds ?? []).not.toContain(sibling);
    await comeBack();
  });

  it("asks for no new booking when a teacher cancels one for a child who left", async () => {
    const teacher = as(section.teacherIds[0]);
    const times = await teacher.conferences.offer({
      date: "2027-01-14",
      time: "13:00",
      count: 2,
      minutes: 20,
    });
    const parent = as(solo);
    const cancelled = async (slotId: string) => {
      const t = index.schoolSchema;
      const before = new Set((await db().select().from(t.message)).map((m) => m.id));
      await teacher.conferences.cancel({ slotId });
      return (await db().select().from(t.message))
        .filter((m) => !before.has(m.id))
        .map((m) => m.body);
    };
    const studentId = PersonId.parse(soloChild);
    await parent.conferences.book({ slotId: times[0]!.id, studentId });
    expect((await cancelled(times[0]!.id)).join()).toContain("Book another time");
    await parent.conferences.book({ slotId: times[1]!.id, studentId });
    await leftBefore948(TODAY);
    const after = await cancelled(times[1]!.id);
    expect(after.length).toBeGreaterThan(0);
    expect(after.join()).not.toContain("Book another time");
    await comeBack();
  });
});
