// Contract test: the fake implementation must return exactly what the contract promises.
// shortcut: runs in-process against the fake only; move into a shared suite over HTTP (OpenAPILink) when a real server exists.
import { describe, expect, it } from "vitest";
import {
  Board,
  BoardCard,
  BoardColumn,
  CalendarEvent,
  CalendarFeedLink,
  Class,
  LegacyPerson,
  LegacySchool,
  Person,
  RecipientClass,
  RosterEntry,
  School,
  ThreadWithPeople,
} from "@school-os/contract";
import { DEMO, createFakeClient, generateSchool, generateDataset } from "./index.ts";

describe("core follows the View as switch", () => {
  const as = (id: string) => createFakeClient({ getViewerId: () => id });

  it("signs in as the demo teacher by default, in the same school as the older screens", async () => {
    const client = createFakeClient();
    const { person, school, students } = await client.core.me();
    expect(Person.parse(person).id).toBe(DEMO.teacher);
    expect(School.parse(school).id).toBe((await client.school.current()).schoolId);
    expect((await client.people.me()).id).toBe(person.id);
    expect(students).toEqual([]);
  });

  it("gives a parent their children and a student themself", async () => {
    const parent = await as(DEMO.parent).core.me();
    expect(parent.students.map((s) => s.id).sort()).toEqual(
      [DEMO.student612, DEMO.studentHigh, DEMO.studentK5].sort(),
    );
    const student = await as(DEMO.student612).core.me();
    expect(student.students.map((s) => s.id)).toEqual([DEMO.student612]);
  });

  it("offers every demo person, each with a valid role", async () => {
    const viewers = await createFakeClient().core.viewers();
    expect(viewers.map((v) => v.id)).toEqual(Object.values(DEMO));
    const principal = viewers.find((v) => v.id === DEMO.principal);
    expect(principal?.permissions).toEqual(["principal"]);
  });

  it("saves the language on the account", async () => {
    const client = as(DEMO.parent);
    await client.core.setLanguage({ language: "ar" });
    expect((await client.core.me()).person.language).toBe("ar");
  });

  it("refuses an unknown viewer", async () => {
    await expect(as("nobody").core.me()).rejects.toThrow(/unauthorized/i);
  });
});

