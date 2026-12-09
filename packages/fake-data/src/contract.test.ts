// Contract test: the fake implementation must return exactly what the contract promises.
// shortcut: runs in-process against the fake only; move into a shared suite over HTTP (OpenAPILink) when a real server exists.
import { describe, expect, it } from "vitest";
import {
  CalendarEvent,
  CalendarFeed,
  Class,
  Person,
  RosterEntry,
  School,
  TodoItem,
  UpcomingEvent,
} from "@school-os/contract";
import { createFakeClient, generateSchool } from "./index.ts";

describe("fake data answers the contract", () => {
  const client = createFakeClient();

  it("returns the school and the signed-in teacher", async () => {
    const school = School.parse(await client.school.current());
    const me = Person.parse(await client.people.me());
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

  it("generates the same school from the same seed", () => {
    const today = new Date("2026-01-05T00:00:00Z");
    expect(generateSchool(7, today)).toEqual(generateSchool(7, today));
  });
});
