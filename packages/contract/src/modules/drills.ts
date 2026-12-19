import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api } from "../procedure.ts";
import { IsoDateTime, SchoolScoped } from "../record.ts";
import { Person, PersonId } from "../schemas.ts";

/**
 * The kinds every school starts with (issue 485). Screens translate these keys; a kind the school adds is
 * shown as it was typed.
 */
export const STARTER_DRILL_KINDS = ["fire", "lockdown", "weather", "training"] as const;

export const DrillKind = z.string().trim().min(1).max(60);

/** One safety drill or staff training the school held (issue 485). */
export const Drill = SchoolScoped.extend({
  kind: DrillKind,
  heldOn: z.iso.date(),
  /** When it started, school-local "HH:MM". */
  startsAt: z.iso.time({ precision: -1 }),
  /** Who ran it: a staff member or an outside trainer, as typed. */
  ledBy: z.string().trim().min(1).max(120),
  minutes: z.number().int().min(1).max(600),
  notes: z.string().trim().max(2000),
  recordedById: PersonId,
  recordedAt: IsoDateTime,
});
export type Drill = z.infer<typeof Drill>;

export const NewDrill = Drill.pick({
  kind: true,
  heldOn: true,
  startsAt: true,
  ledBy: true,
  minutes: true,
  notes: true,
});
export type NewDrill = z.infer<typeof NewDrill>;

/** A staff member's one follow-up action after a training, as the school asked (issue 541). */
export const FollowUp = z.string().trim().max(500);

/** A staff member at a drill: present, and their follow-up action, empty until they add one (issue 541). */
export const DrillAttendance = z.object({ personId: PersonId, followUp: FollowUp });
export type DrillAttendance = z.infer<typeof DrillAttendance>;

/** A staff member's name, for the organiser's register and the report of who missed. */
export const StaffName = Person.pick({
  id: true,
  givenName: true,
  familyName: true,
  arabicName: true,
});
export type StaffName = z.infer<typeof StaffName>;

/** One drill as the organiser reads it: everyone marked present. */
export const DrillWithAttendance = Drill.extend({ attendance: z.array(DrillAttendance) });
export type DrillWithAttendance = z.infer<typeof DrillWithAttendance>;

/** One drill as a staff member reads it: whether they were marked present, and their follow-up. */
// Only when and what: the notes and who ran it stay with the drill log's own readers (docs/privacy.md).
export const MyDrill = Drill.pick({ id: true, kind: true, heldOn: true, startsAt: true }).extend({
  present: z.boolean(),
  followUp: FollowUp,
});
export type MyDrill = z.infer<typeof MyDrill>;

/** The drills and training log (issue 485). Staff whose role allows `recordDrills`. */
export const drillsProcedures = {
  list: api
    .route({
      method: "GET",
      path: "/drills",
      summary: "The school's drill kinds, and its drills and training, newest first",
    })
    .errors({ FORBIDDEN: {} })
    .output(
      z.object({
        kinds: z.array(DrillKind),
        /** May staff mark themselves present (issue 541)? */
        selfMark: z.boolean(),
        /** The school's staff, for marking them and the report of who missed. */
        staff: z.array(StaffName),
        drills: z.array(DrillWithAttendance),
      }),
    ),
  record: api
    .route({
      method: "POST",
      path: "/drills",
      summary: "Record a drill or training; a kind the school doesn't have yet joins its list",
    })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(NewDrill)
    .output(Drill),
  change: api
    .route({
      method: "PATCH",
      path: "/drills/{drillId}",
      summary:
        "Fix a recorded drill or training; a kind the school doesn't have yet joins its list",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(NewDrill.extend({ drillId: z.string() }))
    .output(Drill),
  remove: api
    .route({
      method: "DELETE",
      path: "/drills/{drillId}",
      summary: "Remove a drill recorded by mistake; it and its attendance are hidden, not erased",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ drillId: z.string() }))
    .output(z.void()),
  renameKind: api
    .route({
      method: "PUT",
      path: "/drills/kinds/{kind}",
      summary: "Rename one of the school's drill kinds, and its past drills with it",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ kind: DrillKind, to: DrillKind }))
    .output(z.void()),
  removeKind: api
    .route({
      method: "DELETE",
      path: "/drills/kinds/{kind}",
      summary: "Take a kind off the school's list; its past drills keep it",
    })
    .errors({ FORBIDDEN: {} })
    .input(z.object({ kind: DrillKind }))
    .output(z.void()),
  mine: api
    .route({
      method: "GET",
      path: "/drills/mine",
      summary:
        "Any staff member: this school year's drills and training, with their own attendance",
    })
    .errors({ FORBIDDEN: {} })
    .output(z.object({ selfMark: z.boolean(), drills: z.array(MyDrill) })),
  mark: api
    .route({
      method: "POST",
      path: "/drills/{drillId}/attendance",
      summary:
        "Mark a staff member present or not: the organiser anyone, staff themselves when the school allows it",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(z.object({ drillId: z.string(), personId: PersonId, present: z.boolean() }))
    .output(z.void()),
  followUp: api
    .route({
      method: "PUT",
      path: "/drills/{drillId}/follow-up",
      summary: "A staff member's own follow-up action for a drill they were at",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(z.object({ drillId: z.string(), followUp: FollowUp }))
    .output(z.void()),
  setSelfMark: api
    .route({
      method: "PUT",
      path: "/drills/self-mark",
      summary: "Whether staff may mark themselves present at drills and training",
    })
    .errors({ FORBIDDEN: {} })
    .input(z.object({ allowed: z.boolean() }))
    .output(z.void()),
};
