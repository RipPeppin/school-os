import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { BySection, ByStudent, api } from "../procedure.ts";
import { AuditEntry } from "../audit-entry.ts";
import { RoleGrant, RoleScope, StaffGroup, StaffRole } from "../staff-roles.ts";
import { Ability } from "../abilities.ts";
import { discovery } from "./search.ts";
import {
  CoverGrant,
  Language,
  Notice,
  Person,
  PersonId,
  PrintSettings,
  PushSubscription,
  School,
  Section,
  SectionId,
} from "../schemas.ts";

// A small fixed palette, so every tint has a token that passes contrast in both themes (ADR 0006).
export const ClassColor = z.enum(["blue", "teal", "green", "amber", "rose", "violet"]);

/**
 * A student on a class roster. `custody` tells staff to ask the office before releasing the child
 * or sharing details; the custody notes themselves stay with the office (docs/privacy.md).
 */
export const RosterEntry = Person.extend({ custody: z.literal("askOffice").optional() });

/** A palette search result and where it opens (issue 476). Names only: nothing else about a person. */
const SearchResult = z.discriminatedUnion("kind", [
  Person.pick({
    id: true,
    givenName: true,
    familyName: true,
    arabicName: true,
    gradeLevel: true,
  }).extend({
    kind: z.literal("student"),
    href: z.string(),
  }),
  z.object({ kind: z.literal("class"), id: SectionId, name: z.string(), href: z.string() }),
]);

export type ClassColor = z.infer<typeof ClassColor>;
export type RosterEntry = z.infer<typeof RosterEntry>;