describe("messaging shows each person only the threads they are in", () => {
  // One school for the whole block, as with View as: what one person does, the next one sees.
  let viewer: string = DEMO.teacher;
  const client = createFakeClient({ getViewerId: () => viewer });
  const as = (id: string) => {
    viewer = id;
    return client;
  };

  it("lists a person's threads newest first, with everyone in them resolved", async () => {
    for (const id of Object.values(DEMO)) {
      const threads = (await as(id).messaging.threads()).map((t) => ThreadWithPeople.parse(t));
      for (const t of threads) {
        expect(t.participantIds).toContain(id);
        expect(t.participants.map((p) => p.id)).toEqual(t.participantIds);
      }
      const times = threads.map((t) => t.messages.at(-1)!.sentAt);
      expect(times).toEqual([...times].sort().reverse());
    }
    const teacher = await as(DEMO.teacher).messaging.threads();
    expect(teacher.length).toBeGreaterThan(4);
    expect(teacher.some((t) => t.archived) && teacher.some((t) => t.starred)).toBe(true);
    expect(await as(DEMO.billing).messaging.threads()).toEqual([]);
  });

  it("keeps read, star and archive per person", async () => {
    const unread = (await as(DEMO.parent).messaging.threads()).find(
      (t) => t.id === "thread-missing-work",
    )!;
    expect(unread.unread).toBe(true);
    await as(DEMO.parent).messaging.update({ threadId: unread.id, unread: false, starred: true });
    await as(DEMO.parent).messaging.update({ threadId: unread.id, archived: true });
    const after = (await as(DEMO.parent).messaging.threads()).find((t) => t.id === unread.id)!;
    expect([after.unread, after.starred, after.archived]).toEqual([false, true, true]);
    const theirs = (await as(DEMO.teacher).messaging.threads()).find((t) => t.id === unread.id)!;
    expect([theirs.starred, theirs.archived]).toEqual([false, false]);
    // Marking unread works even when you wrote last.
    await as(DEMO.teacher).messaging.update({ threadId: unread.id, unread: true });
    expect(
      (await as(DEMO.teacher).messaging.threads()).find((t) => t.id === unread.id)!.unread,
    ).toBe(true);
  });

  it("puts a reply at the end and brings the thread back to everyone's inbox", async () => {
    await as(DEMO.parent).messaging.update({ threadId: "thread-geometry", archived: true });
    const t = await as(DEMO.teacher).messaging.send({ threadId: "thread-geometry", body: "Hi" });
    expect(t.messages.at(-1)).toMatchObject({ authorId: DEMO.teacher, body: "Hi" });
    const theirs = (await as(DEMO.parent).messaging.threads()).find((x) => x.id === t.id)!;
    expect([theirs.unread, theirs.archived]).toEqual([true, false]);
  });

  it("refuses threads the person is not in, as if they did not exist", async () => {
    await expect(
      as(DEMO.office).messaging.send({ threadId: "thread-geometry", body: "x" }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      as(DEMO.office).messaging.update({ threadId: "nope", starred: true }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("offers a teacher their own classes, the office every class, and parents none", async () => {
    const teacher = (await as(DEMO.teacher).messaging.recipients()).map((r) =>
      RecipientClass.parse(r),
    );
    expect(teacher.map((r) => r.section.courseName)).toContain("Geometry");
    expect(teacher.map((r) => r.section.courseName)).not.toContain("Biology");
    expect((await as(DEMO.office).messaging.recipients()).length).toBeGreaterThan(teacher.length);
    expect(await as(DEMO.parent).messaging.recipients()).toEqual([]);
    expect(await as(DEMO.billing).messaging.recipients()).toEqual([]);
    for (const s of teacher.flatMap((r) => r.students))
      expect(s.guardians.length).toBeGreaterThan(0);
  });

  it("starts one conversation per family, so families never see each other", async () => {
    const geometry = (await as(DEMO.teacher).messaging.recipients()).find(
      (r) => r.section.courseName === "Geometry",
    )!;
    const picked = geometry.students.slice(0, 3);
    const threads = await as(DEMO.teacher).messaging.start({
      sectionId: geometry.section.id,
      studentIds: picked.map((s) => s.student.id),
      subject: "Project",
      body: "Due Friday.",
    });
    expect(threads.length).toBeGreaterThanOrEqual(picked.length);
    const families = threads.map((t) => t.participantIds.filter((id) => id !== DEMO.teacher));
    expect(new Set(families.flat()).size).toBe(families.flat().length);
    for (const t of threads) expect(t.sectionName).toBe("Geometry");
    await expect(
      as(DEMO.teacher).messaging.start({
        sectionId: geometry.section.id,
        studentIds: [DEMO.studentK5],
        subject: "x",
        body: "x",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      as(DEMO.parent).messaging.start({
        sectionId: geometry.section.id,
        studentIds: [DEMO.studentHigh],
        subject: "x",
        body: "x",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("fake data answers the contract", () => {
  const client = createFakeClient();

  it("returns the school and the signed-in teacher", async () => {
    const school = LegacySchool.parse(await client.school.current());
    const me = LegacyPerson.parse(await client.people.me());
    expect(me.schoolId).toBe(school.schoolId);
    expect(me.kind).toBe("staff");
  });

  it("returns a roster of students for each class the teacher teaches", async () => {
    const classes = (await client.classes.mine()).map((c) => Class.parse(c));
    expect(classes.length).toBeGreaterThan(0);
    for (const c of classes) {
      const roster = await client.classes.roster({ classId: c.id });
      expect(roster.class.id).toBe(c.id);
      expect(roster.students.length).toBeGreaterThan(0);
      for (const entry of roster.students) {
        RosterEntry.parse(entry);
        expect(entry.person.kind).toBe("student");
        expect(entry.enrolment.classId).toBe(c.id);
      }
    }
  });

  it("answers NOT_FOUND for an unknown class", async () => {
    await expect(client.classes.roster({ classId: "cls_missing" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("lists staff only", async () => {
    const staff = (await client.people.staff()).map((p) => LegacyPerson.parse(p));
    expect(staff.length).toBeGreaterThan(1);
    for (const p of staff) expect(p.kind).toBe("staff");
  });

  describe("project boards", () => {
    // Each test gets its own school, because moves change it.
    const open = async () => {
      const api = createFakeClient();
      const [first] = await api.projects.boards.list();
      if (!first) throw new Error("no boards");
      const get = () => api.projects.boards.get({ boardId: first.id });
      return { api, get, first };
    };
    const order = (cards: BoardCard[], columnId: string) =>
      cards.filter((c) => c.columnId === columnId).map((c) => c.id);
    const expectConsistent = (cards: BoardCard[]) => {
      for (const columnId of new Set(cards.map((c) => c.columnId))) {
        const positions = cards.filter((c) => c.columnId === columnId).map((c) => c.position);
        expect(positions).toEqual(positions.map((_, i) => i));
      }
    };

    it("returns boards, columns and cards that match the contract", async () => {
      const { get, first } = await open();
      const { board, columns, cards } = await get();
      Board.parse(board);
      expect(columns.map((c) => BoardColumn.parse(c).name)).toEqual([
        "To do",
        "Doing",
        "Waiting",
        "Done",
      ]);
      for (const c of cards) expect(BoardCard.parse(c).schoolId).toBe(board.schoolId);
      expect(first.openCards).toBe(cards.length);
      expectConsistent(cards);
    });

    it("moves a card within and between columns and keeps order consistent", async () => {
      const { api, get } = await open();
      const { columns, cards } = await get();
      const [todo, doing] = columns;
      if (!todo || !doing) throw new Error("missing columns");
      const before = order(cards, todo.id);
      const last = before.at(-1) ?? "";

      // Within a column: last card to the top.
      await api.projects.cards.move({ cardId: last, columnId: todo.id, position: 0 });
      let after = (await get()).cards;
      expect(order(after, todo.id)).toEqual([last, ...before.slice(0, -1)]);
      expectConsistent(after);

      // Between columns: into the middle of another column; a too-large position goes last.
      const doingBefore = order(after, doing.id);
      await api.projects.cards.move({ cardId: last, columnId: doing.id, position: 1 });
      after = (await get()).cards;
      expect(order(after, doing.id)).toEqual([doingBefore[0], last, ...doingBefore.slice(1)]);
      expect(order(after, todo.id)).toEqual(before.slice(0, -1));
      expectConsistent(after);

      await api.projects.cards.move({ cardId: last, columnId: todo.id, position: 99 });
      after = (await get()).cards;
      expect(order(after, todo.id)).toEqual(before);
      expectConsistent(after);
    });

    it("adds, edits and archives cards, and closes the gap", async () => {
      const { api, get } = await open();
      const { columns } = await get();
      const columnId = columns[0]?.id ?? "";
      const card = await api.projects.cards.create({
        columnId,
        title: "Book the bus",
        description: "",
        assigneeId: null,
        dueOn: "2026-03-01",
        labels: ["event"],
      });
      expect(order((await get()).cards, columnId).at(-1)).toBe(card.id);
      const edited = await api.projects.cards.update({ cardId: card.id, title: "Book two buses" });
      expect(edited.title).toBe("Book two buses");
      const first = order((await get()).cards, columnId)[0] ?? "";
      await api.projects.cards.update({ cardId: first, archived: true });
      const after = (await get()).cards;
      expect(after.some((c) => c.id === first)).toBe(false);
      expectConsistent(after);
    });

    it("refuses to move a card to another board's column", async () => {
      const { api, get } = await open();
      const { cards } = await get();
      const other = (await api.projects.boards.list())[1];
      const { columns } = await api.projects.boards.get({ boardId: other?.id ?? "" });
      await expect(
        api.projects.cards.move({
          cardId: cards[0]?.id ?? "",
          columnId: columns[0]?.id ?? "",
          position: 0,
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });

  it("generates the same school from the same seed", () => {
    const today = new Date("2026-01-05T00:00:00Z");
    expect(generateSchool(7, today)).toEqual(generateSchool(7, today));
  });
});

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
    const kids: string[] = [DEMO.studentK5, DEMO.student612, DEMO.studentHigh];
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
    for (const s of data.people.filter((p) => p.role === "student"))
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
