// Class units (issue 193), syllabi (issue 202) and practice quizzes (issue 207).
// Who may read and change them is access.ts's.
import { ORPCError } from "@orpc/server";
import {
  dueAtFor,
  inQuizOrder,
  isScheduled,
  markQuiz,
  MAX_UNIT_ITEMS,
  type PersonId,
  practiceLayout,
  quizPoints,
  type SectionId,
  shownQuestions,
  type ShownUnitItem,
  type Unit,
  type UnitItem,
  plainText,
  unitSources,
} from "@school-os/contract";
import { and, asc, eq, getTableColumns, inArray, max, or, sql } from "drizzle-orm";
import { authed, can, mustExist, type SignedIn } from "./access.ts";
import { containsText, editorText, rankName } from "./search-query.ts";
import type { MaterialSearch } from "./search-materials.ts";
import { sectionOf } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { tagsOf, tagWork } from "./standard-tags.ts";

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

/** Changes with any change to what a unit holds. */
const itemsVersion = sql<string>`md5(${t.unit.items}::text)`;

/** Changes to one class's units take turns, so positions never collide. */
const lockUnits = (tx: SchoolDb, sectionId: SectionId) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`units:${sectionId}`}))`);

/** Puts new work last in one of its class's units (issue 607), in the caller's transaction. */
export async function addWorkToUnit(
  tx: SchoolDb,
  sectionId: SectionId,
  unitId: string,
  assignmentId: string,
) {
  const [unit] = await tx.select().from(t.unit).where(eq(t.unit.id, unitId)).for("update");
  if (!unit || unit.sectionId !== sectionId) throw new ORPCError("NOT_FOUND");
  if (unit.items.length >= MAX_UNIT_ITEMS)
    throw new ORPCError("BAD_REQUEST", { message: "This unit is full." });
  const items: UnitItem[] = [...unit.items, { kind: "assignment", assignmentId }];
  await tx.update(t.unit).set({ items }).where(eq(t.unit.id, unitId));
}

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
      .select({ ...getTableColumns(t.unit), itemsVersion })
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
    const standards = await tagsOf(
      db,
      "unitId",
      rows.map((r) => r.id),
    );
    return rows.map(({ itemsVersion: version, ...r }) => ({
      ...toUnit(r),
      items: r.items.flatMap(show),
      itemsVersion: staff ? version : null,
      standards: standards(r.id),
    }));
  }),

  save: os.units.save.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    await sectionOf(db, input.sectionId);
    await can.gradeWork(context, input.sectionId);
    const { id, sectionId, title, hidden, items, standards } = input;
    const workIds = (items ?? []).flatMap((i) => (i.kind === "assignment" ? [i.assignmentId] : []));
    const works = workIds.length
      ? await db
          .select({ id: t.lineItem.id, sectionId: t.lineItem.sectionId })
          .from(t.lineItem)
          .where(inArray(t.lineItem.id, workIds))
      : [];
    const discussionIds = (items ?? []).flatMap((i) =>
      i.kind === "discussion" ? [i.discussionId] : [],
    );
    const discussions = discussionIds.length
      ? await db
          .select({ id: t.discussion.id, sectionId: t.discussion.sectionId })
          .from(t.discussion)
          .where(inArray(t.discussion.id, discussionIds))
      : [];
    if (
      workIds.some((workId) => works.find((w) => w.id === workId)?.sectionId !== input.sectionId) ||
      discussionIds.some(
        (topicId) => discussions.find((d) => d.id === topicId)?.sectionId !== input.sectionId,
      )
    )
      throw new ORPCError("BAD_REQUEST", { message: "Link only this class's work." });
    if (id) {
      const existing = await unitToChange(context, id);
      if (existing.sectionId !== sectionId)
        throw new ORPCError("BAD_REQUEST", { message: "A unit stays in its class." });
      return db.transaction(async (tx) => {
        const [now] = await tx
          .select({
            ...getTableColumns(t.unit),
            itemsVersion,
            // Equal: this save landed before, and its reply was lost.
            sameItems: sql<boolean>`${t.unit.items} = ${JSON.stringify(items ?? [])}::jsonb`,
          })
          .from(t.unit)
          .where(eq(t.unit.id, id))
          .for("update");
        // Deleted meanwhile.
        if (!now) throw new ORPCError("NOT_FOUND");
        const stale = input.itemsVersion && input.itemsVersion !== now.itemsVersion;
        if (items && stale && !now.sameItems)
          throw new ORPCError("BAD_REQUEST", {
            message: "This unit's items changed since you read them.",
            data: { reason: "unitChanged", version: now.itemsVersion },
          });
        const [row] = await tx
          .update(t.unit)
          .set({
            title: title ?? now.title,
            hidden: hidden ?? now.hidden,
            items: items ?? now.items,
          })
          .where(eq(t.unit.id, id))
          .returning();
        await tagWork(tx, schoolId, { unitId: id }, standards);
        return toUnit(mustExist(row));
      });
    }
    if (title === undefined || hidden === undefined)
      throw new ORPCError("BAD_REQUEST", { message: "A new unit needs a title and `hidden`." });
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
          items: items ?? [],
        })
        .returning();
      const unit = toUnit(mustExist(row));
      await tagWork(tx, schoolId, { unitId: unit.id }, standards);
      return unit;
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

/** Project readable material only. Never index a practice quiz's answer key. */
export async function searchUnits(
  db: SchoolDb,
  { visible, students, titles, only, keys, text, matchesFile, add, collect }: MaterialSearch,
) {
  function link(sectionId: SectionId, tab: "units" | "syllabus") {
    const student = students.get(sectionId);
    const section = encodeURIComponent(sectionId);
    return student
      ? "/units?class=" + section + "&student=" + encodeURIComponent(student)
      : "/classes/" + section + "/" + tab;
  }
  const syllabi = await db
    .select()
    .from(t.syllabus)
    .where(
      and(
        inArray(t.syllabus.sectionId, visible),
        text
          ? or(
              inArray(
                t.syllabus.sectionId,
                visible.filter((id) => rankName(text, titles.get(id)) > 1),
              ),
              containsText(editorText(t.syllabus.body), text),
            )
          : undefined,
        only &&
          inArray(
            sql`${t.syllabus.sectionId}`,
            only.flatMap((id) => (id.startsWith("syllabus:") ? [id.slice(9)] : [])),
          ),
      ),
    );
  for (const { sectionId, body } of syllabi) {
    const title = titles.get(sectionId);
    if (title)
      add(
        "syllabus:" + sectionId,
        title,
        link(sectionId, "syllabus") + (students.has(sectionId) ? "#syllabus" : ""),
        plainText(body),
      );
  }
  const unit = t.unit;
  const unitsOpened = only?.flatMap((id) => {
    if (id.startsWith("unit:")) return [id.slice(5)];
    const match = /^(?:practice|page):unit-(.+)-\d+$/.exec(id);
    return match?.[1] ? [match[1]] : [];
  });
  const rows = await db
    .select()
    .from(unit)
    .where(
      and(
        inArray(unit.sectionId, visible),
        text
          ? or(
              containsText(unit.title, text),
              sql`exists(select 1 from jsonb_array_elements(${unit.items}) as item where
            (item->>'kind' in ('page','practice') and ${containsText(sql`item->>'title'`, text)})
            or (item->>'kind'='page' and ${containsText(editorText(sql`item->'body'`), text)})
            or (item->>'kind'='attachment' and ${matchesFile(sql`item->'attachment'`)}))`,
            )
          : undefined,
        unitsOpened &&
          or(
            inArray(unit.id, unitsOpened),
            ...keys.map(
              (key) => sql`${unit.items} @> ${JSON.stringify([{ attachment: { key } }])}::jsonb`,
            ),
          ),
        or(
          eq(unit.hidden, false),
          inArray(
            unit.sectionId,
            visible.filter((id) => !students.has(id)),
          ),
        ),
      ),
    )
    .orderBy(unit.id);
  for (const u of rows) {
    const base = link(u.sectionId, "units") + "#";
    add("unit:" + u.id, u.title, base + "unit-" + encodeURIComponent(u.id));
    for (const { item, anchor } of unitSources(u)) {
      if (!anchor) continue;
      const href = base + encodeURIComponent(anchor);
      if (item.kind === "page") add("page:" + anchor, item.title, href, plainText(item.body));
      if (item.kind === "practice") add("practice:" + anchor, item.title, href);
      if (item.kind === "attachment") collect(item.attachment, href);
    }
  }
}
