// The server's one clock, and the school's own day and wall time. Everything that asks "now" or
// "today" reads it here, so a test can pin it (to the fake school's 2026-12-09, or past a due date).
import { ORPCError } from "@orpc/server";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { shared } from "./db/share.ts";

let pinned: Date | undefined;
let offsetMs = 0;

/** The current instant. */
export const now = () => pinned ?? new Date(Date.now() + offsetMs);

/** Tests only: pins the clock to an instant; undefined goes back to the real time. */
export function setNow(at: Date | string | undefined) {
  pinned = at === undefined ? undefined : new Date(at);
}

/** Development only (CLOCK_START): the clock reads `at` now, and runs on from there. */
export function startClockAt(at: string) {
  offsetMs = Date.parse(at) - Date.now();
}

// Making a formatter costs about a millisecond, so every request reuses one per time zone (issue 449).
const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** The day in a time zone, "2026-12-09". */
export function todayIn(timeZone: string) {
  let format = dayFormats.get(timeZone);
  if (!format) dayFormats.set(timeZone, (format = new Intl.DateTimeFormat("en-CA", { timeZone })));
  return format.format(now());
}

/** Wall-clock time in a time zone, written like the contract's times: "2026-12-09T08:30:00". */
export const wallTimeIn = (timeZone: string) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "medium" })
    .format(now())
    .replace(" ", "T");

/** A date `days` after `date` (negative for before), both "2026-12-09". */
export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const schoolRows = shared((db: Pick<SchoolDb, "select">) => db.select().from(t.school));

/** The school this database belongs to. */
export async function school(db: Pick<SchoolDb, "select">) {
  const [row] = await schoolRows(db);
  if (!row) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "School not seeded." });
  return row;
}

/** The day the school is on, in its own time zone. */
export const schoolToday = async (db: Pick<SchoolDb, "select">) =>
  todayIn((await school(db)).timeZone);

/** The school's wall-clock time now. */
export const schoolNow = async (db: SchoolDb) => wallTimeIn((await school(db)).timeZone);

/**
 * The no-school days from `from` to `to`: each day a school-wide, all-day holiday on the calendar
 * covers. Groups don't meet then, and the memo and the day's registers count it as no school.
 */
export async function noSchoolDays(db: Pick<SchoolDb, "select">, from: string, to: string) {
  const e = t.calendarEvent;
  const holidays = await db
    .select({ startsAt: e.startsAt, endsAt: e.endsAt })
    .from(e)
    .where(
      and(
        eq(e.kind, "holiday"),
        eq(e.allDay, true),
        sql`${e.audience}->>'scope' = 'school'`,
        lte(e.startsAt, `${to}T23:59:59`),
        gte(e.endsAt, `${from}T00:00:00`),
      ),
    );
  const days = new Set<string>();
  for (const h of holidays) {
    const last = h.endsAt.slice(0, 10) < to ? h.endsAt.slice(0, 10) : to;
    const first = h.startsAt.slice(0, 10) > from ? h.startsAt.slice(0, 10) : from;
    for (let day = first; day <= last; day = addDays(day, 1)) days.add(day);
  }
  return days;
}
