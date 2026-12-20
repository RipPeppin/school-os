import * as z from "zod";
import { api } from "../procedure.ts";
import { PersonId, SectionId } from "../schemas.ts";
import { Id } from "../record.ts";

const nameTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("person"), id: PersonId }),
  z.object({ kind: z.literal("section"), id: SectionId }),
  z.object({ kind: z.literal("studentGroup"), id: Id }),
  z.object({ kind: z.literal("staffGroup"), id: Id }),
]);
export type NameTarget = z.infer<typeof nameTarget>;
const name = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[\p{Script=Arabic}\p{Script=Latin}\p{M}0-9 .'’-]+$/u)
  .refine((text) => (text.match(/\p{L}/gu)?.length ?? 0) >= 2);
const nameChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("add"), target: nameTarget, name }),
  z.object({ kind: z.literal("suggest"), target: nameTarget, name }),
  z.object({ kind: z.literal("approve"), id: Id }),
  z.object({ kind: z.literal("revoke"), id: Id }),
]);

const query = z.object({
  query: z
    .string()
    .trim()
    .min(2)
    .max(160)
    .regex(/^[^\p{Cc}]+$/u),
  sectionId: SectionId.optional(),
  recent: z.array(Id.max(160)).max(10).optional(),
  includeMap: z
    .boolean()
    .optional()
    .describe("Return a small School map for the records in this answer."),
});
const source = z.object({ title: z.string(), href: z.string() });
const meeting = z.object({
  days: z.array(z.int()),
  startsAt: z.int(),
  endsAt: z.int(),
  room: z.string().optional(),
});
const decision = z.object({
  summary: z.string().nullable(),
  resolver: z.string().nullable(),
  at: z.string(),
  reopenedAt: z.string().nullable(),
  sources: z.array(source),
});
const hit = source.extend({
  id: Id,
  kind: z.enum([
    "student",
    "staff",
    "class",
    "group",
    "staffGroup",
    "message",
    "thread",
    "document",
    "note",
    "announcement",
    "channel",
    "decision",
  ]),
  detail: z.string().optional(),
  arabicName: z.string().optional(),
  gradeLevel: z.int().optional(),
  answer: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("teachers"), names: z.array(z.string()) }),
      z.object({ kind: z.literal("meeting"), meeting }),
      z.object({ kind: z.literal("decision"), decisions: z.array(decision) }),
    ])
    .optional(),
});
export type SchoolHit = z.infer<typeof hit>;
const map = z
  .array(
    z.object({
      kind: z.string(),
      terms: z.array(z.string()),
      meaning: z.string(),
      fields: z.record(z.string(), z.string()),
      links: z.array(z.object({ via: z.string(), to: z.string() })),
      guard: z.string(),
      names: z.array(z.string()),
    }),
  )
  .max(3)
  .optional();
const results = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("FOUND"), map, items: z.array(hit) }),
  z.object({ kind: z.literal("AMBIGUOUS"), map, items: z.array(hit), next: z.literal("choose") }),
  z.object({ kind: z.literal("NOT_FOUND"), items: z.tuple([]), next: z.literal("refine") }),
  z.object({ kind: z.literal("INVALID_FILTER"), items: z.tuple([]), next: z.literal("edit") }),
]);
export type SchoolResults = z.infer<typeof results>;

// POST keeps names and search terms out of URLs and access logs.
export const discovery = {
  find: api
    .route({ method: "POST", path: "/me/find", summary: "Find records I may open" })
    .input(query)
    .output(results),
  answer: api
    .route({
      method: "POST",
      path: "/me/answer",
      summary: "Answer a question with readable school records",
    })
    .input(query)
    .output(results),
  names: api
    .route({ method: "POST", path: "/me/names", summary: "Review nicknames for a record" })
    .input(nameTarget)
    .output(z.array(z.object({ id: Id, name: z.string(), approved: z.boolean() }))),
  changeName: api
    .route({
      method: "POST",
      path: "/me/names/change",
      summary: "Add, approve or withdraw a nickname",
    })
    .input(nameChange)
    .output(z.object({ id: Id })),
};
