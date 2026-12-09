// Contract test: the fake implementation must return exactly what the contract promises.
// shortcut: runs in-process against the fake only; move into a shared suite over HTTP (OpenAPILink) when a real server exists.
import { describe, expect, it } from "vitest";
import {
  Board,
  BoardCard,
  BoardColumn,
  CalendarEvent,
  CalendarFeed,
  Class,
  Conversation,
  LegacyPerson,
  LegacySchool,
  Message,
  Person,
  Recipient,
  RosterEntry,
  School,
  TodoItem,
  UpcomingEvent,
} from "@school-os/contract";
import { DEMO, createFakeClient, generateSchool } from "./index.ts";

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

  it("returns an agenda for the teacher's own classes, soonest first", async () => {
    const mine = new Set((await client.classes.mine()).map((c) => c.id));
    const { todo, upcoming } = await client.agenda.mine();
    expect(todo.length).toBeGreaterThan(0);
    expect(upcoming.length).toBeGreaterThan(0);
    for (const t of todo) expect(mine.has(TodoItem.parse(t).classId)).toBe(true);
    for (const e of upcoming) expect(mine.has(UpcomingEvent.parse(e).classId)).toBe(true);
    expect(todo.map((t) => t.dueAt)).toEqual(todo.map((t) => t.dueAt).toSorted());
    expect(upcoming.map((e) => e.startsAt)).toEqual(upcoming.map((e) => e.startsAt).toSorted());
  });

  it("returns calendar events in the range, soonest first, for the teacher's classes", async () => {
    const mine = new Set((await client.classes.mine()).map((c) => c.id));
    const from = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const to = new Date(Date.now() + 60 * 86_400_000).toISOString();
    const events = (await client.calendar.events({ from, to })).map((e) => CalendarEvent.parse(e));
    expect(new Set(events.map((e) => e.kind))).toEqual(new Set(["assignment", "class", "school"]));
    for (const e of events) {
      expect(e.startsAt >= from && e.startsAt < to).toBe(true);
      expect(e.classId === undefined ? e.kind === "school" : mine.has(e.classId)).toBe(true);
    }
    expect(events.map((e) => e.startsAt)).toEqual(events.map((e) => e.startsAt).toSorted());
  });

  it("saves a personal event and shows it in its range", async () => {
    const c = createFakeClient();
    const startsAt = new Date(Date.now() + 86_400_000).toISOString();
    const created = CalendarEvent.parse(
      await c.calendar.createPersonal({ title: "  Dentist  ", startsAt, allDay: false }),
    );
    expect(created).toMatchObject({ kind: "personal", title: "Dentist", startsAt });
    const day = await c.calendar.events({
      from: new Date(Date.parse(startsAt) - 1).toISOString(),
      to: new Date(Date.parse(startsAt) + 1).toISOString(),
    });
    expect(day.map((e) => e.id)).toContain(created.id);
  });

  it("rejects a bad range and an empty title", async () => {
    const now = new Date().toISOString();
    await expect(client.calendar.events({ from: now, to: now })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      client.calendar.events({
        from: now,
        to: new Date(Date.now() + 365 * 86_400_000).toISOString(),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      client.calendar.createPersonal({ title: "   ", startsAt: now, allDay: true }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("resets the feed link so the old one stops working", async () => {
    const c = createFakeClient();
    const before = CalendarFeed.parse(await c.calendar.feed());
    const after = CalendarFeed.parse(await c.calendar.resetFeed());
    expect(after.url).not.toBe(before.url);
    expect((await c.calendar.feed()).url).toBe(after.url);
  });

  it("answers NOT_FOUND for an unknown class", async () => {
    await expect(client.classes.roster({ classId: "cls_missing" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("lists the teacher's conversations by folder, newest first", async () => {
    const me = await client.people.me();
    const inbox = (await client.messages.list({})).map((c) => Conversation.parse(c));
    expect(inbox.length).toBeGreaterThan(0);
    const times = inbox.map((c) => c.lastMessage.sentAt);
    expect(times).toEqual(times.toSorted().toReversed());
    for (const c of inbox) {
      expect(c.archived).toBe(false);
      expect(c.participants.map((p) => p.id)).toContain(me.id);
      // At most one family per conversation, so no two students' families share one.
      expect(c.participants.filter((p) => p.kind === "student").length).toBeLessThanOrEqual(1);
    }
    const unread = await client.messages.list({ folder: "unread" });
    expect(unread.every((c) => c.unread)).toBe(true);
    expect((await client.messages.unreadCount()).count).toBe(unread.length);
    expect((await client.messages.list({ folder: "archived" })).length).toBeGreaterThan(0);
    expect((await client.messages.list({ folder: "sent" })).length).toBeGreaterThan(0);
  });

  it("returns a thread oldest first and keeps read, star and archive per person", async () => {
    const [first] = await client.messages.list({});
    if (!first) throw new Error("no conversations");
    const { messages } = await client.messages.get({ conversationId: first.id });
    for (const m of messages) Message.parse(m);
    expect(messages.map((m) => m.sentAt)).toEqual(messages.map((m) => m.sentAt).toSorted());

    const updated = await client.messages.update({
      conversationId: first.id,
      unread: true,
      starred: true,
      archived: true,
    });
    expect(updated).toMatchObject({ unread: true, starred: true, archived: true });
    const archived = await client.messages.list({ folder: "archived" });
    expect(archived.map((c) => c.id)).toContain(first.id);
    await client.messages.update({ conversationId: first.id, archived: false, unread: false });
  });

  it("sends one conversation per family and puts replies at the end", async () => {
    const [cls] = await client.classes.mine();
    if (!cls) throw new Error("no classes");
    const people = (await client.messages.recipients({ classId: cls.id })).map((r) =>
      Recipient.parse(r),
    );
    const guardians = people.filter((r) => r.role === "guardian");
    const students = people.filter((r) => r.role === "student");
    expect(guardians.every((g) => g.child)).toBe(true);
    const a = guardians[0];
    const b = students.find((s) => s.person.id !== a?.child?.id);
    if (!a || !b) throw new Error("not enough people");

    const sent = await client.messages.send({
      classId: cls.id,
      recipientIds: [a.person.id, b.person.id],
      subject: "Trip on Friday",
      body: "Please return the form by Wednesday.",
    });
    expect(sent).toHaveLength(2);
    const reply = await client.messages.reply({ conversationId: sent[0]!.id, body: "Thanks" });
    const thread = await client.messages.get({ conversationId: sent[0]!.id });
    expect(thread.messages.at(-1)).toEqual(reply);
    const inSent = (await client.messages.list({ folder: "sent", q: "trip on friday" })).length;
    expect(inSent).toBe(2);
  });

  it("refuses recipients outside the class and unknown conversations", async () => {
    const [cls] = await client.classes.mine();
    if (!cls) throw new Error("no classes");
    await expect(
      client.messages.send({
        classId: cls.id,
        recipientIds: ["per_nobody"],
        subject: "Hi",
        body: "Hi",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(client.messages.get({ conversationId: "cnv_missing" })).rejects.toMatchObject({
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
