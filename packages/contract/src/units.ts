// Class units (issue 193, Canvas Modules and Pages): a teacher orders a class's work into units.
// A unit holds pages, files and links, and links to the class's assignments and discussions.
import * as z from "zod";
import { WorkAttachment } from "./assignments.ts";
import { QuizQuestion, QuizQuestionForStudent, uniqueIds } from "./quizzes.ts";
import { StandardTagChange, TaggedStandard } from "./modules/standards.ts";
import { RichText, SectionId } from "./schemas.ts";

const id = z.string().min(1);

const PageItem = z.object({
  kind: z.literal("page"),
  title: z.string().trim().min(1).max(200),
  body: RichText,
});
const AttachmentItem = z.object({ kind: z.literal("attachment"), attachment: WorkAttachment });
const AssignmentItem = z.object({ kind: z.literal("assignment"), assignmentId: id });
const DiscussionItem = z.object({ kind: z.literal("discussion"), discussionId: id });
/**
 * A practice quiz (issue 207): marked at once, never stored, so it has no line item and stays out
 * of the gradebook, the to-do list and report cards. No essays: nobody would mark them.
 */
const PracticeItem = z.object({
  kind: z.literal("practice"),
  /** Its own ID, so moving items in the unit never sends answers to another practice quiz. */
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(200),
  questions: z
    .array(QuizQuestion)
    .min(1)
    .max(50)
    .refine((qs) => !qs.some((q) => q.kind === "essay"), {
      message: "A practice quiz can't have essays.",
    })
    .refine(
      (qs) => qs.every((q) => q.kind !== "choice" || q.correct.every((i) => i < q.options.length)),
      { message: "A right answer must be one of the options." },
    )
    .refine(uniqueIds, { message: "Give each question its own ID." }),
});

/** One thing in a unit, as the teacher saves it. Order is the array order. */
export const UnitItem = z.discriminatedUnion("kind", [
  PageItem,
  AttachmentItem,
  AssignmentItem,
  DiscussionItem,
  PracticeItem,
]);

/** An item as people read it: linked work carries its current title (and due date). */
export const ShownUnitItem = z.discriminatedUnion("kind", [
  PageItem,
  AttachmentItem,
  AssignmentItem.extend({ title: z.string(), dueAt: z.string() }),
  DiscussionItem.extend({ title: z.string() }),
  /** `questions` (with answers) for the class's staff only; everyone gets `shown`, without them. */
  PracticeItem.extend({
    questions: z.array(QuizQuestion).nullable(),
    shown: z.array(QuizQuestionForStudent),
  }),
]);

/** The most items a unit holds. */
export const MAX_UNIT_ITEMS = 100;

/**
 * Create (no id) or edit a unit. An edit names only what the person changed: what is left out stays as it
 * is now, so an old editor never undoes someone else's change. A new unit needs its title and `hidden`.
 */
export const UnitDraft = z.object({
  id: id.optional(),
  sectionId: SectionId.min(1),
  title: z.string().trim().min(1).max(200).optional(),
  /** Hidden units show only to the class's staff, until the teacher is ready. */
  hidden: z.boolean().optional(),
  items: z
    .array(UnitItem)
    .max(MAX_UNIT_ITEMS)
    .refine((items) => uniqueIds(items.flatMap((i) => (i.kind === "practice" ? [i] : []))), {
      message: "Give each practice quiz its own ID.",
    })
    .optional(),
  /**
   * `itemsVersion` of the items the editor opened with. The save is refused (`unitChanged`) when the unit
   * holds others by now. Apps from before it leave it out and replace what is there.
   */
  itemsVersion: z.string().max(64).optional(),
  /** Curriculum standards ticked and unticked (issue 607). */
  standards: StandardTagChange.optional(),
});

export const Unit = z.object({
  id,
  schoolId: id,
  sectionId: SectionId,
  title: z.string(),
  hidden: z.boolean(),
  items: z.array(UnitItem),
});

/** A unit as the list returns it. Work that was deleted drops out. */
export const ShownUnit = Unit.extend({
  items: z.array(ShownUnitItem),
  /** Changes with any change to the items. For the class's staff only. */
  itemsVersion: z.string().nullable(),
  standards: z.array(TaggedStandard),
});

export type UnitItem = z.infer<typeof UnitItem>;
export type ShownUnitItem = z.infer<typeof ShownUnitItem>;
export type UnitDraft = z.infer<typeof UnitDraft>;
export type Unit = z.infer<typeof Unit>;
export type ShownUnit = z.infer<typeof ShownUnit>;

/** Links to discussions and scheduled assignments can disappear for a reader. Count
 * only the unit's own material so a link to a later page still opens that page. */
export function unitSources<T extends Pick<UnitItem, "kind">>(unit: { id: string; items: T[] }) {
  let number = 0;
  return unit.items.map((item) => ({
    item,
    anchor:
      item.kind === "assignment" || item.kind === "discussion"
        ? undefined
        : "unit-" + unit.id + "-" + number++,
  }));
}
