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
  changeNotice,
  dateTrouble,
  lockMemo,
  mondayOf,
  movable,
  needsChange,
  noSchool,
  openWeek,
  reachOfParts,
  readyIn,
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
  const held = await heldOf(db, rows);
  return rows.map(({ note, editedAt, movedFrom, when, button, ...r }) => {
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
      ...(movedFrom && writer && { movedFrom }),
      ...(held.has(r.id) && writer && { held: held.get(r.id) }),
    };
  });
}

/** Which of these items are held from their memo now. One that is out never is. */
async function heldOf(db: SchoolDb, rows: Row[]) {
  const { memoSettings } = await schoolRow(db);
  return dateTrouble(
    db,
    rows.filter((r) => r.status !== "published"),
    memoSettings,
    await stamp(db),
  );
}

/** `weekOf`, or this week when it has passed: nothing unsent is put where nobody looks. */
const notPast = (weekOf: string, at: string) => {
  const thisWeek = mondayOf(at.slice(0, 10));
  return weekOf < thisWeek ? thisWeek : weekOf;
};

/**
 * The week an unsent item is in once it is approved or changed: its own, or the next open one when
 * that has closed or passed unsent. Held there, it shows under "Needs a change".
 */
async function settle(db: SchoolDb, row: Row) {
  const { memoSettings } = await schoolRow(db);
  const at = await stamp(db);
  const weekOf = await openWeek(db, notPast(row.weekOf, at), memoSettings, at);
  return weekOf === row.weekOf ? {} : { weekOf, movedFrom: null };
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
    // And the author's own parts that left this week's memo unsent, so they see where those went;
    // on this week's page, also every item that needs a change, and any a past week left unsent.
    const current = weekOf === mondayOf(context.today);
    const where = and(
      or(
        eq(m.weekOf, weekOf),
        and(eq(m.movedFrom, weekOf), eq(m.authorId, viewer.id), ne(m.status, "published")),
        current ? ne(m.status, "published") : undefined,
      ),
      await readableMemo(context),
    );
    const seen = await db.select().from(m).where(where).orderBy(asc(m.createdAt), asc(m.id));
    const held = await heldOf(db, seen);
    const rows = seen.filter(
      (r) =>
        r.weekOf === weekOf ||
        (r.movedFrom === weekOf && r.authorId === viewer.id) ||
        needsChange(r, held) ||
        // Only this week's query reaches back: sent by hand, or older than sending, nothing moves it.
        (current && r.weekOf < weekOf && r.status !== "published"),
    );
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
          weekOf: await weekFor(notPast(mondayOf(input.weekOf), now)),
          authorId: viewer.id,
          heading: input.heading,
          body: input.body,
          audience: input.audience,
          when: input.when,
          button: input.button,
          // A reviewer's own item needs no second look. Where the school checks none, others stay
          // "submitted" and go out anyway (readyIn), so turning checking on holds them again.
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
    const reviewer = mayReview(viewer);
    await groupMustExist(db, input.audience);
    const updated = await db.transaction(async (tx) => {
      await lockMemo(tx);
      const inTx = { ...context, db: tx };
      // Read under the lock: a memo going out may just have sent or moved it.
      const row = await found(inTx, input.id);
      if (!reviewer && row.authorId !== viewer.id) throw new ORPCError("NOT_FOUND");
      const needed = needsChange(row, await heldOf(tx, [row]));
      // Once approved, only a reviewer changes it, so nothing reaches readers unreviewed, unless it
      // is held and so can't go anywhere; where the school checks nothing, its author changes it
      // until it goes out. An author whose role was taken away changes nothing.
      const { memoSettings } = await schoolRow(tx);
      const theirs =
        needed || row.status === "submitted" || (!memoSettings.check && row.status === "approved");
      if (!reviewer && (!mayContribute(viewer) || !theirs)) throw new ORPCError("FORBIDDEN");
      await eventMustExist(inTx, input.when, row.when ?? undefined);
      const change = {
        heading: input.heading,
        body: input.body,
        audience: input.audience,
        when: input.when ?? null,
        button: input.button ?? null,
        // The author's change goes back into the queue; a published item shows "Updated".
        ...(!reviewer && { status: "submitted" as const, note: null }),
        ...(row.status === "published" && { editedAt: await stamp(tx) }),
      };
      const [changed] = await tx
        .update(t.memoItem)
        .set({ ...change, ...(row.status !== "published" && (await settle(tx, row))) })
        .where(eq(t.memoItem.id, row.id))
        .returning();
      return changed;
    });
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
      // One that is out stays as it went.
      if (row.status === "published") throw new ORPCError("FORBIDDEN");
      const change = await (async () => {
        if (decision.kind === "sendBack") {
          // Said now, whatever the school's settings; the sweep doesn't say it twice.
          await context.storeNotices?.(tx, [changeNotice(row)]);
          return { status: "returned" as const, note: decision.note, writerTold: true };
        }
        // A held item is checked, and stays held.
        if (decision.kind === "approve")
          return { status: "approved" as const, note: null, ...(await settle(tx, row)) };
        // A week later than this one's, or than its own when that is still to come.
        const next = addDays(notPast(row.weekOf, at), 7);
        const weekOf = await openWeek(tx, next, memoSettings, at);
        return { weekOf, movedFrom: null };
      })();
      const [changed] = await tx
        .update(t.memoItem)
        .set(change)
        .where(eq(t.memoItem.id, row.id))
        .returning();
      return changed;
    });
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
      const ready = await tx.$count(t.memoItem, await readyIn(tx, weekOf, settings, at));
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
    const at = await stamp(db);
    const ready = mustExist(await readyIn(db, weekOf, memoSettings, at));
    const rows = await db.select().from(t.memoItem).where(ready);
    const unchecked = await db.$count(
      t.memoItem,
      and(await movable(db, weekOf, memoSettings, at), not(ready)),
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
          or(
            await readyIn(db, mondayOf(input.weekOf), memoSettings, await stamp(db)),
            eq(m.status, "published"),
          ),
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
    return settingsView(context.db);
  }),
  setSettings: os.memo.setSettings.handler(async ({ context, input }) => {
    const { db, viewer, schoolId } = context;
    can.changeSchoolSettings(viewer);
    await audit.change(db, async (tx) => {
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
    return settingsView(db);
  }),
};

/** The stored settings, and where this week's items go once its send time passed with no outcome. */
async function settingsView(db: SchoolDb) {
  const { memoSettings: s } = await schoolRow(db);
  const at = await stamp(db);
  const week = mondayOf(at.slice(0, 10));
  const passed = runs(week, s) && sendsAt(week, s) <= at && !(await weekRow(db, week))?.outcome;
  return {
    ...MemoSettings.parse(s),
    ...(passed && { nextWeekOf: await openWeek(db, week, s, at) }),
  };
}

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
