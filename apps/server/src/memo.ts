// The weekly memo (issue 481): staff the school names add items, a reviewer approves and publishes
// them, and each reader gets only the published items whose audience reaches them (docs/privacy.md).
import { ORPCError } from "@orpc/server";
import {
  holds,
  type MemoAudience,
  type MemoItem,
  type MemoPlace,
  type MemoWhen,
  type PersonId,
} from "@school-os/contract";
import { and, asc, eq, inArray, ne, or, sql, type Column } from "drizzle-orm";
import { authed, can, mustExist, type SignedIn, type Viewer } from "./access.ts";
import { reachedBy, recipients } from "./announcements.ts";
import { seenSchoolEvents } from "./calendar.ts";
import { addDays, schoolNow as stamp } from "./clock.ts";
import { peopleById } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { eatersOf } from "./lunch.ts";

const os = authed;
type Row = typeof t.memoItem.$inferSelect;

const mayReview = (p: Viewer) => holds(p, "reviewMemo");
const mayContribute = (p: Viewer) => mayReview(p) || holds(p, "contributeToMemo");

/** The Monday of a date's week, "2026-12-14" for "2026-12-16". */
const mondayOf = (date: string) =>
  addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

async function groupMustExist(db: SchoolDb, audience: MemoAudience) {
  if (audience.scope !== "staffGroup") return;
  const [group] = await db
    .select({ id: t.staffGroup.id })
    .from(t.staffGroup)
    .where(eq(t.staffGroup.id, audience.groupId));
  if (!group) throw new ORPCError("NOT_FOUND");
}

/** A new link must be to a shared event its writer sees; a kept one may since have gone. */
async function eventMustExist(context: SignedIn, when: MemoWhen | undefined, saved?: MemoWhen) {
  if (when?.kind !== "event") return;
  if (saved?.kind === "event" && saved.eventId === when.eventId) return;
  if (!(await seenSchoolEvents(context, [when.eventId])).has(when.eventId))
    throw new ORPCError("NOT_FOUND");
}

/** The pages a button may open for this person, by the same rules as the pages themselves. */
async function placesFor(context: SignedIn) {
  const places = new Set<MemoPlace>(["surveys", "calendar"]);
  const { viewer } = context;
  if (can.useConferences(viewer)) places.add("conferences");
  if ((await eatersOf(context)).length > 0) places.add("lunch");
  return places;
}

async function found(context: SignedIn, id: string) {
  const [row] = await context.db.select().from(t.memoItem).where(eq(t.memoItem.id, id));
  if (!row) throw new ORPCError("NOT_FOUND");
  return row;
}

/** Only a reviewer handles an item that isn't their own; to anyone else it isn't there. */
async function reviewable(context: SignedIn, id: string) {
  const row = await found(context, id);
  if (!mayReview(context.viewer))
    throw new ORPCError(row.authorId === context.viewer.id ? "FORBIDDEN" : "NOT_FOUND");
  return row;
}

/** Rows as one person gets them: a linked event and a button only when they may use them. */
async function items(context: SignedIn, rows: Row[]): Promise<MemoItem[]> {
  const { db, viewer } = context;
  const authors = await peopleById(db, [...new Set(rows.map((r) => r.authorId))]);
  const groupIds = rows.flatMap((r) =>
    r.audience.scope === "staffGroup" ? [r.audience.groupId] : [],
  );
  const groups = groupIds.length
    ? await db
        .select({ id: t.staffGroup.id, name: t.staffGroup.name })
        .from(t.staffGroup)
        .where(inArray(t.staffGroup.id, groupIds))
    : [];
  const events = await seenSchoolEvents(
    context,
    rows.flatMap((r) => (r.when?.kind === "event" ? [r.when.eventId] : [])),
  );
  const places = rows.some((r) => r.button) ? await placesFor(context) : new Set<MemoPlace>();
  return rows.map(({ note, editedAt, when, button, ...r }) => {
    const author = mustExist(authors.get(r.authorId));
    const groupId = r.audience.scope === "staffGroup" ? r.audience.groupId : undefined;
    const groupName = groups.find((g) => g.id === groupId)?.name;
    const writer = mayReview(viewer) || r.authorId === viewer.id;
    const event = when?.kind === "event" ? events.get(when.eventId) : undefined;
    const usable = button ? places.has(button) : false;
    const shownWhen: MemoItem["when"] | null =
      when?.kind !== "event"
        ? when
        : event
          ? {
              ...when,
              event: { startsAt: event.startsAt, endsAt: event.endsAt, allDay: event.allDay },
            }
          : writer
            ? when
            : null;
    return {
      id: r.id,
      schoolId: r.schoolId,
      weekOf: r.weekOf,
      authorId: r.authorId,
      author: {
        givenName: author.givenName,
        familyName: author.familyName,
        ...(author.arabicName && { arabicName: author.arabicName }),
      },
      heading: r.heading,
      body: r.body,
      audience: r.audience,
      status: r.status,
      ...(shownWhen && { when: shownWhen }),
      ...(button && (usable || writer) && { button: { place: button, usable } }),
      ...(groupName && { groupName }),
      ...(note && { note }),
      ...(editedAt && { editedAt }),
    };
  });
}

const one = async (context: SignedIn, row: Row | undefined) =>
  mustExist((await items(context, [mustExist(row)]))[0]);

/**
 * The announcements' rule for who an audience reaches, narrowed to the parents or the students when
 * a part is for only one of them. Undefined: everything, for someone who sees every notice.
 */
async function memoReaches(context: SignedIn, a: Column) {
  const reached = await reachedBy(context, a);
  const to = sql`coalesce(${a}->>'to', 'both')`;
  return reached && and(reached, inArray(to, ["both", ...can.memoReaderGroups(context.viewer)]));
}

