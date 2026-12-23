// When the weekly memo goes out (issue 858): the school's own day and time on its own clock, only the
// checked parts, and once a week. A week's `memo_week` row is the claim: it is written in the same
// transaction as the parts and their notices, so a restart or a second job can't send it again.
// Times are compared as wall-clock text, so a skipped or repeated daylight-saving hour never sends
// early or twice.
import { holds, PersonId, type MemoSettings } from "@school-os/contract";
import { and, arrayOverlaps, eq, gte, inArray, isNull, lte, ne, sql, type SQL } from "drizzle-orm";
import { withAccess } from "./access.ts";
import { recipients } from "./announcements.ts";
import { record } from "./audit.ts";
import { addDays, wallTimeIn } from "./clock.ts";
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

/**
 * The items that go out: checked ones, or every one not sent back when nobody checks them, except
 * one held because its date had passed by the time it moved, which waits for a checker.
 */
export const goesOut = (s: MemoSettings) =>
  s.check
    ? sql`${t.memoItem.status} = 'approved'`
    : sql`(${t.memoItem.status} = 'approved' or (${t.memoItem.status} = 'submitted' and ${t.memoItem.movedWhy} is distinct from 'past'))`;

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
async function claim(db: SchoolDb, weekOf: string, outcome: "sent" | "missed", at: string) {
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

type Why = NonNullable<Row["movedWhy"]>;

/** Of these items, those whose day or linked event is over before the memo going out `at`. */
async function datePassed(tx: SchoolDb, where: SQL | undefined, at: string) {
  const dated = (
    await tx.select({ id: t.memoItem.id, when: t.memoItem.when }).from(t.memoItem).where(where)
  ).flatMap(({ id, when }) => (when ? [{ id, when }] : []));
  const events = dated.flatMap(({ when }) => (when.kind === "event" ? [when.eventId] : []));
  const ends = new Map(
    events.length
      ? (
          await tx
            .select({ id: t.calendarEvent.id, endsAt: t.calendarEvent.endsAt })
            .from(t.calendarEvent)
            .where(inArray(t.calendarEvent.id, events))
        ).map((e) => [e.id, e.endsAt])
      : [],
  );
  return dated
    .filter(({ when }) => {
      const day = when.kind === "day" ? when.day : ends.get(when.eventId)?.slice(0, 10);
      return day !== undefined && day < at.slice(0, 10);
    })
    .map(({ id }) => id);
}

/**
 * Moves everything a week still holds unsent to the next open week, keeping each item's status and
 * saying why; one sent back says that. Returns how many moved, and how many of those the writers
 * aren't already busy with.
 */
async function moveOn(tx: SchoolDb, weekOf: string, why: Why, settings: Settings, at: string) {
  const unsent = and(eq(t.memoItem.weekOf, weekOf), ne(t.memoItem.status, "published"));
  if (!(await tx.$count(t.memoItem, unsent))) return { moved: 0, waiting: 0 };
  const to = await openWeek(tx, addDays(weekOf, 7), settings, at);
  const past = inArray(t.memoItem.id, await datePassed(tx, unsent, sendsAt(to, settings)));
  const returned = sql`${t.memoItem.status} = 'returned'`;
  const rows = await tx
    .update(t.memoItem)
    .set({
      weekOf: to,
      movedFrom: weekOf,
      // One whose date has passed goes back to be checked, however it stood.
      status: sql`case when ${past} and not ${returned} then 'submitted' else ${t.memoItem.status} end`,
      movedWhy: sql`case when ${returned} then 'sentBack' when ${past} then 'past' else ${why} end`,
    })
    .where(unsent)
    .returning({ status: t.memoItem.status });
  return { moved: rows.length, waiting: rows.filter((r) => r.status !== "returned").length };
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
  if (!(await claim(tx, weekOf, "sent", at))) return undefined;
  const set = (outcome: "nothing" | "skipped") =>
    tx.update(t.memoWeek).set({ outcome }).where(eq(t.memoWeek.weekOf, weekOf));
  if (!by && settings.skipNoSchool && (await noSchool(tx, weekOf))) {
    await set("skipped");
    const { moved, waiting } = await moveOn(tx, weekOf, "noSchool", settings, at);
    const notices = waiting ? [await toldMoved(tx, weekOf, waiting)] : [];
    return { published: 0, moved, notices };
  }
  const rows = await tx
    .update(t.memoItem)
    .set({ status: "published", note: null })
    .where(and(eq(t.memoItem.weekOf, weekOf), goesOut(settings)))
    .returning();
  const { moved, waiting } = await moveOn(tx, weekOf, "unchecked", settings, at);
  if (rows.length === 0) {
    await set("nothing");
    // A school that never wrote a part isn't told every week.
    const [used] = await tx.select({ id: t.memoItem.id }).from(t.memoItem).limit(1);
    const notices = used
      ? [
          await toCheckers(tx, weekOf, {
            title: `No memo went out, week of ${weekOf}`,
            body: "No item was checked in time. Waiting items moved to next week.",
            ar: {
              title: `لم تُرسل مذكرة أسبوع ${weekOf}`,
              body: "لم يُراجَع أي بند في الوقت المحدد. انتقلت البنود المنتظرة إلى الأسبوع التالي.",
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
  const notices = waiting ? [notice, await toldMoved(tx, weekOf, waiting)] : [notice];
  return { published: rows.length, moved, notices };
}

/** The day before: one reminder to the checkers, if parts are waiting. */
async function remind(tx: SchoolDb, weekOf: string, due: string) {
  const waiting = await tx.$count(
    t.memoItem,
    and(eq(t.memoItem.weekOf, weekOf), eq(t.memoItem.status, "submitted")),
  );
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
  // Anything still unsent in a week that already has its outcome moves on.
  if (row?.outcome) {
    const why = row.outcome === "skipped" ? "noSchool" : "unchecked";
    const { waiting } = await moveOn(tx, weekOf, why, settings, at);
    return waiting ? [await toldMoved(tx, weekOf, waiting)] : [];
  }
  const due = sendsAt(weekOf, settings);
  // Sending was turned on or moved after this week's time: it never fires by itself.
  const passed = Boolean(settings.since && due <= settings.since);
  if (at < due) {
    if (at < hoursFrom(due, -24) || !settings.check) return [];
    if (settings.skipNoSchool && (await noSchool(tx, weekOf))) return [];
    return remind(tx, weekOf, due);
  }
  if (!passed && withinLate(due, at))
    return (await release(tx, weekOf, school, { at, today }))?.notices ?? [];
  // Too late to go out by itself: its items move on, and the checkers hear once.
  const unsent = and(eq(t.memoItem.weekOf, weekOf), ne(t.memoItem.status, "published"));
  if (!(await tx.$count(t.memoItem, unsent)) || !(await claim(tx, weekOf, "missed", at))) return [];
  const { waiting } = await moveOn(tx, weekOf, "missed", settings, at);
  if (!waiting) return [];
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

/** The server's sweep (main.ts) calls this for each school; safe to run as often as you like. */
export async function runMemo(
  { schoolId, db }: SchoolConnection,
  notifications: Pick<Notifications, "store" | "enqueue">,
) {
  const [row] = await db.select().from(t.school);
  if (!row?.memoSettings.auto) return;
  const at = wallTimeIn(row.timeZone);
  const today = at.slice(0, 10);
  const thisWeek = mondayOf(today);
  let settings: Settings = row.memoSettings;
  // A new or restored school has sending on and no start yet: it starts here.
  if (!settings.from) {
    const start = { since: at, from: thisWeek };
    await db
      .update(t.school)
      .set({ memoSettings: sql`${t.school.memoSettings} || ${JSON.stringify(start)}::jsonb` });
    settings = { ...settings, ...start };
  }
  const school = { schoolId, settings };
  // Every week since the start that still holds an unsent item, however long ago; and last week
  // (inside its late window), this one and next (its reminder can fall on this Sunday).
  const held = await db
    .selectDistinct({ weekOf: t.memoItem.weekOf })
    .from(t.memoItem)
    .where(and(ne(t.memoItem.status, "published"), lte(t.memoItem.weekOf, addDays(thisWeek, 7))));
  const weeks = new Set(held.map((h) => h.weekOf));
  for (const offset of [-7, 0, 7]) weeks.add(addDays(thisWeek, offset));
  for (const weekOf of [...weeks].filter((w) => runs(w, settings)).toSorted()) {
    // oxlint-disable-next-line no-await-in-loop -- one week's claim at a time
    const ids = await db.transaction(async (tx) => {
      const notices = await step(tx, weekOf, school, { at, today });
      return notices.length ? notifications.store({ schoolId, db: tx }, notices) : [];
    });
    // oxlint-disable-next-line no-await-in-loop -- queued once stored; the recovery sweep covers a crash here
    await notifications.enqueue({ schoolId, db }, ids);
  }
}
