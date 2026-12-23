// When the weekly memo goes out (issue 858): the school's own day and time on its own clock, only the
// checked parts, and once a week. A week's `memo_week` row is the claim: it is written in the same
// transaction as the parts and their notices, so a restart or a second job can't send it again.
// Times are compared as wall-clock text, so a skipped or repeated daylight-saving hour never sends
// early or twice.
import { holds, PersonId, type MemoSettings } from "@school-os/contract";
import {
  and,
  arrayOverlaps,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notInArray,
  sql,
  type SQL,
} from "drizzle-orm";
import { can, withAccess } from "./access.ts";
import { recipients } from "./announcements.ts";
import { record } from "./audit.ts";
import { addDays, schoolNow, wallTimeIn } from "./clock.ts";
import { schoolSchema as t, type SchoolConnection, type SchoolDb } from "./db/index.ts";
import type { NewNotice, Notifications } from "./notifications.ts";

/**
 * The stored settings. `since`: a send time at or before it never fires. `from`: the Monday of the
 * week sending by itself was turned on; weeks before it are left alone, as with sending off.
 */
type Settings = MemoSettings & { since?: string; from?: string };
type Row = typeof t.memoItem.$inferSelect;

/** The actor on the audit entry of a memo that went out by itself: no person did it. */
const SYSTEM = PersonId.parse("system");
/** A server that was off at the set time still sends this long after it, and no later. */
const LATE_HOURS = 24;

/** The Monday of a date's week, "2026-12-14" for "2026-12-16". */
export const mondayOf = (date: string) =>
  addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

/** "2026-12-11T16:00:00": when the memo of `weekOf` goes out, on the school's clock. */
export const sendsAt = (weekOf: string, s: MemoSettings) =>
  `${addDays(weekOf, s.day - 1)}T${s.time}:00`;

/**
 * The last time to add a part to it: that day and time on or before it goes out. A later time on the
 * day it goes out means until it goes out, not until that day a week earlier.
 */
export function addByAt(weekOf: string, s: MemoSettings) {
  const due = sendsAt(weekOf, s);
  const at = `${addDays(weekOf, s.addByDay - 1)}T${s.addByTime}:00`;
  if (at <= due) return at;
  return s.addByDay === s.day ? due : `${addDays(weekOf, s.addByDay - 8)}T${s.addByTime}:00`;
}

const hoursFrom = (wall: string, hours: number) =>
  new Date(Date.parse(`${wall}Z`) + hours * 3_600_000).toISOString().slice(0, 19);

/** May a memo due at `due` still go out by itself at `at`? */
export const withinLate = (due: string, at: string) => at < hoursFrom(due, LATE_HOURS);

/**
 * Are all of that week's school days (the days classes meet) school-wide, all-day holidays? A school
 * with no classes here hasn't told us its school days, so nothing is skipped: a memo in a holiday is
 * seen and harmless, one held back in a school week is not.
 */
export async function noSchool(db: SchoolDb, weekOf: string) {
  const sections = await db.select({ days: t.section.days }).from(t.section);
  const meeting = new Set(sections.flatMap((s) => s.days));
  if (!meeting.size) return false;
  const days = [...meeting].map((d) => addDays(weekOf, d - 1));
  const holidays = (
    await db
      .select()
      .from(t.calendarEvent)
      .where(
        and(
          eq(t.calendarEvent.kind, "holiday"),
          eq(t.calendarEvent.allDay, true),
          lte(t.calendarEvent.startsAt, `${addDays(weekOf, 6)}T23:59:59`),
          gte(t.calendarEvent.endsAt, `${weekOf}T00:00:00`),
        ),
      )
  ).filter((h) => h.audience.scope === "school");
  return days.every((day) =>
    holidays.some((h) => h.startsAt.slice(0, 10) <= day && day <= h.endsAt.slice(0, 10)),
  );
}

export async function weekRow(db: SchoolDb, weekOf: string) {
  const [row] = await db.select().from(t.memoWeek).where(eq(t.memoWeek.weekOf, weekOf));
  return row;
}

