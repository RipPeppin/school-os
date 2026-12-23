// The weekly memo (issue 481): staff the school names add items, a reviewer checks them, they go out
// at the school's time or by hand (memo-schedule.ts), and each reader gets only the published items
// whose audience reaches them (docs/privacy.md).
import { ORPCError } from "@orpc/server";
import {
  holds,
  MemoSettings,
  PersonId,
  reachOf,
  type MemoAudience,
  type MemoItem,
  type MemoPlace,
  type MemoWhen,
} from "@school-os/contract";
import { and, asc, eq, inArray, ne, or, sql, type Column, not } from "drizzle-orm";
import { authed, can, mustExist, type SignedIn, type Viewer } from "./access.ts";
import { reachedBy, reachFilter } from "./announcements.ts";
import * as audit from "./audit.ts";
import { seenSchoolEvents } from "./calendar.ts";
import { addDays, school as schoolRow, schoolNow as stamp } from "./clock.ts";
import { peopleById } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { eatersOf } from "./lunch.ts";
import {
  addByAt,
  goesOut,
  lockMemo,
  mondayOf,
  noSchool,
  openWeek,
  reachOfParts,
  release,
  runs,
  sendsAt,
  weekRow,
  withinLate,
} from "./memo-schedule.ts";
import { guardianLinks } from "./notifications.ts";

const os = authed;
type Row = typeof t.memoItem.$inferSelect;

const mayReview = (p: Viewer) => holds(p, "reviewMemo");
const mayContribute = (p: Viewer) => mayReview(p) || holds(p, "contributeToMemo");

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
async function placesFor(context: SignedIn, children?: Viewer[]) {
  const places = new Set<MemoPlace>(["surveys", "calendar"]);
  const { viewer } = context;
  if (can.useConferences(viewer)) places.add("conferences");
  if ((await eatersOf(context, children)).length > 0) places.add("lunch");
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

/** Who the rows are for: the signed-in person, or the reader a reviewer previews the memo as. */
type Reader = {
  viewer: Viewer;
  events: (ids: string[]) => ReturnType<typeof seenSchoolEvents>;
  places: () => Promise<Set<MemoPlace>>;
};

const signedInReader = (context: SignedIn): Reader => ({
  viewer: context.viewer,
  events: (ids) => seenSchoolEvents(context, ids),
  places: () => placesFor(context),
});

/** Rows as one person gets them: a linked event and a button only when they may use them. */
async function items(
  context: SignedIn,
  rows: Row[],
  reader = signedInReader(context),
): Promise<MemoItem[]> {
  const { db } = context;
  const { viewer } = reader;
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
  const events = await reader.events(
    rows.flatMap((r) => (r.when?.kind === "event" ? [r.when.eventId] : [])),
  );
  const places = rows.some((r) => r.button) ? await reader.places() : new Set<MemoPlace>();
  return rows.map(({ note, editedAt, movedFrom, movedWhy, when, button, ...r }) => {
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
      // A reviewer's words to the writer: never a reader's to see.
      ...(note && writer && { note }),
      ...(editedAt && { editedAt }),
      ...(movedFrom && movedWhy && writer && { movedFrom, movedWhy }),
    };
  });
}

const one = async (context: SignedIn, row: Row | undefined) =>
  mustExist((await items(context, [mustExist(row)]))[0]);

/**
 * The announcements' rule for who an audience reaches, narrowed to the parents or the students when
 * a part is for only one of them. Undefined: everything, for someone who sees every notice.
 */
const forReaders = (viewer: Viewer, a: Column) =>
  inArray(sql`coalesce(${a}->>'to', 'both')`, ["both", ...can.memoReaderGroups(viewer)]);

