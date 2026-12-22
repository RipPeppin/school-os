import * as z from "zod";
import { api, id } from "../procedure.ts";
import { IsoDate, IsoDateTime, SchoolScoped } from "../record.ts";
import { Person, PersonId } from "../schemas.ts";

/**
 * The weekly memo (issue 481): one set of parts a week, each for its own audience, so every reader
 * sees only the parts meant for them. Staff the school names contribute; a reviewer publishes.
 */

/** Who of a school or grade a part reaches. "both" also reaches the staff a school notice reaches. */
export const MemoReaders = z.enum(["parents", "students", "both"]);

/** The whole school's families, one grade's, all staff or one staff group. A memo has no class parts. */
export const MemoAudience = z.discriminatedUnion("scope", [
  z.object({ scope: z.literal("school"), to: MemoReaders }),
  z.object({ scope: z.literal("grade"), gradeLevel: z.number().int(), to: MemoReaders }),
  z.object({ scope: z.literal("staff") }),
  z.object({ scope: z.literal("staffGroup"), groupId: z.string() }),
]);

/** The pages a part's one button may open. Never an outside address. */
export const MemoPlace = z.enum(["surveys", "lunch", "conferences", "calendar"]);

/** When a part happens, as it is saved: a day of its own, or a shared calendar event's. */
const MemoDay = z.object({ kind: z.literal("day"), day: z.iso.date() });
const MemoEventLink = z.object({ kind: z.literal("event"), eventId: z.string().min(1) });
export const MemoWhen = z.discriminatedUnion("kind", [MemoDay, MemoEventLink]);

/** Waiting for review, sent back to its author with a note, approved for the memo, or out. */
export const MemoStatus = z.enum(["submitted", "returned", "approved", "published"]);

export const MemoItem = SchoolScoped.extend({
  /** The Monday of the memo's week. */
  weekOf: IsoDate,
  authorId: PersonId,
  author: Person.pick({ givenName: true, familyName: true, arabicName: true }),
  heading: z.string(),
  body: z.string(),
  audience: MemoAudience,
  /**
   * A linked event's day and time are read from the calendar each time. A reader who may not see
   * the event, or whose event is gone, gets no `when`; the author and reviewers keep the link.
   */
  when: z
    .discriminatedUnion("kind", [
      MemoDay,
      MemoEventLink.extend({
        event: z
          .object({ startsAt: z.string(), endsAt: z.string(), allDay: z.boolean() })
          .optional(),
      }),
    ])
    .optional(),
  /**
   * The button, when the signed-in person can use its page. The author and reviewers also get one
   * they can't use (`usable: false`), so that changing the part keeps it.
   */
  button: z.object({ place: MemoPlace, usable: z.boolean() }).optional(),
  /** The staff group's name for a group item. */
  groupName: z.string().optional(),
  status: MemoStatus,
  /** Why the reviewer sent it back; only its author and reviewers get it. */
  note: z.string().optional(),
  /** Set when a reviewer changed it after it was published, so readers see "Updated". */
  editedAt: IsoDateTime.optional(),
});

export type MemoReaders = z.infer<typeof MemoReaders>;
export type MemoAudience = z.infer<typeof MemoAudience>;
export type MemoPlace = z.infer<typeof MemoPlace>;
export type MemoWhen = z.infer<typeof MemoWhen>;
export type MemoStatus = z.infer<typeof MemoStatus>;
export type MemoItem = z.infer<typeof MemoItem>;

const ItemInput = z.object({
  heading: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(2000),
  audience: MemoAudience,
  when: MemoWhen.optional(),
  button: MemoPlace.optional(),
});
export const memoProcedures = {
  /** This week's memo, or another week's: what the signed-in person may see of it. */
  week: api
    .route({
      method: "GET",
      path: "/memo",
      summary:
        "One week's memo: published items meant for the signed-in person, their own items, and for a reviewer every item",
    })
    .input(z.object({ weekOf: z.iso.date().optional() }))
    .output(
      z.object({
        weekOf: IsoDate,
        items: z.array(MemoItem),
        mayContribute: z.boolean(),
        mayReview: z.boolean(),
        /** The grades the school teaches, for a contributor's audience choice; empty for others. */
        gradeLevels: z.array(z.number().int()),
      }),
    ),
  add: api
    .route({ method: "POST", path: "/memo", summary: "Add an item to a week's memo, for review" })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(ItemInput.extend({ weekOf: z.iso.date() }))
    .output(MemoItem),
  /** Its author before it is approved, or a reviewer at any time. */
  edit: api
    .route({ method: "PATCH", path: "/memo/{id}", summary: "Change a memo item" })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(ItemInput.extend({ id }))
    .output(MemoItem),
  review: api
    .route({
      method: "POST",
      path: "/memo/{id}/review",
      summary: "Approve a memo item, send it back with a note, or move it to next week",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(
      z.object({
        id,
        decision: z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("approve") }),
          z.object({ kind: z.literal("sendBack"), note: z.string().trim().min(1).max(500) }),
          z.object({ kind: z.literal("nextWeek") }),
        ]),
      }),
    )
    .output(MemoItem),
  publish: api
    .route({
      method: "POST",
      path: "/memo/publish",
      summary: "Publish a week's approved memo items and tell the people they reach",
    })
    .errors({ FORBIDDEN: {} })
    .input(z.object({ weekOf: z.iso.date() }))
    .output(z.object({ published: z.number().int() })),
};
