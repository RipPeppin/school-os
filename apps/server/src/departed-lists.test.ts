// Needs PostgreSQL. Issue 947: a student who left the school is off today's class lists, registers,
// gradebook and group lists from the leaving date; the past still has them, and clearing it restores.
import { ORPCError } from "@orpc/server";
import { PersonId } from "@school-os/contract";
import { DEMO, generateDataset } from "@school-os/fake-data";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

// The fake school's Wednesday, and the days around it.
const TODAY = "2026-12-09";
const YESTERDAY = "2026-12-08";

describePostgres("class lists and a student who left (issue 947)", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let admin: typeof import("./admin.ts");
  let schoolId: string;
  const dbs = suiteDatabases("departed_lists");
  const data = generateDataset();

  // A student of one of the demo teacher's classes, with a parent who is not the teacher.
  const section = data.sections.find(
    (s) => s.teacherIds.includes(DEMO.teacher) && s.days.includes(3) && s.days.includes(2),
  )!;
  const links = data.guardianships.filter((g) => g.guardianId !== DEMO.teacher && g.seesGrades);
  const link = links.find((g) => section.studentIds.includes(g.studentId))!;
  const student = link.studentId;
  const parent = link.guardianId;
  const group = data.groups[0]!;

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    app = (await import("./app.ts")).app;
    admin = await import("./admin.ts");
    const { seed } = await import("./db/seed.ts");
    schoolId = (await seed({ hostname: "localhost", databaseUrl: dbs.url("a") })).school.id;
    const t = index.schoolSchema;
    await db().update(t.school).set({ groupAttendance: true });
    await db()
      .update(t.studentGroup)
      .set({
        studentIds: [...new Set([...group.studentIds, student])],
        takesAttendance: true,
      })
      .where(eq(t.studentGroup.id, group.id));
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = serverAs(() => app);
  const teacher = () => as(DEMO.teacher);
  const db = () => index.schoolDb(dbs.url("a"));
  const code = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
    );
  const cli = async (command: string, ...more: string[]) =>
    expect(
      await admin.main(
        ["admin", command, "--school", schoolId, "--person", student, "--reason", "test", ...more],
        () => {},
      ),
    ).toBe(0);
  const leave = (on: string) => cli("set-leaving-date", "--on", on);
  const comeBack = () => cli("enable-person");
  const sectionId = section.id;
  const has = (rows: readonly { id: string }[]) => rows.some((r) => r.id === student);
  const memberships = () =>
    db()
      .select()
      .from(index.schoolSchema.sectionMember)
      .where(eq(index.schoolSchema.sectionMember.personId, student));

  /** Where the class's teacher sees the student. */
  const lists = async () => {
    const [roster, departed, sections, register, book, glance, recipients, groups] =
      await Promise.all([
        teacher().core.roster({ sectionId }),
        teacher().core.departed({ sectionId }),
        teacher().core.sections({}),
        teacher().attendance.sectionToday({ sectionId }),
        teacher().gradebook.section({ sectionId }),
        teacher().gradebook.glance({ sectionId }),
        teacher().messaging.recipients(),
        as(DEMO.principal).groups.list(),
      ]);
    return {
      roster: has(roster),
      departed: has(departed),
      classCount: sections.find((s) => s.id === sectionId)!.studentIds.includes(student),
      register: register.entries.some((e) => e.student.id === student),
      gradebook: has(book.students),
      behind: glance.struggling.some((b) => b.student.id === student),
      newMessage: recipients.flatMap((r) => r.students).some((s) => s.student.id === student),
      group: groups.groups.find((g) => g.id === group.id)!.studentIds.includes(student),
    };
  };
  const here = {
    roster: true,
    departed: false,
    classCount: true,
    register: true,
    gradebook: true,
    newMessage: true,
    group: true,
  };
  const gone = {
    roster: false,
    departed: true,
    classCount: false,
    register: false,
    gradebook: false,
    behind: false,
    newMessage: false,
    group: false,
  };

  it("keeps them in class before the date, with the last day for staff", async () => {
    await leave("2026-12-19");
    expect(await lists()).toMatchObject(here);
    const roster = await teacher().core.roster({ sectionId });
    expect(roster.find((r) => r.id === student)?.leaves).toBe("2026-12-18");
    expect((await as(parent).core.me()).students.find((s) => s.id === student)).not.toHaveProperty(
      "left",
    );
    await comeBack();
    expect(
      (await teacher().core.roster({ sectionId })).find((r) => r.id === student),
    ).not.toHaveProperty("leaves");
  });

  it.each([TODAY, "2026-12-05"])("takes them off today's lists from %s", async (on) => {
    await leave(on);
    expect(await lists()).toEqual(gone);
    const [departed] = (await teacher().core.departed({ sectionId })).filter(
      (p) => p.id === student,
    );
    expect(departed?.lastDay).toBe(on === TODAY ? YESTERDAY : "2026-12-04");
    expect((await as(parent).core.me()).students.find((s) => s.id === student)).toMatchObject({
      left: true,
      lastDay: departed?.lastDay,
    });
    // The record stays: the parent's grades and the teacher's look at their work.
    expect(await as(parent).gradebook.studentGrades({ studentId: student })).not.toHaveLength(0);
    const page = await teacher().gradebook.classPage({ studentId: student, sectionId });
    expect(page.student?.lastDay).toBe(departed?.lastDay);
    expect((await as(parent).gradebook.classPage({ studentId: student, sectionId })).student).toBe(
      undefined,
    );
    await comeBack();
    expect(await lists()).toMatchObject(here);
  });

  it("changes no membership row", async () => {
    const before = await memberships();
    await leave(TODAY);
    await comeBack();
    expect(await memberships()).toEqual(before);
  });

  it("takes and corrects registers only for days before they left", async () => {
    await leave(TODAY);
    const mark = [{ studentId: student, status: "absent" as const }];
    const take = (date: string) =>
      code(teacher().attendance.take({ sectionId, date, entries: mark }));
    expect(await take(TODAY)).toBe("FORBIDDEN");
    expect(await take(YESTERDAY)).toBe("ok");
    const correct = (date: string) =>
      code(
        as(DEMO.office).attendance.correct({
          studentId: student,
          sectionId,
          date,
          status: "excused",
          reason: "test",
        }),
      );
    expect(await correct(TODAY)).toBe("BAD_REQUEST");
    expect(await correct(YESTERDAY)).toBe("ok");
    await comeBack();
    expect(await take(TODAY)).toBe("ok");
  });

  it("takes group registers without them from the date", async () => {
    await leave(TODAY);
    const t = index.schoolSchema;
    const groupDay = () =>
      as(PersonId.parse(group.ownerId)).attendance.groupToday({
        groupId: group.id,
      });
    expect((await groupDay()).entries.some((e) => e.student.id === student)).toBe(false);
    // Editing the group, without seeing them, keeps their place.
    const listed = (await as(DEMO.principal).groups.list()).groups.find((g) => g.id === group.id)!;
    await as(DEMO.principal).groups.save({
      id: listed.id,
      name: listed.name,
      kindId: listed.kindId,
      ownerId: listed.ownerId,
      staffIds: listed.staffIds,
      studentIds: listed.studentIds,
      schedule: listed.schedule,
    });
    const [row] = await db().select().from(t.studentGroup).where(eq(t.studentGroup.id, group.id));
    expect(row?.studentIds).toContain(student);
    await comeBack();
    expect((await groupDay()).entries.some((e) => e.student.id === student)).toBe(true);
  });

  it("asks and keeps nothing for work due after they left", async () => {
    const [category] = (await teacher().assignments.list({ sectionId })).categories;
    const work = async (dueAt: string) =>
      (
        await teacher().assignments.save({
          sectionId,
          categoryId: category!.id,
          title: `Due ${dueAt}`,
          kind: "homework",
          description: "",
          dueAt,
          pointsPossible: 10,
          submission: "online",
          attachments: [],
        })
      ).lineItem.id;
    const older = await work("2026-12-07T09:00:00");
    const later = await work("2026-12-15T09:00:00");
    await leave(TODAY);
    const inQueue = async (assignmentId: string) =>
      (await teacher().assignments.queue({ assignmentId })).entries.find(
        (e) => e.student.id === student,
      );
    // Older work stays open to correction, marked as left; later work doesn't list them.
    expect(await inQueue(older)).toMatchObject({ left: true });
    expect(await inQueue(later)).toBe(undefined);
    const score = (lineItemId: string) =>
      code(teacher().gradebook.setResult({ lineItemId, studentId: student, score: 7 }));
    expect(await score(older)).toBe("ok");
    expect(await score(later)).toBe("BAD_REQUEST");
    expect(
      await code(
        teacher().assignments.grade({ assignmentId: later, studentId: student, score: 7 }),
      ),
    ).toBe("BAD_REQUEST");
    expect(
      await code(
        as(student).assignments.submit({ assignmentId: later, text: "Mine", attachments: [] }),
      ),
    ).toBe("FORBIDDEN");
    await comeBack();
    expect(await score(later)).toBe("ok");
  });

  it("stops counting their work as waiting to be graded", async () => {
    const { result } = index.schoolSchema;
    const waiting = async () =>
      (await teacher().assignments.toGrade()).reduce((n, w) => n + w.waiting, 0);
    const [first] = (await teacher().assignments.toGrade()).filter(
      (w) => w.section.id === sectionId,
    );
    const lineItemId = first?.lineItem.id ?? "";
    const before = await waiting();
    const mine = and(eq(result.studentId, student), eq(result.lineItemId, lineItemId));
    await db().update(result).set({ status: "submitted", score: null }).where(mine);
    const withMine = await waiting();
    await leave(TODAY);
    expect(await waiting()).toBeLessThanOrEqual(before);
    await comeBack();
    expect(await waiting()).toBe(withMine);
  });
});
