import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarEvent } from "@school-os/contract";
import {
  calendarKeys,
  eventsOn,
  firstShownOn,
  storedOtherTeacherGrades,
  storeOtherTeacherGrades,
  type CalendarScope,
} from "./calendar-model.ts";

const event = (over: Record<string, unknown>) =>
  CalendarEvent.parse({
    id: "e-1",
    schoolId: "school-1",
    title: "Test",
    startsAt: "2026-12-09T09:00:00",
    endsAt: "2026-12-09T10:00:00",
    allDay: false,
    audience: { scope: "school" },
    kind: "event",
    ...over,
  });

const staff: CalendarScope = { byChild: false, sections: [], students: [] };
const parent: CalendarScope = {
  byChild: true,
  sections: [{ id: "s-math", studentIds: ["kid-a", "kid-b"] }],
  students: [
    { id: "kid-a", gradeLevel: 4 },
    { id: "kid-b", gradeLevel: 6 },
  ],
};

describe("calendar keys", () => {
  it("puts personal events on the personal calendar", () => {
    expect(calendarKeys(event({ ownerId: "p-1", kind: "personal" }), staff)).toEqual(["personal"]);
  });

  it("files class events by class for staff and by child for parents", () => {
    const test = event({ audience: { scope: "section", sectionId: "s-math" } });
    expect(calendarKeys(test, staff)).toEqual(["section:s-math"]);
    expect(calendarKeys(test, parent)).toEqual(["student:kid-a", "student:kid-b"]);
  });

  it("files work on a child's own due date under that child only (issue 309)", () => {
    const due = event({
      audience: { scope: "section", sectionId: "s-math" },
      kind: "due",
      studentIds: ["kid-b"],
    });
    expect(calendarKeys(due, parent)).toEqual(["student:kid-b"]);
    // The class's date a teacher-parent keeps is for none of their children.
    expect(calendarKeys({ ...due, studentIds: [] }, parent)).toEqual(["school"]);
  });

  it("falls back to the school calendar when no child matches", () => {
    const other = event({ audience: { scope: "section", sectionId: "s-art" } });
    expect(calendarKeys(other, parent)).toEqual(["school"]);
    expect(calendarKeys(event({ audience: { scope: "grade", gradeLevel: 9 } }), parent)).toEqual([
      "school",
    ]);
  });

  it("files grade events under the children in that grade", () => {
    const trip = event({ audience: { scope: "grade", gradeLevel: 6 } });
    expect(calendarKeys(trip, parent)).toEqual(["student:kid-b"]);
    expect(calendarKeys(trip, staff)).toEqual(["school"]);
  });
});

describe("events by day", () => {
  const long = event({ startsAt: "2026-12-07T00:00:00", endsAt: "2026-12-10T00:00:00" });

  it("lists a long event on every day it spans", () => {
    expect(eventsOn([long], "2026-12-06")).toEqual([]);
    expect(eventsOn([long], "2026-12-08")).toEqual([long]);
    expect(eventsOn([long], "2026-12-10")).toEqual([long]);
  });

  it("shows a long event in the agenda once, on its first day in range", () => {
    expect(firstShownOn(long, "2026-12-07", "2026-12-01")).toBe(true);
    expect(firstShownOn(long, "2026-12-08", "2026-12-01")).toBe(false);
    expect(firstShownOn(long, "2026-12-08", "2026-12-08")).toBe(true);
  });
});

describe("other teacher grade preferences", () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };

  afterEach(() => {
    values.clear();
    vi.unstubAllGlobals();
  });

  it("stores selected grades separately for each teacher", () => {
    vi.stubGlobal("localStorage", storage);
    storeOtherTeacherGrades("teacher-a", [6, 4, 6]);
    storeOtherTeacherGrades("teacher-b", [8]);

    expect(storedOtherTeacherGrades("teacher-a")).toEqual([4, 6]);
    expect(storedOtherTeacherGrades("teacher-b")).toEqual([8]);
  });

  it("keeps the previous all-grades choice readable and ignores invalid stored data", () => {
    vi.stubGlobal("localStorage", storage);
    values.set("calendar-other-teachers:teacher-a", "true");
    values.set("calendar-other-teachers:teacher-b", "{bad json");

    expect(storedOtherTeacherGrades("teacher-a")).toBe("all");
    expect(storedOtherTeacherGrades("teacher-b")).toBeUndefined();
  });
});
