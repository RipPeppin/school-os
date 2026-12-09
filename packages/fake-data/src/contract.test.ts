// Contract test: the fake implementation must return exactly what the contract promises.
// shortcut: runs in-process against the fake only; move into a shared suite over HTTP (OpenAPILink) when a real server exists.
import { describe, expect, it } from "vitest";
import { Class, Person, RosterEntry, School } from "@school-os/contract";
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

  it("answers NOT_FOUND for an unknown class", async () => {
    await expect(client.classes.roster({ classId: "cls_missing" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("generates the same school from the same seed", () => {
    expect(generateSchool(7)).toEqual(generateSchool(7));
  });
});
