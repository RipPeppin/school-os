import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api } from "../procedure.ts";
import { Id, SchoolScoped } from "../record.ts";
import { PersonId } from "../schemas.ts";

/** One parent–teacher conference time a teacher offers (issue 205, Canvas Scheduler). */
export const ConferenceSlot = SchoolScoped.extend({
  teacherId: PersonId,
  teacherName: z.string(),
  /** School-local wall time, "2026-12-11T13:00:00". */
  startsAt: z.string(),
  endsAt: z.string(),
  /** Set once booked. A parent sees only their own children's bookings (docs/privacy.md). */
  booking: z.object({ studentId: PersonId, studentName: z.string() }).optional(),
  /** For a parent: which of their children this teacher teaches. Empty on the teacher's own slots. */
  studentIds: z.array(PersonId),
});

export const NewConferenceSlots = z.object({
  date: z.iso.date(),
  /** The first slot's start; the rest follow back to back. */
  time: z.iso.time({ precision: -1 }),
  minutes: z.number().int().min(5).max(60),
  count: z.number().int().min(1).max(20),
});

/** Why a booking was refused: the family's own booking it overlaps (issue 281). */
export const ConferenceClash = z.object({ clashWith: Id });

export type ConferenceSlot = z.infer<typeof ConferenceSlot>;
export type NewConferenceSlots = z.infer<typeof NewConferenceSlots>;

export const conferencesProcedures = {
  list: api
    .route({
      method: "GET",
      path: "/me/conferences",
      summary:
        "Conference slots from today on, soonest first: a teacher's own, and for a parent their children's teachers' open slots and their own bookings",
    })
    .output(z.array(ConferenceSlot)),
  offer: api
    .route({
      method: "POST",
      path: "/me/conferences",
      summary:
        "Offer back-to-back conference slots. Teachers only; CONFLICT when one overlaps a slot already offered",
    })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: apiErrors.BAD_REQUEST, CONFLICT: {} })
    .input(NewConferenceSlots)
    .output(z.array(ConferenceSlot)),
  book: api
    .route({
      method: "POST",
      path: "/me/conferences/book",
      summary:
        "Book an open slot for one of the parent's children with their teacher; one booking per child and teacher. CONFLICT names the family's booking it overlaps",
    })
    .errors({ NOT_FOUND: {}, FORBIDDEN: {}, CONFLICT: { data: ConferenceClash.optional() } })
    .input(z.object({ slotId: Id, studentId: PersonId }))
    .output(ConferenceSlot),
  cancel: api
    .route({
      method: "POST",
      path: "/me/conferences/cancel",
      summary:
        "The teacher removes their slot (and any booking on it, messaging the family); a parent cancels their child's booking",
    })
    .errors({ NOT_FOUND: {} })
    .input(z.object({ slotId: Id }))
    .output(z.object({ ok: z.boolean() })),
};
