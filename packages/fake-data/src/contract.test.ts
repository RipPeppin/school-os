// Contract test: the fake implementation must return exactly what the contract promises.
// shortcut: runs in-process against the fake only; move into a shared suite over HTTP (OpenAPILink) when a real server exists.
import { describe, expect, it } from "vitest";
import { Class, Person, RosterEntry, School, TodoItem, UpcomingEvent } from "@school-os/contract";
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
