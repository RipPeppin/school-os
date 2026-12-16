// The weekly memo (issue 481): staff the school names add items, a reviewer approves and publishes
// them, and each reader gets only the published items whose audience reaches them (docs/privacy.md).
import { ORPCError } from "@orpc/server";
import { holds, type MemoAudience, type MemoItem, type PersonId } from "@school-os/contract";
import { and, asc, eq, inArray, ne, or } from "drizzle-orm";
import { authed, mustExist, type SignedIn, type Viewer } from "./access.ts";
import { reachedBy, recipients } from "./announcements.ts";
import { addDays, schoolNow as stamp } from "./clock.ts";
import { peopleById } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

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

async function items(db: SchoolDb, rows: Row[]): Promise<MemoItem[]> {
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
  return rows.map(({ note, editedAt, ...r }) => {
    const author = mustExist(authors.get(r.authorId));
    const groupId = r.audience.scope === "staffGroup" ? r.audience.groupId : undefined;
    const groupName = groups.find((g) => g.id === groupId)?.name;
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
      category: r.category,
      audience: r.audience,
      status: r.status,
      ...(groupName && { groupName }),
      ...(note && { note }),
      ...(editedAt && { editedAt }),
    };
  });
}

const one = async (db: SchoolDb, row: Row | undefined) =>
  mustExist((await items(db, [mustExist(row)]))[0]);

export const memo = {
  week: os.memo.week.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    const weekOf = mondayOf(input.weekOf ?? context.today);
    const m = t.memoItem;
    // A reviewer sees the whole week; everyone else their own items and what was published for them.
    const where = mayReview(viewer)
      ? eq(m.weekOf, weekOf)
      : and(
          eq(m.weekOf, weekOf),
          or(
            eq(m.authorId, viewer.id),
            and(eq(m.status, "published"), await reachedBy(context, m.audience)),
          ),
        );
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
      items: await items(db, rows),
      mayContribute: contributor,
      mayReview: mayReview(viewer),
      gradeLevels: grades.map((g) => g.level),
    };
  }),
  add: os.memo.add.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    if (!mayContribute(viewer)) throw new ORPCError("FORBIDDEN");
    await groupMustExist(db, input.audience);
    const [row] = await db
      .insert(t.memoItem)
      .values({
        id: `memo-${crypto.randomUUID()}`,
        schoolId: context.schoolId,
        weekOf: mondayOf(input.weekOf),
        authorId: viewer.id,
        heading: input.heading,
        body: input.body,
        category: input.category,
        audience: input.audience,
        // A reviewer's own item needs no second look.
        status: mayReview(viewer) ? "approved" : "submitted",
        createdAt: await stamp(db),
      })
      .returning();
    return one(db, row);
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
    const [updated] = await db
      .update(t.memoItem)
      .set({
        heading: input.heading,
        body: input.body,
        category: input.category,
        audience: input.audience,
        // The author's change goes back into the queue; a published item shows "Updated".
        ...(!reviewer && { status: "submitted" as const }),
        ...(row.status === "published" && { editedAt: await stamp(db) }),
      })
      // Still open when written, so a publish in between isn't undone by the author's save.
      .where(reviewer ? eq(t.memoItem.id, row.id) : and(eq(t.memoItem.id, row.id), open))
      .returning();
    if (!updated) throw new ORPCError("FORBIDDEN");
    return one(db, updated);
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
    return one(db, updated);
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
    for (const r of rows) {
      const reached = await recipients(db, r.audience, context.today);
      for (const p of reached.staff) staff.add(p);
      for (const p of reached.students) students.add(p);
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
        guardiansOf: [...students],
      });
    return { published: rows.length };
  }),
};