/** Held for the transaction, so an item is added or approved before a memo goes out or after it. */
export const lockMemo = (tx: SchoolDb) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext('memo'))`);

/**
 * Has this week's memo gone out by itself, or lost its chance to? Sent, skipped, nothing sent,
 * missed, or its send time has passed. No unsent item stays in such a week.
 */
const closed = async (db: SchoolDb, weekOf: string, s: Settings, at: string) =>
  (runs(weekOf, s) && sendsAt(weekOf, s) <= at) || Boolean((await weekRow(db, weekOf))?.outcome);

/** Does this week's memo go by itself: sending is on, and was by then? */
export const runs = (weekOf: string, s: Settings) => s.auto && !(s.from && weekOf < s.from);

/** `weekOf`, or the first week after it that isn't closed. */
export async function openWeek(
  db: SchoolDb,
  weekOf: string,
  s: Settings,
  at: string,
): Promise<string> {
  return (await closed(db, weekOf, s, at)) ? openWeek(db, addDays(weekOf, 7), s, at) : weekOf;
}

/** When the memo of `weekOf` goes out, seen from `at`: its own time, or now if that has passed or it goes by hand. */
const goesOut = (weekOf: string, s: Settings, at: string) =>
  runs(weekOf, s) && sendsAt(weekOf, s) > at ? sendsAt(weekOf, s) : at;

/**
 * The items held from the memo they are in: their linked event was deleted, or their day or event is
 * over before it goes out. Worked out each time and never stored, so only a new date or link (or
 * none) lets such an item go.
 */
export async function dateTrouble(
  db: SchoolDb,
  rows: Pick<Row, "id" | "when" | "weekOf">[],
  s: Settings,
  at: string,
) {
  const eventIds = rows.flatMap(({ when }) => (when?.kind === "event" ? [when.eventId] : []));
  const events = new Map(
    eventIds.length
      ? (await db.select().from(t.calendarEvent).where(inArray(t.calendarEvent.id, eventIds))).map(
          (e) => [e.id, e],
        )
      : [],
  );
  const trouble = new Map<string, "eventGone" | "past">();
  for (const { id, when, weekOf } of rows) {
    if (!when) continue;
    const out = goesOut(weekOf, s, at);
    if (when.kind === "day") {
      // A day, or an all-day event, lasts the whole day; a timed event is over at its end.
      if (when.day < out.slice(0, 10)) trouble.set(id, "past");
      continue;
    }
    const event = events.get(when.eventId);
    if (!event) trouble.set(id, "eventGone");
    else if (event.allDay ? event.endsAt.slice(0, 10) < out.slice(0, 10) : event.endsAt < out)
      trouble.set(id, "past");
  }
  return trouble;
}

/** `where`, without the held items. */
async function unheld(db: SchoolDb, where: SQL | undefined, s: Settings, at: string) {
  const rows = await db.select().from(t.memoItem).where(where);
  return and(
    where,
    isNull(t.memoItem.removedAt),
    notInArray(t.memoItem.id, [...(await dateTrouble(db, rows, s, at)).keys()]),
  );
}

/** Not out, not removed, and not sent back to its writer. */
const unsent = and(
  inArray(t.memoItem.status, ["submitted", "approved"]),
  isNull(t.memoItem.removedAt),
);

/**
 * The unchecked items among `rows` that only a checker can let out: all of them where the school
 * checks, and otherwise those whose writer may not add without a check today. Nothing written by
 * someone the school didn't choose reaches a reader unchecked (issue 857).
 */
export async function awaitingCheck(
  db: SchoolDb,
  rows: Pick<Row, "id" | "status" | "authorId">[],
  s: MemoSettings,
) {
  const submitted = rows.filter((r) => r.status === "submitted");
  const chosen = new Set<PersonId>();
  if (!s.check && submitted.length) {
    const writers = await db
      .select()
      .from(t.person)
      .where(
        inArray(
          t.person.id,
          submitted.map((r) => r.authorId),
        ),
      );
    for (const p of await withAccess(db, writers))
      if (can.contributeToMemo(p, { allStaff: false, check: false })) chosen.add(p.id);
  }
  return new Set(submitted.filter((r) => !chosen.has(r.authorId)).map((r) => r.id));
}

/** The items of a week that go out: checked ones, and where nobody checks, the chosen writers'. */
export async function readyIn(db: SchoolDb, weekOf: string, s: Settings, at: string) {
  const inWeek = eq(t.memoItem.weekOf, weekOf);
  if (s.check) return unheld(db, and(inWeek, eq(t.memoItem.status, "approved")), s, at);
  const where = and(inWeek, unsent);
  const waits = await awaitingCheck(db, await db.select().from(t.memoItem).where(where), s);
  return unheld(db, and(where, notInArray(t.memoItem.id, [...waits])), s, at);
}

/** A week's unsent items that nobody has to change: they move on when it closes. */
export const movable = (db: SchoolDb, weekOf: string, s: Settings, at: string) =>
  unheld(db, and(eq(t.memoItem.weekOf, weekOf), unsent), s, at);

/** Who a set of parts reaches; students' guardians are resolved when the notices are stored. */
export async function reachOfParts(db: SchoolDb, rows: Row[], today: string) {
  const staff = new Set<PersonId>();
  const students = new Set<PersonId>();
  const guardiansOf = new Set<PersonId>();
  const reached = await Promise.all(
    rows.map(async ({ audience }) => ({
      to: "to" in audience ? audience.to : "both",
      ...(await recipients(db, audience, today)),
    })),
  );
  for (const r of reached) {
    for (const id of r.staff) staff.add(id);
    if (r.to !== "parents") for (const id of r.students) students.add(id);
    if (r.to !== "students") for (const id of r.students) guardiansOf.add(id);
  }
  return { staff: [...staff], students: [...students], guardiansOf: [...guardiansOf] };
}

/** A notice to everyone who checks memo parts. */
async function toCheckers(
  db: SchoolDb,
  weekOf: string,
  text: Pick<NewNotice, "title" | "body"> & { ar: { title: string; body: string } },
): Promise<NewNotice> {
  const staff = await db
    .select()
    .from(t.person)
    .where(and(eq(t.person.disabled, false), arrayOverlaps(t.person.roles, ["admin", "teacher"])));
  const { ar, ...en } = text;
  return {
    ...en,
    translations: { ar },
    path: `/memo?week=${weekOf}`,
    people: (await withAccess(db, staff)).filter((p) => holds(p, "reviewMemo")).map((p) => p.id),
  };
}

/** Claims the week for one outcome; false when it already has one. */
async function claim(db: SchoolDb, weekOf: string, outcome: "sent" | "missed") {
  // Read under the caller's lock, not when the send began: an action it waited for came before it.
  const at = await schoolNow(db);
  const [row] = await db
    .insert(t.memoWeek)
    .values({ weekOf, outcome, at })
    .onConflictDoUpdate({
      target: t.memoWeek.weekOf,
      set: { outcome, at },
      setWhere: isNull(t.memoWeek.outcome),
    })
    .returning();
  return Boolean(row);
}

/** Moves a week's movable items to the next open week; returns how many. */
async function moveOn(tx: SchoolDb, weekOf: string, settings: Settings, at: string) {
  const where = await movable(tx, weekOf, settings, at);
  if (!(await tx.$count(t.memoItem, where))) return 0;
  const to = await openWeek(tx, addDays(weekOf, 7), settings, at);
  const rows = await tx
    .update(t.memoItem)
    .set({ weekOf: to, movedFrom: weekOf, undo: null })
    .where(where)
    .returning();
  return rows.length;
}

/** Tells the checkers, once, that items left a week without going out. */
const toldMoved = (tx: SchoolDb, weekOf: string, count: number) =>
  toCheckers(tx, weekOf, {
    title: `Memo items moved: ${count}, week of ${weekOf}`,
    body: "They didn't go out with that week's memo and are now in a later one.",
    ar: {
      title: `بنود المذكرة المنقولة: ${count}، أسبوع ${weekOf}`,
      body: "لم تُرسل مع مذكرة ذلك الأسبوع، وهي الآن في مذكرة لاحقة.",
    },
  });

/**
 * Sends one week's memo in the caller's transaction and returns the notices to send with it, or
 * undefined when it already has an outcome. `by` is who pressed "Send it now"; without it the memo
 * goes out by itself, and a week without school is skipped.
 */
export async function release(
  tx: SchoolDb,
  weekOf: string,
  { schoolId, settings, by }: { schoolId: string; settings: Settings; by?: PersonId },
  { at, today }: { at: string; today: string },
) {
  await lockMemo(tx);
  if (!(await claim(tx, weekOf, "sent"))) return undefined;
  const set = (outcome: "nothing" | "skipped") =>
    tx.update(t.memoWeek).set({ outcome }).where(eq(t.memoWeek.weekOf, weekOf));
  if (!by && settings.skipNoSchool && (await noSchool(tx, weekOf))) {
    await set("skipped");
    const moved = await moveOn(tx, weekOf, settings, at);
    const notices = moved ? [await toldMoved(tx, weekOf, moved)] : [];
    return { published: 0, moved, notices };
  }
  const rows = await tx
    .update(t.memoItem)
    .set({ status: "published", note: null, undo: null })
    .where(await readyIn(tx, weekOf, settings, at))
    .returning();
  const waiting = await tx.$count(t.memoItem, and(eq(t.memoItem.weekOf, weekOf), unsent));
  const moved = await moveOn(tx, weekOf, settings, at);
  if (rows.length === 0) {
    await set("nothing");
    // Nobody is told about a week that had nothing waiting for it.
    const notices = waiting
      ? [
          await toCheckers(tx, weekOf, {
            title: `No memo went out, week of ${weekOf}`,
            body: `No item was ready to send. Items moved to a later memo: ${waiting}.`,
            ar: {
              title: `لم تُرسل مذكرة أسبوع ${weekOf}`,
              body: `لم يكن أي بند جاهزًا للإرسال. البنود المنقولة إلى مذكرة لاحقة: ${waiting}.`,
            },
          }),
        ]
      : [];
    return { published: 0, moved, notices };
  }
  await record(tx, {
    schoolId,
    actorId: by ?? SYSTEM,
    subjectId: schoolId,
    action: "memo.sent",
    weekOf,
    parts: rows.length,
    byItself: !by,
  });
  // One notice to each person a part reaches; it names no part, so nobody learns of the others'.
  const reach = await reachOfParts(tx, rows, today);
  const notice: NewNotice = {
    title: `Memo, week of ${weekOf}`,
    body: "This week's memo is out. Open school-os to read the items for you.",
    translations: {
      ar: {
        title: `مذكرة أسبوع ${weekOf}`,
        body: "صدرت مذكرة هذا الأسبوع. افتح school-os لقراءة ما يخصك.",
      },
    },
    path: `/memo?week=${weekOf}`,
    people: [...reach.staff, ...reach.students],
    guardiansOf: reach.guardiansOf,
  };
  const notices = moved ? [notice, await toldMoved(tx, weekOf, moved)] : [notice];
  return { published: rows.length, moved, notices };
}

/** The day before: one reminder to the checkers, if parts are waiting. */
async function remind(tx: SchoolDb, weekOf: string, s: Settings, at: string) {
  const due = sendsAt(weekOf, s);
  const rows = await tx
    .select()
    .from(t.memoItem)
    .where(await movable(tx, weekOf, s, at));
  const waiting = (await awaitingCheck(tx, rows, s)).size;
  if (!waiting) return [];
  const [claimed] = await tx
    .insert(t.memoWeek)
    .values({ weekOf, reminded: true })
    .onConflictDoUpdate({
      target: t.memoWeek.weekOf,
      set: { reminded: true },
      setWhere: sql`not ${t.memoWeek.reminded} and ${t.memoWeek.outcome} is null`,
    })
    .returning();
  if (!claimed) return [];
  const [day, time] = [due.slice(0, 10), due.slice(11, 16)];
  return [
    await toCheckers(tx, weekOf, {
      title: `Memo items to check: ${waiting}`,
      body: `The memo goes out on ${day} at ${time}. Items not checked by then move to next week.`,
      ar: {
        title: `بنود المذكرة المنتظرة: ${waiting}`,
        body: `تُرسل المذكرة يوم ${day} الساعة ${time}. تنتقل البنود غير المراجَعة حينها إلى الأسبوع التالي.`,
      },
    }),
  ];
}

/** What is due for one week now, in the caller's transaction. */
async function step(
  tx: SchoolDb,
  weekOf: string,
  school: { schoolId: string; settings: Settings },
  { at, today }: { at: string; today: string },
): Promise<NewNotice[]> {
  await lockMemo(tx);
  const { settings } = school;
  const row = await weekRow(tx, weekOf);
  // What nobody has to change in a week that already has its outcome moves on.
  if (row?.outcome) {
    const moved = await moveOn(tx, weekOf, settings, at);
    return moved ? [await toldMoved(tx, weekOf, moved)] : [];
  }
  const due = sendsAt(weekOf, settings);
  // Sending was turned on or moved after this week's time: it never fires by itself.
  const passed = Boolean(settings.since && due <= settings.since);
  if (at < due) {
    if (at < hoursFrom(due, -24)) return [];
    if (settings.skipNoSchool && (await noSchool(tx, weekOf))) return [];
    return remind(tx, weekOf, settings, at);
  }
  if (!passed && withinLate(due, at))
    return (await release(tx, weekOf, school, { at, today }))?.notices ?? [];
  // Too late to go out by itself: its items move on, and the checkers hear once.
  const left = await movable(tx, weekOf, settings, at);
  if (!(await tx.$count(t.memoItem, left)) || !(await claim(tx, weekOf, "missed"))) return [];
  if (!(await moveOn(tx, weekOf, settings, at))) return [];
  return [
    await toCheckers(tx, weekOf, {
      title: `The memo didn't go out, week of ${weekOf}`,
      body: "Its time passed before it could go out. Its items moved to a later memo.",
      ar: {
        title: `لم تُرسل مذكرة أسبوع ${weekOf}`,
        body: "مضى موعدها قبل أن تُرسل. انتقلت بنودها إلى مذكرة لاحقة.",
      },
    }),
  ];
}

