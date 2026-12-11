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

  it("lets teachers select grades for other section events without exposing personal events", async () => {
    const data = generateDataset();
    const taught = new Set(
      data.sections.filter((s) => s.teacherIds.includes(DEMO.teacher)).map((s) => s.id),
    );
    const taughtGrades = new Set(
      data.sections.filter((s) => s.teacherIds.includes(DEMO.teacher)).map((s) => s.gradeLevel),
    );
    const otherEvent = data.events.find((e) => {
      const { audience } = e;
      if (audience.scope !== "section") return false;
      const section = data.sections.find((s) => s.id === audience.sectionId);
      return (
        section !== undefined &&
        !taught.has(section.id) &&
        !taughtGrades.has(section.gradeLevel) &&
        e.startsAt.slice(0, 10) >= range.from &&
        e.startsAt.slice(0, 10) <= range.to
      );
    });
    if (!otherEvent) throw new Error("Expected an event in another teacher's section");
    const audience = otherEvent.audience;
    if (audience.scope !== "section") throw new Error("Expected a section event");
    const otherSection = data.sections.find((s) => s.id === audience.sectionId);
    if (!otherSection) throw new Error("Expected the event's section");
    const anotherOtherEvent = data.events.find((event) => {
      const eventAudience = event.audience;
      if (eventAudience.scope !== "section" || event.startsAt.slice(0, 10) < range.from)
        return false;
      const section = data.sections.find((s) => s.id === eventAudience.sectionId);
      return (
        section !== undefined &&
        !taught.has(section.id) &&
        section.gradeLevel !== otherSection.gradeLevel &&
        event.startsAt.slice(0, 10) <= range.to
      );
    });
    if (!anotherOtherEvent) throw new Error("Expected an event in a second other grade");
    const anotherAudience = anotherOtherEvent.audience;
    if (anotherAudience.scope !== "section")
      throw new Error("Expected an event in a second other grade");
    const anotherOtherSection = data.sections.find((s) => s.id === anotherAudience.sectionId);
    if (!anotherOtherSection) throw new Error("Expected the second event's section");

    const teacher = as(DEMO.teacher);
    expect((await teacher.calendar.events(range)).map((e) => e.id)).not.toContain(otherEvent.id);
    const availableGrades = await teacher.calendar.otherGrades();
    expect(availableGrades).toContain(otherSection.gradeLevel);
    expect(availableGrades).toContain(anotherOtherSection.gradeLevel);
    expect(availableGrades).toEqual([...availableGrades].toSorted((a, b) => a - b));

    const selected = await teacher.calendar.events({
      ...range,
      otherSectionGrades: [otherSection.gradeLevel],
    });
    expect(selected.map((e) => e.id)).toContain(otherEvent.id);
    const otherSectionEvents = selected.flatMap((event) => {
      const eventAudience = event.audience;
      if (eventAudience.scope !== "section" || taught.has(eventAudience.sectionId)) return [];
      return [data.sections.find((s) => s.id === eventAudience.sectionId)];
    });
    expect(
      otherSectionEvents.every((section) => section?.gradeLevel === otherSection.gradeLevel),
    ).toBe(true);
    const selectedTwoGrades = await teacher.calendar.events({
      ...range,
      otherSectionGrades: [otherSection.gradeLevel, anotherOtherSection.gradeLevel],
    });
    expect(selectedTwoGrades.map((e) => e.id)).toContain(otherEvent.id);
    expect(selectedTwoGrades.map((e) => e.id)).toContain(anotherOtherEvent.id);
    const twoGradeSections = selectedTwoGrades.flatMap((event) => {
      const eventAudience = event.audience;
      if (eventAudience.scope !== "section" || taught.has(eventAudience.sectionId)) return [];
      return [data.sections.find((s) => s.id === eventAudience.sectionId)];
    });
    expect(
      twoGradeSections.every(
        (section) =>
          section?.gradeLevel === otherSection.gradeLevel ||
          section?.gradeLevel === anotherOtherSection.gradeLevel,
      ),
    ).toBe(true);

    const otherTeacher = otherSection?.teacherIds[0];
    if (!otherTeacher) throw new Error("Expected the other section to have a teacher");
    const personal = await as(otherTeacher).calendar.createPersonal({
      title: "Private event",
      date: "2026-12-10",
    });
    expect(
      (
        await teacher.calendar.events({
          ...range,
          otherSectionGrades: [otherSection.gradeLevel],
        })
      ).map((e) => e.id),
    ).not.toContain(personal.id);
    await expect(
      as(DEMO.parent).calendar.events({
        ...range,
        otherSectionGrades: [otherSection.gradeLevel],
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(as(DEMO.parent).calendar.otherGrades()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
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
