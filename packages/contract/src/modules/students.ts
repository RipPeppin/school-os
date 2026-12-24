import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api, postRead } from "../procedure.ts";
import { PersonId, SectionId } from "../schemas.ts";

const Name = {
  id: PersonId,
  givenName: z.string(),
  familyName: z.string(),
  arabicName: z.string().optional(),
  arabicGivenName: z.string().optional(),
};

/** A student as the office's list and a student's page name them (issue 946). */
const StudentSummary = z.object({
  ...Name,
  gradeLevel: z.number().int().optional(),
  /** No longer at the school. */
  left: z.literal(true).optional(),
  /** The last day at school, past or coming; absent with no date set. */
  lastDay: z.iso.date().optional(),
});

/** Why a student is leaving; only people who manage people see it (docs/privacy.md). */
export const LeavingReason = z.enum(["graduated", "movedAway", "anotherSchool", "other"]);
export type LeavingReason = z.infer<typeof LeavingReason>;

/** The last day at school: any day a school could mean. */
export const LastDay = z.iso.date().refine((d) => d >= "2000-01-01" && d <= "2100-12-31");

/** A conference or lunch that a change to a student's last day cancels or puts back. */
export const LeavingBooking = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("conference"), startsAt: z.string(), teacher: z.object(Name) }),
  z.object({ kind: z.literal("lunch"), date: z.iso.date(), meal: z.string() }),
]);
export type LeavingBooking = z.infer<typeof LeavingBooking>;

const Changes = {
  cancelled: z.array(LeavingBooking),
  restored: z.array(LeavingBooking),
  /** Cancelled earlier and not put back: the time was taken or removed since. */
  lost: z.array(LeavingBooking),
};

/** What saving this last day would do, for this student today. */
export const LeavingPreview = z.object({
  /** Parents who get no school news or alerts from then. */
  stops: z.array(z.object(Name)),
  /** Parents who still get them, for these other children. */
  stays: z.array(z.object({ parents: z.array(z.object(Name)), children: z.array(z.object(Name)) })),
  /** A parent hears of the conferences cancelled or booked again. */
  familyTold: z.boolean(),
  ...Changes,
});
export type LeavingPreview = z.infer<typeof LeavingPreview>;

export const LeavingResult = z.object({
  /** Give it to `undoLeaving`; absent after an undo. */
  saveId: z.string().optional(),
  ...Changes,
});
export type LeavingResult = z.infer<typeof LeavingResult>;

export const StudentRow = StudentSummary.extend({ parents: z.array(z.object(Name)) });
export type StudentRow = z.infer<typeof StudentRow>;

export const StudentDetail = StudentSummary.extend({
  /** One list per household: parents who live apart are never in the same one. */
  households: z.array(
    z.array(
      z.object({
        ...Name,
        /** Only for those who may see it today (docs/privacy.md). */
        phone: z.string().optional(),
        email: z.string().optional(),
        /** "No school contact" about this student; null when off, absent for those who may not set it. */
        noContact: z.object({ reason: z.string() }).nullable().optional(),
      }),
    ),
  ),
  /** Brothers and sisters still at the school. */
  siblings: z.array(StudentSummary),
  /** Today's classes, or those of the last day for a student who left. */
  classes: z.array(
    z.object({
      id: SectionId,
      courseName: z.string(),
      teachers: z.array(z.object(Name)),
    }),
  ),
  /** The last day set on this student, whether or not their account is locked, with the reason. */
  leaving: z.object({ lastDay: z.iso.date(), reason: LeavingReason.optional() }).optional(),
  /** The account is locked out, which only the host undoes. */
  locked: z.literal(true).optional(),
  /** A class through which the viewer may write to this family; absent when they may not. */
  messageSectionId: SectionId.optional(),
});
export type StudentDetail = z.infer<typeof StudentDetail>;

export const studentsProcedures = {
  list: postRead
    .route({
      method: "POST",
      path: "/students/search",
      summary:
        "Every student, or those whose own or a parent's name matches, with parents' names. Needs managePeople",
    })
    .errors(apiErrors)
    .input(z.object({ query: z.string().max(200).optional() }))
    .output(z.array(StudentRow)),
  get: postRead
    .route({
      method: "POST",
      path: "/students/{studentId}",
      summary: "One student with parents, brothers and sisters, and classes. Needs managePeople",
    })
    .errors(apiErrors)
    .input(z.object({ studentId: PersonId }))
    .output(StudentDetail),
  leavingPreview: postRead
    .route({
      method: "POST",
      path: "/students/{studentId}/leaving-preview",
      summary: "What saving this last day would do; changes nothing. Needs managePeople",
    })
    .errors(apiErrors)
    .input(z.object({ studentId: PersonId, lastDay: LastDay }))
    .output(LeavingPreview),
  setLeaving: api
    .route({
      method: "PUT",
      path: "/students/{studentId}/leaving",
      summary: "Set, move or clear a student's last day. Needs managePeople",
    })
    .errors(apiErrors)
    .input(
      z.object({
        studentId: PersonId,
        /** Null: not leaving, or came back to school. */
        lastDay: LastDay.nullable(),
        reason: LeavingReason.nullable().optional(),
        /** What the screen showed: CONFLICT, changing nothing, when it has changed since. */
        seen: z
          .object({ lastDay: z.iso.date().nullable(), reason: LeavingReason.nullable() })
          .optional(),
      }),
    )
    .output(LeavingResult),
  setNoContact: api
    .route({
      method: "PUT",
      path: "/students/{studentId}/guardians/{guardianId}/no-contact",
      summary:
        "Close or open again conversations about this student to this guardian. Needs setNoContact, and never for one's own child",
    })
    .errors(apiErrors)
    .input(
      z.object({
        studentId: PersonId,
        guardianId: PersonId,
        on: z.boolean(),
        /** For the audit log, and the page while it is on. */
        reason: z.string().trim().min(3).max(500),
        /** `noContact.reason` as the page showed it, null for none. Changed since: CONFLICT. */
        was: z.string().nullable(),
      }),
    )
    .output(z.object({ ok: z.literal(true) })),
  undoLeaving: api
    .route({
      method: "POST",
      path: "/students/{studentId}/leaving/undo",
      summary: "Undo the last change to a student's last day. Needs managePeople",
    })
    .errors(apiErrors)
    .input(z.object({ studentId: PersonId, saveId: z.string() }))
    .output(LeavingResult),
};