export const coreProcedures = {
  ...discovery,
  me: api
    .route({
      method: "GET",
      path: "/me/context",
      summary: "Who is signed in, their school, and the students they can see",
    })
    .output(
      z.object({
        person: Person,
        school: School,
        /** A parent's children, or the student themself. Empty for staff. */
        students: z.array(Person),
        /** The day the school is on, YYYY-MM-DD. Screens treat it as today. */
        today: z.string(),
        /** Whether `?` and the `g` sequences work for this person (WCAG 2.1.4, issue 475). */
        singleKeyShortcuts: z.boolean(),
      }),
    ),
  viewers: api
    .route({
      method: "GET",
      path: "/dev/viewers",
      summary: "Development only: the people the View as switch offers",
    })
    .output(z.array(Person)),
  setLanguage: api
    .route({
      method: "PUT",
      path: "/me/language",
      summary:
        "Save the signed-in person's language on their account (#25). Only a language the school offers",
    })
    .input(z.object({ language: Language }))
    .errors({ BAD_REQUEST: apiErrors.BAD_REQUEST })
    .output(z.object({ ok: z.boolean() })),
  setSingleKeyShortcuts: api
    .route({
      method: "PUT",
      path: "/me/single-key-shortcuts",
      summary:
        "Turn the signed-in person's single-key shortcuts (`?` and the `g` sequences) on or off (issue 475)",
    })
    .input(z.object({ on: z.boolean() }))
    .output(z.object({ ok: z.boolean() })),
  setPrintSettings: api
    .route({
      method: "PUT",
      path: "/school/print-settings",
      summary:
        "The school's paper size and whether printouts with student details say so (issue 672)",
    })
    .errors({ FORBIDDEN: {} })
    // Only the settings that changed, so two people saving at once don't undo each other.
    .input(PrintSettings.partial())
    .output(z.void()),
  permissions: api
    .route({
      method: "GET",
      path: "/admin/permissions",
      summary:
        "Staff roles, who holds each, teachers and staff with no role yet, and the log of permission changes and cover grants newest first. Needs manageRoles",
    })
    .errors({ FORBIDDEN: {} })
    .output(
      z.object({
        roles: z.array(StaffRole),
        grants: z.array(RoleGrant),
        /** Staff groups, with who is in each today. */
        groups: z.array(StaffGroup.extend({ memberIds: z.array(PersonId) })),
        /** Every class, to limit a role to some of them. */
        sections: z.array(
          Section.pick({ id: true, courseName: true, gradeLevel: true, room: true }),
        ),
        /** Everyone with the admin role: the people who hold staff roles. */
        admins: z.array(Person),
        /** Teachers, and staff an import added with no role yet: who can be given or lose the teacher role (issue 284). */
        staff: z.array(Person),
        log: z.array(AuditEntry),
      }),
    ),
  setTeacher: api
    .route({
      method: "PUT",
      path: "/admin/permissions/{personId}/teacher",
      summary:
        "Give or take the teacher role from a teacher or staff with no role yet. Principal only; logged (issue 284)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ personId: PersonId, teacher: z.boolean() }))
    .output(Person),
  saveRole: api
    .route({
      method: "POST",
      path: "/admin/roles",
      summary:
        "Make a staff role, or change one by its id. Abilities past the privacy table need `confirmed`. Needs manageRoles; logged (issue 380)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      z.object({
        id: z.string().optional(),
        name: StaffRole.shape.name,
        abilities: z.array(Ability),
        confirmed: z.boolean().default(false),
      }),
    )
    .output(StaffRole),
  deleteRole: api
    .route({
      method: "DELETE",
      path: "/admin/roles/{roleId}",
      summary: "Delete a staff role nobody holds. Needs manageRoles; logged (issue 380)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(z.object({ roleId: z.string() }))
    .output(z.object({ ok: z.boolean() })),
  saveGroup: api
    .route({
      method: "POST",
      path: "/admin/groups",
      summary:
        "Make a staff group, or change one by its id: who is in it and the roles they get. Needs manageRoles; logged (issue 382)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(StaffGroup.partial({ id: true }))
    .output(StaffGroup),
  deleteGroup: api
    .route({
      method: "DELETE",
      path: "/admin/groups/{groupId}",
      summary:
        "Delete a staff group; its people lose the roles they had through it. Needs manageRoles; logged (issue 382)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(z.object({ groupId: z.string() }))
    .output(z.object({ ok: z.boolean() })),
  giveRole: api
    .route({
      method: "PUT",
      path: "/admin/roles/{roleId}/people/{personId}",
      summary:
        "Give someone a staff role for the school, some grades or some classes, or change those limits. Needs manageRoles; logged (issue 380)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(z.object({ roleId: z.string(), personId: PersonId, scope: RoleScope }))
    .output(RoleGrant),
  takeRole: api
    .route({
      method: "DELETE",
      path: "/admin/roles/{roleId}/people/{personId}",
      summary:
        "Take a staff role from someone. The last person with full access keeps it. Needs manageRoles; logged (issue 380)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(z.object({ roleId: z.string(), personId: PersonId }))
    .output(z.object({ ok: z.boolean() })),
  sections: api
    .route({
      method: "GET",
      path: "/me/sections",
      summary: "Classes the signed-in person may see: their own, or one child's",
    })
    .errors({ FORBIDDEN: {} })
    .input(ByStudent.partial())
    .output(z.array(Section)),
  roster: api
    .route({
      method: "GET",
      path: "/sections/{sectionId}/roster",
      summary: "Students in a class, for its teachers, the principal and the office",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(BySection)
    .output(z.array(RosterEntry)),
  grantCover: api
    .route({
      method: "POST",
      path: "/sections/{sectionId}/cover",
      summary:
        "Let a substitute see the roster and take the register in a class on these dates. Principal and office; logged",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      z
        .object({
          sectionId: SectionId,
          teacherId: PersonId,
          startsOn: z.iso.date(),
          endsOn: z.iso.date(),
        })
        .refine((r) => r.startsOn <= r.endsOn, "startsOn must not be after endsOn"),
    )
    .output(CoverGrant),
  teachers: api
    .route({
      method: "GET",
      path: "/teachers",
      summary: "Every teacher, to choose a substitute for cover. Principal and office",
    })
    .errors({ FORBIDDEN: {} })
    .output(z.array(Person)),
  inbox: api
    .route({
      method: "GET",
      path: "/me/inbox",
      summary: "The signed-in person's notices, newest first (issue 124)",
    })
    .output(z.array(Notice)),
  savePushSubscription: api
    .route({
      method: "PUT",
      path: "/me/push-subscription",
      summary: "Save this device's Web Push subscription for the signed-in person (issue 124)",
    })
    .input(PushSubscription)
    .output(z.object({ ok: z.boolean() })),
  search: api
    .route({
      // POST, so the search text stays out of URLs and the logs that keep them (docs/privacy.md).
      method: "POST",
      path: "/me/search",
      summary:
        "Students and classes the signed-in person may already open, whose name matches, at most 10 (issue 476)",
    })
    .input(z.object({ query: z.string().trim().min(2).max(100) }))
    .output(z.array(SearchResult)),
};
