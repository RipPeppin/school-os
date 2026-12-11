import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { BySection, ByStudent, api } from "../procedure.ts";
import { AuditEntry } from "../audit-entry.ts";
import {
  AdminPermission,
  CoverGrant,
  Language,
  Notice,
  Person,
  PersonId,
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

export type ClassColor = z.infer<typeof ClassColor>;
export type RosterEntry = z.infer<typeof RosterEntry>;

export const coreProcedures = {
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
  permissions: api
    .route({
      method: "GET",
      path: "/admin/permissions",
      summary:
        "Admin staff with their permission sets, teachers and staff with no role yet, and the log of permission changes and cover grants newest first. Principal only",
    })
    .errors({ FORBIDDEN: {} })
    .output(
      z.object({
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
  setPermissions: api
    .route({
      method: "PUT",
      path: "/admin/permissions/{personId}",
      summary:
        "Grant or remove admin permission sets. Principal only; logged; the last principal can't be removed (#26)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(z.object({ personId: PersonId, permissions: z.array(AdminPermission) }))
    .output(Person),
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
};
