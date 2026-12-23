// When the weekly memo goes out (issue 858): the school's own day and time on its own clock, only the
// checked parts, and once a week. A week's `memo_week` row is the claim: it is written in the same
// transaction as the parts and their notices, so a restart or a second job can't send it again.
// Times are compared as wall-clock text, so a skipped or repeated daylight-saving hour never sends
// early or twice.
import { holds, PersonId, type MemoSettings } from "@school-os/contract";
import { and, arrayOverlaps, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { withAccess } from "./access.ts";
import { recipients } from "./announcements.ts";
import { record } from "./audit.ts";
import { addDays, wallTimeIn } from "./clock.ts";
import { schoolSchema as t, type SchoolConnection, type SchoolDb } from "./db/index.ts";
import type { NewNotice, Notifications } from "./notifications.ts";

type Settings = MemoSettings & { since?: string };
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

/** Are all of that week's school days (the days classes meet) school-wide, all-day holidays? */
export async function noSchool(db: SchoolDb, weekOf: string) {
  const sections = await db.select({ days: t.section.days }).from(t.section);
  const meeting = new Set(sections.flatMap((s) => s.days));
  const days = (meeting.size ? [...meeting] : [1, 2, 3, 4, 5]).map((d) => addDays(weekOf, d - 1));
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

/** `weekOf`, or the first week after it whose memo hasn't gone out yet. */
export async function openWeek(db: SchoolDb, weekOf: string): Promise<string> {
  const row = await weekRow(db, weekOf);
  return row?.outcome === "sent" ? openWeek(db, addDays(weekOf, 7)) : weekOf;
}

/** The statuses that go out: checked parts, or every part not sent back when nobody checks them. */
export const goingOut = (s: MemoSettings) =>
  s.check ? (["approved"] as const) : (["approved", "submitted"] as const);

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

/** Claims the week for one outcome. "unset": no outcome yet; "notSent": anything but sent. */
async function claim(
  db: SchoolDb,
  weekOf: string,
  outcome: "sent" | "missed",
  at: string,
  over: "unset" | "notSent",
) {
  const [row] = await db
    .insert(t.memoWeek)
    .values({ weekOf, outcome, at })
    .onConflictDoUpdate({
      target: t.memoWeek.weekOf,
      set: { outcome, at },
      setWhere:
        over === "unset"
          ? isNull(t.memoWeek.outcome)
          : sql`${t.memoWeek.outcome} is distinct from 'sent'`,
    })
    .returning();
  return Boolean(row);
}

/** Moves parts to the next week still open; `missed` marks the ones nobody checked in time. */
async function moveOn(
  db: SchoolDb,
  weekOf: string,
  statuses: readonly Row["status"][],
  missed: boolean,
) {
  const to = await openWeek(db, addDays(weekOf, 7));
  const moved = await db
    .update(t.memoItem)
    .set({ weekOf: to, ...(missed && { movedFrom: weekOf }) })
    .where(and(eq(t.memoItem.weekOf, weekOf), inArray(t.memoItem.status, [...statuses])))
    .returning({ id: t.memoItem.id });
  return moved.length;
}

/**
 * Sends one week's memo in the caller's transaction and returns the notices to send with it, or
 * undefined when it already went out. `by` is who pressed "Send it now"; without it the memo goes
 * out by itself, and a week without school is skipped.
 */
export async function release(
  tx: SchoolDb,
  weekOf: string,
  { schoolId, settings, by }: { schoolId: string; settings: Settings; by?: PersonId },
  { at, today }: { at: string; today: string },
) {
  if (!(await claim(tx, weekOf, "sent", at, by ? "notSent" : "unset"))) return undefined;
  const set = (outcome: "nothing" | "skipped") =>
    tx.update(t.memoWeek).set({ outcome }).where(eq(t.memoWeek.weekOf, weekOf));
  if (!by && settings.skipNoSchool && (await noSchool(tx, weekOf))) {
    await set("skipped");
    const moved = await moveOn(tx, weekOf, ["submitted", "returned", "approved"], false);
    return { published: 0, moved, notices: [] };
  }
  const rows = await tx
    .update(t.memoItem)
    .set({ status: "published" })
    .where(and(eq(t.memoItem.weekOf, weekOf), inArray(t.memoItem.status, [...goingOut(settings)])))
    .returning();
  const moved = await moveOn(tx, weekOf, ["submitted", "returned"], true);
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
  return { published: rows.length, moved, notices: [notice] };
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
  const due = sendsAt(weekOf, school.settings);
  if (school.settings.since && due <= school.settings.since) return [];
  if (at < hoursFrom(due, -24) || (await weekRow(tx, weekOf))?.outcome) return [];
  if (at < due) {
    if (!school.settings.check) return [];
    if (school.settings.skipNoSchool && (await noSchool(tx, weekOf))) return [];
    return remind(tx, weekOf, due);
  }
  if (at < hoursFrom(due, LATE_HOURS))
    return (await release(tx, weekOf, school, { at, today }))?.notices ?? [];
  // Too late to send by itself. Say so once, if there was something to send.
  const waiting = await tx.$count(
    t.memoItem,
    and(eq(t.memoItem.weekOf, weekOf), inArray(t.memoItem.status, ["submitted", "approved"])),
  );
  if (!waiting || !(await claim(tx, weekOf, "missed", at, "unset"))) return [];
  return [
    await toCheckers(tx, weekOf, {
      title: `The memo didn't go out, week of ${weekOf}`,
      body: "Its time passed while school-os wasn't running. Open the weekly memo to send it.",
      ar: {
        title: `لم تُرسل مذكرة أسبوع ${weekOf}`,
        body: "مضى موعدها ولم يكن school-os يعمل. افتح المذكرة الأسبوعية لإرسالها.",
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
  const school = { schoolId, settings: row.memoSettings };
  const at = wallTimeIn(row.timeZone);
  const today = at.slice(0, 10);
  // Last week's may still be inside its late window; next week's reminder can fall on this Sunday.
  for (const offset of [-7, 0, 7]) {
    const weekOf = addDays(mondayOf(today), offset);
    // oxlint-disable-next-line no-await-in-loop -- one week's claim at a time
    const ids = await db.transaction(async (tx) => {
      const notices = await step(tx, weekOf, school, { at, today });
      const stored: string[] = [];
      for (const notice of notices)
        // oxlint-disable-next-line no-await-in-loop -- a week has at most one notice
        stored.push(...(await notifications.store({ schoolId, db: tx }, [notice])));
      return stored;
    });
    // oxlint-disable-next-line no-await-in-loop -- queued once stored; the recovery sweep covers a crash here
    await notifications.enqueue({ schoolId, db }, ids);
  }
}