/** Sent back, or held for its date or event: its writer or a checker has to change it. */
export const needsChange = (row: Pick<Row, "id" | "status">, held: Map<string, unknown>) =>
  row.status === "returned" || (row.status !== "published" && held.has(row.id));

/** Tells an item's writer that it needs a change. */
export const changeNotice = (row: Pick<Row, "weekOf" | "heading" | "authorId">): NewNotice => ({
  title: `A memo item needs a change, week of ${row.weekOf}`,
  body: `“${row.heading}” can’t go out as it is. Open the memo to fix it.`,
  translations: {
    ar: {
      title: `بند في المذكرة يحتاج إلى تعديل، أسبوع ${row.weekOf}`,
      body: `لا يمكن إرسال «${row.heading}» كما هو. افتح المذكرة لتعديله.`,
    },
  },
  path: "/memo",
  people: [row.authorId],
});

/**
 * One notice to the writer when an item starts to need a change. `writerTold` only stops a second
 * one; nothing else reads it. Items from before sending started stay quiet.
 */
async function tellWriters(tx: SchoolDb, s: Settings, at: string): Promise<NewNotice[]> {
  await lockMemo(tx);
  const rows = await tx
    .select()
    .from(t.memoItem)
    .where(and(ne(t.memoItem.status, "published"), isNull(t.memoItem.removedAt)));
  const held = await dateTrouble(tx, rows, s, at);
  const needing = rows.filter((r) => needsChange(r, held));
  await tx
    .update(t.memoItem)
    .set({ writerTold: false })
    .where(
      and(
        eq(t.memoItem.writerTold, true),
        notInArray(
          t.memoItem.id,
          needing.map((r) => r.id),
        ),
      ),
    );
  const thisWeek = mondayOf(at.slice(0, 10));
  const fresh = needing.filter((r) => !r.writerTold && (r.weekOf >= thisWeek || runs(r.weekOf, s)));
  if (!fresh.length) return [];
  await tx
    .update(t.memoItem)
    .set({ writerTold: true })
    .where(
      inArray(
        t.memoItem.id,
        fresh.map((r) => r.id),
      ),
    );
  return fresh.map(changeNotice);
}

