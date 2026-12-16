import * as z from "zod";
import { holds } from "../abilities.ts";
import type { ViewerFacts } from "../access.ts";
import { apiErrors } from "../errors.ts";
import { api } from "../procedure.ts";
import { SchoolScoped } from "../record.ts";
import { hasRole, Person, PersonId } from "../schemas.ts";

/**
 * A kind of group, set by the school (issue 483). `private` kinds, such as support groups, say
 * something about a student's needs: only the people who run the group, and those who already see
 * a student, see that the student is in one (docs/privacy.md).
 */
export const GroupKind = z.object({
  id: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(60),
  private: z.boolean(),
});
export type GroupKind = z.infer<typeof GroupKind>;

/** What a school starts with; it renames, adds or removes kinds in its settings. */
export const DEFAULT_GROUP_KINDS = [
  { id: "support", name: "Support", private: true },
  { id: "activity", name: "Activity", private: false },
  { id: "programme", name: "Programme", private: false },
] as const satisfies GroupKind[];

/** When a group meets, in the school's time, as a class does (Section). */
export const GroupSchedule = z
  .object({
    /** 1 = Monday … 7 = Sunday. */
    days: z.array(z.number().int().min(1).max(7)).min(1),
    /** Minutes after midnight. */
    startsAt: z.number().int().min(0).max(1439),
    endsAt: z.number().int().min(1).max(1440),
    room: z.string().trim().max(60).optional(),
    // A real date, not any text: the calendar counts days from these (issue 510).
    startsOn: z.iso.date().optional(),
    endsOn: z.iso.date().optional(),
  })
  .refine((s) => s.endsAt > s.startsAt, {
    message: "It must end after it starts.",
    path: ["endsAt"],
  })
  .refine((s) => !s.startsOn || !s.endsOn || s.endsOn >= s.startsOn, {
    message: "The last day can't be before the first.",
    path: ["endsOn"],
  });
export type GroupSchedule = z.infer<typeof GroupSchedule>;

/**
 * A group that isn't a class (issue 483): reading intervention, a team, a club, a Hifdh circle. It
 * can span grades and classes. Students are its members; staff run it; the owner answers for it.
 */
export const StudentGroup = SchoolScoped.extend({
  name: z.string().trim().min(1).max(80),
  kindId: z.string(),
  ownerId: PersonId,
  studentIds: z.array(PersonId),
  staffIds: z.array(PersonId),
  schedule: GroupSchedule.nullable(),
});
export type StudentGroup = z.infer<typeof StudentGroup>;

/** Who a group names, with no contact details: a family reading a group sees names only. */
export const GroupPerson = Person.pick({
  id: true,
  givenName: true,
  familyName: true,
  arabicName: true,
  roles: true,
  gradeLevel: true,
  title: true,
});
export type GroupPerson = z.infer<typeof GroupPerson>;

/** May this person make, change and delete groups and set the kinds? A school gives it through staff roles. */
export const mayManageGroups = (person: ViewerFacts["person"]) => holds(person, "manageGroups");

/**
 * The part of a group this viewer may see, or undefined (docs/privacy.md, issue 483). The people
 * who run it, and those who manage groups, see it all. Anyone else sees only the students they
 * already see (`seesStudent`), and only a group with one of them in it, except that teachers and
 * people who see every student see the whole of an open kind's group. A kind the school has since removed counts as private.
 */
export function groupFor(
  v: ViewerFacts,
  group: StudentGroup,
  kind: GroupKind | undefined,
  seesStudent: (id: PersonId) => boolean,
): StudentGroup | undefined {
  const me = v.person.id;
  if (group.ownerId === me || group.staffIds.includes(me) || mayManageGroups(v.person))
    return group;
  const open = kind?.private === false;
  if (open && (hasRole(v.person, "teacher") || holds(v.person, "viewStudents"))) return group;
  const studentIds = group.studentIds.filter(seesStudent);
  return studentIds.length > 0 ? { ...group, studentIds } : undefined;
}

const GroupInput = StudentGroup.omit({ schoolId: true }).partial({ id: true });

export const groupsProcedures = {
  list: api
    .route({
      method: "GET",
      path: "/groups",
      summary:
        "Groups that aren't classes, as far as the viewer may see each (issue 483), the school's kinds, and the people they name",
    })
    .output(
      z.object({
        groups: z.array(StudentGroup),
        kinds: z.array(GroupKind),
        /** Everyone the groups name; for someone who manages groups, every student and staff member to pick from. */
        people: z.array(GroupPerson),
      }),
    ),
  save: api
    .route({
      method: "POST",
      path: "/groups",
      summary: "Make a group, or change one by its id. Needs manageGroups; logged (issue 483)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(GroupInput)
    .output(StudentGroup),
  delete: api
    .route({
      method: "DELETE",
      path: "/groups/{id}",
      summary: "Delete a group. Needs manageGroups; logged (issue 483)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ id: z.string() }))
    .output(z.object({ ok: z.boolean() })),
  saveKinds: api
    .route({
      method: "PUT",
      path: "/groups/kinds",
      summary:
        "Set the school's group kinds. Needs manageGroups; a kind still in use can't be removed; logged (issue 483)",
    })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(z.object({ kinds: z.array(GroupKind).min(1).max(20) }))
    .output(z.object({ kinds: z.array(GroupKind) })),
};