// The published audience, an author's own items and the review queue. Shared by week and search.
export async function readableMemo(context: SignedIn) {
  const m = t.memoItem;
  return mayReview(context.viewer)
    ? undefined
    : or(
        eq(m.authorId, context.viewer.id),
        and(eq(m.status, "published"), await memoReaches(context, m.audience)),
      );
}

export const memo = {
  week: os.memo.week.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    const weekOf = mondayOf(input.weekOf ?? context.today);
    const m = t.memoItem;
    const where = and(eq(m.weekOf, weekOf), await readableMemo(context));
    const rows = await db.select().from(m).where(where).orderBy(asc(m.createdAt), asc(m.id));
    const contributor = mayContribute(viewer);
    const grades = contributor
      ? await db
          .selectDistinct({ level: t.section.gradeLevel })
          .from(t.section)
          .orderBy(asc(t.section.gradeLevel))
      : [];
    return {
      weekOf,
      items: await items(context, rows),
      mayContribute: contributor,
      mayReview: mayReview(viewer),
      gradeLevels: grades.map((g) => g.level),
    };
  }),
  add: os.memo.add.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    if (!mayContribute(viewer)) throw new ORPCError("FORBIDDEN");
    await groupMustExist(db, input.audience);
    await eventMustExist(context, input.when);
    const [row] = await db
      .insert(t.memoItem)
      .values({
        id: `memo-${crypto.randomUUID()}`,
        schoolId: context.schoolId,
        weekOf: mondayOf(input.weekOf),
        authorId: viewer.id,
        heading: input.heading,
        body: input.body,
        audience: input.audience,
        when: input.when,
        button: input.button,
        // A reviewer's own item needs no second look.
        status: mayReview(viewer) ? "approved" : "submitted",
        createdAt: await stamp(db),
      })
      .returning();
    return one(context, row);
  }),
  edit: os.memo.edit.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    const row = await found(context, input.id);
    const reviewer = mayReview(viewer);
    if (!reviewer && row.authorId !== viewer.id) throw new ORPCError("NOT_FOUND");
    // Once approved, only a reviewer changes it, so nothing reaches readers unreviewed; an author
    // whose role was taken away changes nothing.
    const open = inArray(t.memoItem.status, ["submitted", "returned"]);
    if (
      !reviewer &&
      (!mayContribute(viewer) || !(row.status === "submitted" || row.status === "returned"))
    )
      throw new ORPCError("FORBIDDEN");
    await groupMustExist(db, input.audience);
    await eventMustExist(context, input.when, row.when ?? undefined);
    const [updated] = await db
      .update(t.memoItem)
      .set({
        heading: input.heading,
        body: input.body,
        audience: input.audience,
        when: input.when ?? null,
        button: input.button ?? null,
        // The author's change goes back into the queue; a published item shows "Updated".
        ...(!reviewer && { status: "submitted" as const }),
        ...(row.status === "published" && { editedAt: await stamp(db) }),
      })
      // Still open when written, so a publish in between isn't undone by the author's save.
      .where(reviewer ? eq(t.memoItem.id, row.id) : and(eq(t.memoItem.id, row.id), open))
      .returning();
    if (!updated) throw new ORPCError("FORBIDDEN");
    return one(context, updated);
  }),
  review: os.memo.review.handler(async ({ context, input }) => {
    const { db } = context;
    const row = await reviewable(context, input.id);
    if (row.status === "published") throw new ORPCError("FORBIDDEN");
    const { decision } = input;
    const change =
      decision.kind === "approve"
        ? { status: "approved" as const, note: null }
        : decision.kind === "sendBack"
          ? { status: "returned" as const, note: decision.note }
          : { weekOf: addDays(row.weekOf, 7) };
    const [updated] = await db
      .update(t.memoItem)
      .set(change)
      // Not published in between by another reviewer.
      .where(and(eq(t.memoItem.id, row.id), ne(t.memoItem.status, "published")))
      .returning();
    if (!updated) throw new ORPCError("FORBIDDEN");
    return one(context, updated);
  }),
  publish: os.memo.publish.handler(async ({ context, input }) => {
    const { db } = context;
    if (!mayReview(context.viewer)) throw new ORPCError("FORBIDDEN");
    const weekOf = mondayOf(input.weekOf);
    const rows = await db
      .update(t.memoItem)
      .set({ status: "published" })
      .where(and(eq(t.memoItem.weekOf, weekOf), eq(t.memoItem.status, "approved")))
      .returning();
    // One notice to each person a new item reaches; it names no item, so nobody learns of the others'.
    const staff = new Set<PersonId>();
    const students = new Set<PersonId>();
    const guardiansOf = new Set<PersonId>();
    const reached = await Promise.all(
      rows.map(async ({ audience }) => ({
        to: "to" in audience ? audience.to : "both",
        ...(await recipients(db, audience, context.today)),
      })),
    );
    for (const r of reached) {
      for (const id of r.staff) staff.add(id);
      if (r.to !== "parents") for (const id of r.students) students.add(id);
      if (r.to !== "students") for (const id of r.students) guardiansOf.add(id);
    }
    if (rows.length > 0)
      await context.notify?.({
        title: `Memo, week of ${weekOf}`,
        body: "This week's memo is out. Open school-os to read the items for you.",
        translations: {
          ar: {
            title: `مذكرة أسبوع ${weekOf}`,
            body: "صدرت مذكرة هذا الأسبوع. افتح school-os لقراءة ما يخصك.",
          },
        },
        people: [...staff, ...students],
        guardiansOf: [...guardiansOf],
      });
    return { published: rows.length };
  }),
};
