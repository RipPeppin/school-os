// Class units (issue 193), syllabi (issue 202) and practice quizzes (issue 207). The behaviour is
// packages/fake-data/src/handlers/units.ts's; who may read and change them is access.ts's.
import { ORPCError } from "@orpc/server";
import {
  dueAtFor,
  inQuizOrder,
  isScheduled,
  markQuiz,
  type PersonId,
  practiceLayout,
  quizPoints,
  type SectionId,
  shownQuestions,
  type ShownUnitItem,
  type Unit,
  type UnitItem,
} from "@school-os/contract";
import { and, asc, eq, inArray, max, sql } from "drizzle-orm";
import { authed, can, mustExist, type SignedIn } from "./access.ts";
import { sectionOf } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = authed;
type UnitRow = typeof t.unit.$inferSelect;
const toUnit = ({ position: _p, ...unit }: UnitRow): Unit => unit;

/** A unit whose class this viewer may change: its teacher, or the Principal. */
async function unitToChange(v: SignedIn, id: string) {
  const [row] = await v.db.select().from(t.unit).where(eq(t.unit.id, id));
  if (!row) throw new ORPCError("NOT_FOUND");
  await can.gradeWork(v, row.sectionId);
  return row;
}

/** Changes to one class's units take turns, so positions never collide. */
const lockUnits = (tx: SchoolDb, sectionId: SectionId) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`units:${sectionId}`}))`);

/** Unit items as people read them: linked work gets its current title; deleted work drops out. */
async function itemShower(
  { db, today }: SignedIn,
  items: UnitItem[],
  staff: boolean,
  studentId: PersonId | undefined,
) {
  const ids = items.flatMap((i) => (i.kind === "assignment" ? [i.assignmentId] : []));
  const [works, dueDates] = ids.length
    ? await Promise.all([
        db.select().from(t.lineItem).where(inArray(t.lineItem.id, ids)),
        studentId
          ? db
              .select({
                lineItemId: t.dueDate.lineItemId,
                studentId: t.dueDate.studentId,
                dueAt: t.dueDate.dueAt,
              })
              .from(t.dueDate)
              .where(and(eq(t.dueDate.studentId, studentId), inArray(t.dueDate.lineItemId, ids)))
          : [],
      ])
    : [[], []];
  // Parents read no discussions (access.ts: discuss), so links to them drop out for parents.
  const discussionIds = items.flatMap((i) => (i.kind === "discussion" ? [i.discussionId] : []));
  const discussions =
    discussionIds.length && (staff || studentId)
      ? await db
          .select({ id: t.discussion.id, title: t.discussion.title })
          .from(t.discussion)
          .where(inArray(t.discussion.id, discussionIds))
      : [];
  return (item: UnitItem): ShownUnitItem[] => {
    if (item.kind === "assignment") {
      const work = works.find((w) => w.id === item.assignmentId);
      // Work scheduled for a later day is staff-only until then (issue 198).
      if (!work || (!staff && isScheduled(work, today))) return [];
      // A student reads their own due date (issue 197).
      const dueAt = studentId ? dueAtFor(work, studentId, dueDates) : work.dueAt;
      return [{ ...item, title: work.title, dueAt }];
    }
    if (item.kind === "discussion") {
      const discussion = discussions.find((d) => d.id === item.discussionId);
      return discussion ? [{ ...item, title: discussion.title }] : [];
    }
    if (item.kind === "practice") {
      const shown = shownQuestions(item.questions, practiceLayout(item.questions));
      return [{ ...item, questions: staff ? item.questions : null, shown }];
    }
    return [item];
  };
}

export const units = {
  list: os.units.list.handler(async ({ context, input }) => {
    const { db } = context;
    await sectionOf(db, input.sectionId);
    // Hidden units are staff-only.
    const { staff, studentId } = await can.readClass(context, input.sectionId);
    const rows = await db
      .select()
      .from(t.unit)
      .where(
        and(eq(t.unit.sectionId, input.sectionId), staff ? undefined : eq(t.unit.hidden, false)),
      )
      .orderBy(asc(t.unit.position));
    const show = await itemShower(
      context,
      rows.flatMap((r) => r.items),
      staff,
      studentId,
    );
    return rows.map((r) => ({ ...toUnit(r), items: r.items.flatMap(show) }));
  }),

  save: os.units.save.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    await sectionOf(db, input.sectionId);
    await can.gradeWork(context, input.sectionId);
    const workIds = input.items.flatMap((i) => (i.kind === "assignment" ? [i.assignmentId] : []));
    const works = workIds.length
      ? await db
          .select({ id: t.lineItem.id, sectionId: t.lineItem.sectionId })
          .from(t.lineItem)
          .where(inArray(t.lineItem.id, workIds))
      : [];
    const discussionIds = input.items.flatMap((i) =>
      i.kind === "discussion" ? [i.discussionId] : [],
    );
    const discussions = discussionIds.length
      ? await db
          .select({ id: t.discussion.id, sectionId: t.discussion.sectionId })
          .from(t.discussion)
          .where(inArray(t.discussion.id, discussionIds))
      : [];
    if (
      workIds.some((id) => works.find((w) => w.id === id)?.sectionId !== input.sectionId) ||
      discussionIds.some(
        (id) => discussions.find((d) => d.id === id)?.sectionId !== input.sectionId,
      )
    )
      throw new ORPCError("BAD_REQUEST", { message: "Link only this class's work." });
    const { id, sectionId, title, hidden, items } = input;
    if (id) {
      const existing = await unitToChange(context, id);
      if (existing.sectionId !== sectionId)
        throw new ORPCError("BAD_REQUEST", { message: "A unit stays in its class." });
      const [row] = await db
        .update(t.unit)
        .set({ title, hidden, items })
        .where(eq(t.unit.id, id))
        .returning();
      // Deleted meanwhile.
      if (!row) throw new ORPCError("NOT_FOUND");
      return toUnit(row);
    }
    // A new unit goes last.
    return db.transaction(async (tx) => {
      await lockUnits(tx, sectionId);
      const [last] = await tx
        .select({ position: max(t.unit.position) })
        .from(t.unit)
        .where(eq(t.unit.sectionId, sectionId));
      const [row] = await tx
        .insert(t.unit)
        .values({
          id: `unit-${crypto.randomUUID()}`,
          schoolId,
          sectionId,
          position: (last?.position ?? -1) + 1,
          title,
          hidden,
          items,
        })
        .returning();
      return toUnit(mustExist(row));
    });
  }),

  move: os.units.move.handler(async ({ context, input }) => {
    const unit = await unitToChange(context, input.id);
    await context.db.transaction(async (tx) => {
      await lockUnits(tx, unit.sectionId);
      const siblings = await tx
        .select({ id: t.unit.id, position: t.unit.position })
        .from(t.unit)
        .where(eq(t.unit.sectionId, unit.sectionId))
        .orderBy(asc(t.unit.position));
      const at = siblings.findIndex((s) => s.id === unit.id);
      const me = siblings[at];
      const other = siblings[at + (input.direction === "up" ? -1 : 1)];
      // The first unit can't go up, nor the last down; a unit deleted meanwhile stays deleted.
      if (at < 0 || !me || !other) return;
      // Through -1: PostgreSQL checks the unique position row by row.
      await tx.update(t.unit).set({ position: -1 }).where(eq(t.unit.id, me.id));
      await tx.update(t.unit).set({ position: me.position }).where(eq(t.unit.id, other.id));
      await tx.update(t.unit).set({ position: other.position }).where(eq(t.unit.id, me.id));
    });
    return { ok: true };
  }),

  delete: os.units.delete.handler(async ({ context, input }) => {
    await unitToChange(context, input.id);
    await context.db.delete(t.unit).where(eq(t.unit.id, input.id));
    return { ok: true };
  }),

  practice: os.units.practice.handler(async ({ context, input }) => {
    const [unit] = await context.db.select().from(t.unit).where(eq(t.unit.id, input.id));
    if (!unit) throw new ORPCError("NOT_FOUND");
    const { staff } = await can.readClass(context, unit.sectionId);
    const item = unit.items.find((i) => i.kind === "practice" && i.id === input.item);
    if ((unit.hidden && !staff) || item?.kind !== "practice") throw new ORPCError("NOT_FOUND");
    const { questions } = item;
    const layout = practiceLayout(questions);
    // Answers to questions the teacher has since moved or changed would be marked against others.
    const shownIds = layout.order.map((i) => questions[i]?.id);
    if (
      input.questionIds.length !== shownIds.length ||
      input.questionIds.some((id, k) => id !== shownIds[k])
    )
      throw new ORPCError("BAD_REQUEST", {
        message: "This practice quiz has changed. Reload it to see the new questions.",
      });
    const answers = inQuizOrder(questions, layout, input.answers);
    if (!answers)
      throw new ORPCError("BAD_REQUEST", { message: "Answer each question shown, once." });
    // Practice stores nothing: no attempt, no result, so it never reaches the gradebook (issue 207).
    const { right, points } = markQuiz(questions, answers);
    return {
      right: right.map((r) => r === true),
      score: points.reduce<number>((sum, p) => sum + (p ?? 0), 0),
      total: quizPoints(questions),
    };
  }),

  syllabus: os.units.syllabus.handler(async ({ context, input }) => {
    const { db } = context;
    await sectionOf(db, input.sectionId);
    await can.readClass(context, input.sectionId);
    const [row] = await db
      .select({ body: t.syllabus.body })
      .from(t.syllabus)
      .where(eq(t.syllabus.sectionId, input.sectionId));
    return { body: row?.body ?? null };
  }),

  saveSyllabus: os.units.saveSyllabus.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    await sectionOf(db, input.sectionId);
    await can.gradeWork(context, input.sectionId);
    await db
      .insert(t.syllabus)
      .values({ sectionId: input.sectionId, schoolId, body: input.body })
      .onConflictDoUpdate({ target: t.syllabus.sectionId, set: { body: input.body } });
    return { ok: true };
  }),
};
