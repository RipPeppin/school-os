// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import { hasRole, type Person, PersonId, type StudentGroup } from "@school-os/contract";
import { SCHOOL_ID, DEMO } from "./base.ts";

/**
 * Groups that aren't classes, one of each starting kind (issue 483). The reading group is a support
 * group: the demo parent's K–5 child is in it, so privacy tests can see what other families don't.
 */
export function buildGroups(people: Person[]): StudentGroup[] {
  const students = (from: number, to: number, count: number) =>
    people
      .filter(
        (p) =>
          hasRole(p, "student") &&
          p.gradeLevel !== undefined &&
          p.gradeLevel >= from &&
          p.gradeLevel <= to,
      )
      .slice(0, count)
      .map((p) => p.id);
  const withDemo = (id: PersonId, ids: PersonId[]) => [id, ...ids.filter((x) => x !== id)];
  return [
    {
      id: "group-reading",
      schoolId: SCHOOL_ID,
      name: "Reading intervention",
      kindId: "support",
      ownerId: DEMO.homeroomTeacher,
      studentIds: withDemo(DEMO.studentK5, students(1, 3, 4)),
      staffIds: [DEMO.homeroomTeacher],
      schedule: { days: [2, 4], startsAt: 9 * 60, endsAt: 9 * 60 + 40, room: "Library" },
      takesAttendance: false,
    },
    {
      id: "group-soccer",
      schoolId: SCHOOL_ID,
      name: "Soccer team",
      kindId: "activity",
      ownerId: DEMO.teacher,
      studentIds: withDemo(DEMO.student612, students(6, 8, 10)),
      staffIds: [DEMO.teacher],
      schedule: {
        days: [1, 3],
        startsAt: 15 * 60 + 30,
        endsAt: 17 * 60,
        room: "Field",
        startsOn: "2026-09-01",
        endsOn: "2027-05-28",
      },
      // Waits for the school to let groups take attendance, which is off at first (issue 511).
      takesAttendance: true,
    },
    {
      id: "group-hifdh",
      schoolId: SCHOOL_ID,
      name: "Hifdh circle",
      kindId: "programme",
      ownerId: PersonId.parse("staff-homeroom-0"),
      studentIds: students(4, 8, 6),
      staffIds: [PersonId.parse("staff-homeroom-0")],
      schedule: null,
      takesAttendance: false,
    },
  ];
}
