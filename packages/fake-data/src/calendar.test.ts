// Contract test: the fake implementation must return exactly what the contract promises.
// shortcut: runs in-process against the fake only; move into a shared suite over HTTP (OpenAPILink) when a real server exists.
import { describe, expect, it } from "vitest";
import { CalendarEvent, CalendarFeedLink, hasRole } from "@school-os/contract";
import { DEMO, createFakeClient, generateDataset } from "./index.ts";

describe("calendar", () => {
  const as = (id: string) => createFakeClient({ getViewerId: () => id });
  const range = { from: "2026-12-07", to: "2027-01-17" };

  it("gives a teacher school events and their own classes' tests, soonest first", async () => {
    const data = generateDataset();
    const mine = new Set(
      data.sections.filter((s) => s.teacherIds.includes(DEMO.teacher)).map((s) => s.id),
    );
    const events = (await as(DEMO.teacher).calendar.events(range)).map((e) =>
      CalendarEvent.parse(e),
    );
    expect(events.some((e) => e.audience.scope === "school")).toBe(true);
    expect(events.some((e) => e.audience.scope === "section")).toBe(true);
    const classIds = events.flatMap((e) =>
      e.audience.scope === "section" ? [e.audience.sectionId] : [],
    );
    expect(classIds.filter((id) => !mine.has(id))).toEqual([]);
    expect(events.map((e) => e.startsAt)).toEqual(events.map((e) => e.startsAt).toSorted());
  });

  it("gives a parent only their children's classes and grade events", async () => {
    const data = generateDataset();
    const kids = [DEMO.studentK5, DEMO.student612, DEMO.studentHigh];
    const theirs = new Set(
      data.sections.filter((s) => kids.some((k) => s.studentIds.includes(k))).map((s) => s.id),
    );
    const events = await as(DEMO.parent).calendar.events(range);
    expect(events.map((e) => e.id)).toContain("event-trip"); // grade 7: Abdur-Rahman
    const classIds = events.flatMap((e) =>
      e.audience.scope === "section" ? [e.audience.sectionId] : [],
    );
    expect(classIds.filter((id) => !theirs.has(id))).toEqual([]);
    const sections = await as(DEMO.parent).calendar.sections();
    expect(new Set(sections.map((s) => s.id))).toEqual(theirs);
    for (const s of sections) expect(s.studentIds.every((id) => kids.includes(id))).toBe(true);
    // A child's own view: grade 2 has no museum trip.
    const maryam = await as(DEMO.parent).calendar.events({ ...range, studentId: DEMO.studentK5 });
    expect(maryam.map((e) => e.id)).not.toContain("event-trip");
  });

  it("shows project due dates to staff only (#31)", async () => {
    const kinds = async (id: string) => (await as(id).calendar.events(range)).map((e) => e.kind);
    expect(await kinds(DEMO.teacher)).toContain("project");
    expect(await kinds(DEMO.parent)).not.toContain("project");
    expect(await kinds(DEMO.student612)).not.toContain("project");
  });

  it("refuses another family's child", async () => {
    await expect(
      as(DEMO.parent).calendar.events({ ...range, studentId: "student-1" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("shows a personal event to its owner only", async () => {
    const client = createFakeClient();
    const created = CalendarEvent.parse(
      await client.calendar.createPersonal({
        title: "  Dentist  ",
        date: "2026-12-10",
        time: "15:30",
      }),
    );
    expect(created).toMatchObject({
      kind: "personal",
      title: "Dentist",
      startsAt: "2026-12-10T15:30:00",
      allDay: false,
    });
    const day = { from: "2026-12-10", to: "2026-12-10" };
    expect((await client.calendar.events(day)).map((e) => e.id)).toContain(created.id);
    const allDay = await client.calendar.createPersonal({ title: "Trip", date: "2026-12-11" });
    expect(allDay.allDay).toBe(true);
  });

  it("rejects a bad range, an empty title and a bad time", async () => {
    const client = createFakeClient();
    await expect(
      client.calendar.events({ from: "2026-12-10", to: "2026-12-09" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      client.calendar.events({ from: "2026-12-10", to: "2027-12-10" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      client.calendar.createPersonal({ title: "   ", date: "2026-12-10" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      client.calendar.createPersonal({ title: "Late", date: "2026-12-10", time: "25:00" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("resets a person's feed link so the old one stops working", async () => {
    const client = createFakeClient();
    const before = CalendarFeedLink.parse(await client.calendar.feedLink());
    const after = CalendarFeedLink.parse(await client.calendar.resetFeed());
    expect(after.url).not.toBe(before.url);
    expect((await client.calendar.feedLink()).url).toBe(after.url);
  });
});

describe("calendar feeds", () => {
  const as = (id: string) => createFakeClient({ getViewerId: () => id });

  it("gives a parent their children's class dates, named, with no grades", async () => {
    const feed = await as(DEMO.parent).calendar.feed({ scope: "me" });
    expect(feed.ics).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(feed.ics).toContain("SUMMARY:Abdur-Rahman: ");
    expect(feed.ics).not.toMatch(/score|grade:|%/i);
  });

  it("keeps student names out of the public feed", async () => {
    const data = generateDataset();
    const feed = await as(DEMO.parent).calendar.feed({ scope: "public" });
    for (const s of data.people.filter((p) => hasRole(p, "student")))
      expect(feed.ics).not.toContain(`${s.givenName} ${s.familyName}`);
  });

  it("lets only people in a class read its feed", async () => {
    const data = generateDataset();
    const notMine = data.sections.find((s) => !s.teacherIds.includes(DEMO.teacher))!;
    await expect(
      as(DEMO.teacher).calendar.feed({ scope: "section", sectionId: notMine.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("siblings in one class with their own due dates (issue 309)", () => {
  // The personal feed starts 30 days back, so the work is due after this.
  const range = { from: "2026-11-10", to: "2027-01-17" };
  /** Two children of one parent in one class, and posted work there due inside the range. */
  function siblings() {
    const data = generateDataset();
    for (const g of data.guardianships) {
      const kids = data.guardianships
        .filter((x) => x.guardianId === g.guardianId)
        .map((x) => x.studentId);
      for (const section of data.sections) {
        const [a, b] = kids.filter((k) => section.studentIds.includes(k));
        const work = data.lineItems.find(
          (li) =>
            li.sectionId === section.id &&
            li.kind !== "test" &&
            li.assignedAt.slice(0, 10) <= data.today &&
            li.dueAt.slice(0, 10) >= range.from &&
            li.dueAt.slice(0, 10) <= "2027-01-10" &&
            data.events.some((e) => e.id === `due-${li.id}`),
        );
        if (a && b && work) {
          const name = (id: string) => data.people.find((p) => p.id === id)!.givenName;
          return { parent: g.guardianId, a, b, aName: name(a), bName: name(b), section, work };
        }
      }
    }
    throw new Error("no siblings share a class with homework due");
  }

  async function setUp() {
    const s = siblings();
    let viewerId: string = s.section.teacherIds[0]!;
    const client = createFakeClient({ getViewerId: () => viewerId });
    const as = (id: string) => {
      viewerId = id;
      return client;
    };
    // The older child gets a later date; the younger keeps the class's.
    await as(s.section.teacherIds[0]!).assignments.setDueDate({
      assignmentId: s.work.id,
      studentId: s.a,
      dueAt: "2027-01-14T23:59:00",
    });
    return { ...s, as, classDay: s.work.dueAt.slice(0, 10) };
  }

  it("shows each child's work on their own day, together and one at a time", async () => {
    const { as, parent, a, b, work, classDay } = await setUp();
    const days = async (studentId?: string) =>
      (await as(parent).calendar.events({ ...range, studentId }))
        .filter((e) => e.id.startsWith(`due-${work.id}`))
        .map((e) => e.startsAt.slice(0, 10))
        .toSorted();
    expect(await days()).toEqual([classDay, "2027-01-14"].toSorted());
    // Each copy says which child it is for, so the calendar files it under that child only.
    const forWhom = (await as(parent).calendar.events(range))
      .filter((e) => e.id.startsWith(`due-${work.id}`))
      .map((e) => [e.startsAt.slice(0, 10), e.studentIds]);
    expect(Object.fromEntries(forWhom)).toEqual({ [classDay]: [b], "2027-01-14": [a] });
    expect(await days(a)).toEqual(["2027-01-14"]);
    expect(await days(b)).toEqual([classDay]);
    const ids = (await as(parent).calendar.events(range)).map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("names each child on their own day in the parent's feed", async () => {
    const { as, parent, aName, bName, work } = await setUp();
    const { ics } = await as(parent).calendar.feed({ scope: "me" });
    const events = ics
      .replaceAll(/\r\n[ \t]/g, "")
      .split("BEGIN:VEVENT")
      .slice(1);
    const dayOf = (name: string) =>
      events
        .filter((e) => new RegExp(`UID:due-${work.id}[:-]`).test(e))
        .filter((e) => e.includes(`SUMMARY:${name}: `))
        .map((e) => /DTSTART[^:]*:(\d{8})/.exec(e)?.[1]);
    // Feed times are UTC, so compare days rather than name them: one each, the older child's later.
    const [aDay, ...aMore] = dayOf(aName);
    const [bDay, ...bMore] = dayOf(bName);
    expect([aMore, bMore]).toEqual([[], []]);
    expect(aDay! > bDay!).toBe(true);
  });
});

describe("a teacher whose child is in their class (issue 309)", () => {
  const range = { from: "2026-11-10", to: "2027-01-17" };

  it("still sees the class's date when the child has their own", async () => {
    const data = generateDataset();
    const kids = data.guardianships
      .filter((g) => g.guardianId === DEMO.teacherParent)
      .map((g) => g.studentId);
    const section = data.sections.find(
      (s) =>
        s.teacherIds.includes(DEMO.teacherParent) && s.studentIds.some((id) => kids.includes(id)),
    )!;
    const kid = kids.find((id) => section.studentIds.includes(id))!;
    const work = data.lineItems.find(
      (li) =>
        li.sectionId === section.id &&
        li.assignedAt.slice(0, 10) <= data.today &&
        li.dueAt.slice(0, 10) >= range.from &&
        li.dueAt.slice(0, 10) <= "2027-01-10" &&
        data.events.some((e) => e.id === `due-${li.id}`),
    )!;
    let viewerId: string = DEMO.principal;
    const client = createFakeClient({ getViewerId: () => viewerId });
    await client.assignments.setDueDate({
      assignmentId: work.id,
      studentId: kid,
      dueAt: "2027-01-14T23:59:00",
    });
    viewerId = DEMO.teacherParent;
    const copies = (await client.calendar.events(range))
      .filter((e) => e.id.startsWith(`due-${work.id}`))
      .map((e) => [e.startsAt.slice(0, 10), e.studentIds]);
    // The class's date is for none of the teacher's children; the child's own date names the child.
    expect(Object.fromEntries(copies)).toEqual({
      [work.dueAt.slice(0, 10)]: [],
      "2027-01-14": [kid],
    });
  });
});
