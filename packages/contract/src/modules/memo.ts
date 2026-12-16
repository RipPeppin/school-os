import * as z from "zod";
import { api, id } from "../procedure.ts";
import { IsoDate, IsoDateTime, SchoolScoped } from "../record.ts";
import { Person, PersonId } from "../schemas.ts";

/**
 * The weekly memo (issue 481): one set of items a week, each for its own audience, so every reader
 * sees only the items meant for them. Staff the school names contribute; a reviewer publishes.
 */

/** shortcut: the default categories, fixed; the school sets its own in a follow-up to issue 481. */
export const MemoCategory = z.enum(["general", "academics", "events", "athletics", "reminders"]);

/** The whole school's families, one grade's, all staff or one staff group. A memo has no class items. */
export const MemoAudience = z.discriminatedUnion("scope", [
  z.object({ scope: z.literal("school") }),
  z.object({ scope: z.literal("grade"), gradeLevel: z.number().int() }),
  z.object({ scope: z.literal("staff") }),
  z.object({ scope: z.literal("staffGroup"), groupId: z.string() }),
]);

/** Waiting for review, sent back to its author with a note, approved for the memo, or out. */
export const MemoStatus = z.enum(["submitted", "returned", "approved", "published"]);

export const MemoItem = SchoolScoped.extend({
  /** The Monday of the memo's week. */
  weekOf: IsoDate,
  authorId: PersonId,
  author: Person.pick({ givenName: true, familyName: true, arabicName: true }),
  heading: z.string(),
  body: z.string(),
  category: MemoCategory,
  audience: MemoAudience,
  /** The staff group's name for a group item. */
  groupName: z.string().optional(),
  status: MemoStatus,
  /** Why the reviewer sent it back; only its author and reviewers get it. */
  note: z.string().optional(),
  /** Set when a reviewer changed it after it was published, so readers see "Updated". */
  editedAt: IsoDateTime.optional(),
});

export type MemoCategory = z.infer<typeof MemoCategory>;
export type MemoAudience = z.infer<typeof MemoAudience>;
export type MemoStatus = z.infer<typeof MemoStatus>;
export type MemoItem = z.infer<typeof MemoItem>;

const ItemInput = z.object({
  heading: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(2000),
  category: MemoCategory,
  audience: MemoAudience,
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