/** The server's sweep (main.ts) calls this for each school; safe to run as often as you like. */
export async function runMemo(
  { schoolId, db }: SchoolConnection,
  notifications: Pick<Notifications, "store" | "enqueue">,
) {
  const [row] = await db.select().from(t.school);
  if (!row) return;
  const at = wallTimeIn(row.timeZone);
  const today = at.slice(0, 10);
  const thisWeek = mondayOf(today);
  let settings: Settings = row.memoSettings;
  // A new or restored school has sending on and no start yet: it starts here.
  if (settings.auto && !settings.from) {
    const start = { since: at, from: thisWeek };
    await db
      .update(t.school)
      .set({ memoSettings: sql`${t.school.memoSettings} || ${JSON.stringify(start)}::jsonb` });
    settings = { ...settings, ...start };
  }
  /** One step in its own transaction, with its notices stored in it. */
  const run = async (work: (tx: SchoolDb) => Promise<NewNotice[]>) => {
    const ids = await db.transaction(async (tx) => {
      const notices = await work(tx);
      return notices.length ? notifications.store({ schoolId, db: tx }, notices) : [];
    });
    // Queued once stored; the recovery sweep covers a crash here.
    await notifications.enqueue({ schoolId, db }, ids);
  };
  const school = { schoolId, settings };
  // Every week that still holds an unsent item, however long ago; and last week (inside its late
  // window), this one and next (its reminder can fall on this Sunday).
  const held = await db
    .selectDistinct({ weekOf: t.memoItem.weekOf })
    .from(t.memoItem)
    .where(and(ne(t.memoItem.status, "published"), lte(t.memoItem.weekOf, addDays(thisWeek, 7))));
  const weeks = new Set(held.map((h) => h.weekOf));
  for (const offset of [-7, 0, 7]) weeks.add(addDays(thisWeek, offset));
  // Sending by hand, only a week already sent has anything to do.
  const done = new Set(
    settings.auto
      ? []
      : (await db.select().from(t.memoWeek).where(isNotNull(t.memoWeek.outcome))).map(
          (w) => w.weekOf,
        ),
  );
  for (const weekOf of [...weeks].filter((w) => runs(w, settings) || done.has(w)).toSorted())
    // oxlint-disable-next-line no-await-in-loop -- one week's claim at a time
    await run((tx) => step(tx, weekOf, school, { at, today }));
  // After the moves, so an item is told about the memo it is now in.
  await run((tx) => tellWriters(tx, settings, at));
}