async function memoReaches(context: SignedIn, a: Column) {
  const reached = await reachedBy(context, a);
  return reached && and(reached, forReaders(context.viewer, a));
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
    // And the author's own parts that left this week's memo unsent, so they see where those went.
    const where = and(
      or(
        eq(m.weekOf, weekOf),
        and(eq(m.movedFrom, weekOf), eq(m.authorId, viewer.id), ne(m.status, "published")),
      ),
      await readableMemo(context),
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
      items: await items(context, rows),
      mayContribute: contributor,
      mayReview: mayReview(viewer),
      gradeLevels: grades.map((g) => g.level),
      ...(contributor && { schedule: await scheduleOf(db, weekOf, await stamp(db)) }),
    };
  }),
  add: os.memo.add.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    if (!mayContribute(viewer)) throw new ORPCError("FORBIDDEN");
    await groupMustExist(db, input.audience);
    await eventMustExist(context, input.when);
    const { memoSettings: settings } = await schoolRow(db);
    const now = await stamp(db);
    const row = await db.transaction(async (tx) => {
      await lockMemo(tx);
      // A closed week takes no more parts, and after the last time to add one a part waits for the
      // next memo. A reviewer may still add to one that isn't closed.
      const weekFor = async (from: string): Promise<string> => {
        const open = await openWeek(tx, from, settings, now);
        return !mayReview(viewer) && settings.auto && now >= addByAt(open, settings)
          ? weekFor(addDays(open, 7))
          : open;
      };
      const [added] = await tx
        .insert(t.memoItem)
        .values({
          id: `memo-${crypto.randomUUID()}`,
          schoolId: context.schoolId,
          weekOf: await weekFor(mondayOf(input.weekOf)),
          authorId: viewer.id,
          heading: input.heading,
          body: input.body,
          audience: input.audience,
          when: input.when,
          button: input.button,
          // A reviewer's own item needs no second look. Where the school checks none, others stay
          // "submitted" and go out anyway (goesOut), so turning checking on holds them again.
          status: mayReview(viewer) ? "approved" : "submitted",
          createdAt: now,
        })
        .returning();
      return added;
    });
    return one(context, row);
  }),
  edit: os.memo.edit.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    const row = await found(context, input.id);
    const reviewer = mayReview(viewer);
    if (!reviewer && row.authorId !== viewer.id) throw new ORPCError("NOT_FOUND");
    // Once approved, only a reviewer changes it, so nothing reaches readers unreviewed; an author
    // whose role was taken away changes nothing.
    // Where the school checks no parts, its author changes it until it goes out.
    const { memoSettings } = await schoolRow(db);
    const unsent: Row["status"][] = memoSettings.check
      ? ["submitted", "returned"]
      : ["submitted", "returned", "approved"];
    const open = inArray(t.memoItem.status, unsent);
    if (!reviewer && (!mayContribute(viewer) || !unsent.includes(row.status)))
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
        ...(!reviewer && { status: "submitted" as const, note: null }),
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
    const { decision } = input;
    const { memoSettings } = await schoolRow(db);
    const at = await stamp(db);
    const updated = await db.transaction(async (tx) => {
      await lockMemo(tx);
      // Read under the lock: a memo going out may just have moved it.
      const row = await reviewable({ ...context, db: tx }, input.id);
      const change =
        decision.kind === "approve"
          ? { status: "approved" as const, note: null }
          : decision.kind === "sendBack"
            ? { status: "returned" as const, note: decision.note }
            : { weekOf: await openWeek(tx, addDays(row.weekOf, 7), memoSettings, at) };
      const [changed] = await tx
        .update(t.memoItem)
        .set(change)
        // Not published in between by another reviewer.
        .where(and(eq(t.memoItem.id, row.id), ne(t.memoItem.status, "published")))
        .returning();
      return changed;
    });
    if (!updated) throw new ORPCError("FORBIDDEN");
    return one(context, updated);
  }),
  publish: os.memo.publish.handler(async ({ context, input }) => {
    const { db, viewer, schoolId, today } = context;
    if (!mayReview(viewer)) throw new ORPCError("FORBIDDEN");
    const weekOf = mondayOf(input.weekOf);
    const { memoSettings: settings } = await schoolRow(db);
    const at = await stamp(db);
    return db.transaction(async (tx) => {
      await lockMemo(tx);
      const ready = await tx.$count(t.memoItem, readyIn(weekOf, settings));
      // Nothing checked: send nothing and leave the parts where they are.
      if (!ready) {
        if ((await weekRow(tx, weekOf))?.outcome === "sent") throw new ORPCError("CONFLICT");
        return { published: 0, moved: 0 };
      }
      const done = await release(tx, weekOf, { schoolId, settings, by: viewer.id }, { at, today });
      if (!done) throw new ORPCError("CONFLICT");
      // With the week's claim: it is never left sent with nobody told.
      await context.storeNotices?.(tx, done.notices);
      return { published: done.published, moved: done.moved };
    });
  }),
  sendPlan: os.memo.sendPlan.handler(async ({ context, input }) => {
    const { db } = context;
    if (!mayReview(context.viewer)) throw new ORPCError("FORBIDDEN");
    const weekOf = mondayOf(input.weekOf);
    const { memoSettings } = await schoolRow(db);
    const rows = await db.select().from(t.memoItem).where(readyIn(weekOf, memoSettings));
    const unchecked = await db.$count(
      t.memoItem,
      and(
        eq(t.memoItem.weekOf, weekOf),
        ne(t.memoItem.status, "published"),
        not(goesOut(memoSettings)),
      ),
    );
    const reach = await reachOfParts(db, rows, context.today);
    const links = await guardianLinks(db, reach.guardiansOf);
    return {
      parts: rows.length,
      unchecked,
      parents: new Set(links.filter((l) => l.receivesNotices).map((l) => l.id)).size,
      students: reach.students.length,
      staff: reach.staff.length,
    };
  }),
  preview: os.memo.preview.handler(async ({ context, input }) => {
    const { db, viewer, today } = context;
    if (!mayReview(viewer)) throw new ORPCError("FORBIDDEN");
    const kind = input.reader;
    const { memoSettings } = await schoolRow(db);
    // A made-up reader of that kind, never a real family: the audience and event rules below are the
    // ones a real reader's memo goes through.
    const person: Viewer = {
      ...viewer,
      id: PersonId.parse("memo-preview"),
      roles: [kind === "staff" ? "teacher" : kind],
      gradeLevel: input.gradeLevel ?? null,
      access: [],
    };
    const child: Viewer = { ...person, roles: ["student"] };
    const reach = reachOf(
      { person, today, teaches: new Set(), covers: new Set(), children: [] },
      kind === "staff" ? [] : [child],
      [],
      false,
    );
    const m = t.memoItem;
    const rows = await db
      .select()
      .from(m)
      .where(
        and(
          eq(m.weekOf, mondayOf(input.weekOf)),
          or(goesOut(memoSettings), eq(m.status, "published")),
          reachFilter(m.audience, {
            everything: false,
            familyAlerts: false,
            staff: kind === "staff",
            staffGroupIds: [],
            families: [],
            runs: [],
            gradeLevels: reach.students.flatMap((s) => s.gradeLevel ?? []),
            sectionIds: [],
          }),
          forReaders(person, m.audience),
        ),
      )
      .orderBy(asc(m.createdAt), asc(m.id));
    const as = { ...context, viewer: person };
    return {
      items: await items(context, rows, {
        viewer: person,
        events: (ids) => seenSchoolEvents(as, ids, reach),
        places: () => placesFor(as, kind === "parent" ? [child] : []),
      }),
    };
  }),
  settings: os.memo.settings.handler(async ({ context }) => {
    can.changeSchoolSettings(context.viewer);
    return MemoSettings.parse((await schoolRow(context.db)).memoSettings);
  }),
  setSettings: os.memo.setSettings.handler(async ({ context, input }) => {
    const { db, viewer, schoolId } = context;
    can.changeSchoolSettings(viewer);
    return audit.change(db, async (tx) => {
      const [row] = await tx.select().from(t.school).for("update");
      const stored = mustExist(row).memoSettings;
      const before = MemoSettings.parse(stored);
      const after = MemoSettings.parse({ ...before, ...input });
      if (MemoSettings.keyof().options.every((k) => before[k] === after[k]))
        return { result: after, audit: null };
      // A time already past when sending is turned on or moved never fires by itself.
      const moved =
        after.auto && (!before.auto || before.day !== after.day || before.time !== after.time);
      const now = await stamp(tx);
      const since = moved ? now : stored.since;
      // Turning it on starts with this week; earlier ones are left as they are.
      const from = after.auto && !before.auto ? mondayOf(now.slice(0, 10)) : stored.from;
      await tx
        .update(t.school)
        .set({ memoSettings: { ...after, ...(since && { since }), ...(from && { from }) } });
      return {
        result: after,
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: schoolId,
          action: "memoSettings.changed",
          before,
          after,
        },
      };
    });
  }),
};

const readyIn = (weekOf: string, settings: MemoSettings) =>
  and(eq(t.memoItem.weekOf, weekOf), goesOut(settings));

/** Where a week's memo stands: when it went or goes out, and the last time to add to it. */
async function scheduleOf(db: SchoolDb, weekOf: string, at: string) {
  const { memoSettings: s } = await schoolRow(db);
  const row = await weekRow(db, weekOf);
  const due = sendsAt(weekOf, s);
  const on = runs(weekOf, s);
  const passed = on && due <= at;
  // Inside its late window the sweep is about to send it; otherwise a passed week never goes.
  const never = passed && ((s.since !== undefined && due <= s.since) || !withinLate(due, at));
  return {
    checked: s.check,
    state: row?.outcome ?? (never ? ("missed" as const) : ("waiting" as const)),
    ...(row?.outcome && row.at && { at: row.at }),
    // Only a time still to come: a past one is never offered as when it goes out.
    ...(on && !passed && { sendsAt: due, addBy: addByAt(weekOf, s) }),
    noSchool: s.skipNoSchool && (await noSchool(db, weekOf)),
  };
}
