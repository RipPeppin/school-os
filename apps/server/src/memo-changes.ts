// Changes to a memo that went out (issue 859). Each sent item keeps what its readers were last told.
// Everything else is worked out when asked: what is true now (the item, and its linked event as the
// calendar has it), who has it, and whether a notice is due. So a change and its way back, or ten
// quick edits, or a restarted job, can't send a second one.
import { isSchoolEvent, PersonId, type Audience, type MemoAudience } from "@school-os/contract";
import { and, eq, gte, inArray } from "drizzle-orm";
import { recipients } from "./announcements.ts";
import { record } from "./audit.ts";
import { addDays } from "./clock.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import type { MemoTiming, MemoTold } from "./db/school-schema.ts";
import { guardianLinks, type NewNotice } from "./notifications.ts";

type Row = typeof t.memoItem.$inferSelect;
type Now = Pick<MemoTold, "when" | "eventAudience"> & { audience: MemoAudience; removed: boolean };

/** The actor on the audit entry of a notice the server sent. */
const SYSTEM = PersonId.parse("system");

/** The linked events these rows name that are still shared events. */
async function linkedEvents(db: SchoolDb, rows: Pick<Row, "when">[]) {
  const ids = rows.flatMap(({ when }) => (when?.kind === "event" ? [when.eventId] : []));
  const found = ids.length
    ? await db.select().from(t.calendarEvent).where(inArray(t.calendarEvent.id, ids))
    : [];
  return new Map(found.filter(isSchoolEvent).map((e) => [e.id, e]));
}
type Events = Awaited<ReturnType<typeof linkedEvents>>;

/** The day and time a row has now: its own day, or its linked event's. None once it is taken out. */
function nowOf(row: Row, events: Events): Now {
  const { audience, when, removedAt } = row;
  const base = { audience, removed: Boolean(removedAt) };
  if (removedAt || !when) return { ...base, when: null };
  if (when.kind === "day")
    return {
      ...base,
      when: { start: `${when.day}T00:00:00`, end: `${when.day}T23:59:00`, allDay: true },
    };
  const event = events.get(when.eventId);
  if (!event) return { ...base, when: null };
  const { startsAt: start, endsAt: end, allDay } = event;
  return { ...base, when: { start, end, allDay }, eventAudience: event.audience };
}

/** Stored JSON comes back with its keys in another order, so values are compared key-sorted. */
const stable = (value: unknown) =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).toSorted(([a], [b]) => a.localeCompare(b)))
      : v,
  ) ?? "";

const keyOf = (n: Now) => stable([n.removed, n.audience, n.when, n.eventAudience ?? null]);

const toldAs = (told: MemoTold): Now => ({
  audience: told.had.at(-1) ?? { scope: "staff" },
  removed: Boolean(told.removed),
  when: told.when,
  eventAudience: told.eventAudience,
});

/** Records what a row says now as told, without a notice: it has just gone out. */
export async function initTold(db: SchoolDb, rows: Row[]) {
  const sent = rows.filter((r) => r.status === "published" && !r.told);
  const events = await linkedEvents(db, sent);
  const done = new Map<string, Row>();
  for (const row of sent) {
    const { audience, when, eventAudience } = nowOf(row, events);
    const told: MemoTold = { heading: row.heading, had: [audience], when, eventAudience };
    // oxlint-disable-next-line no-await-in-loop -- a memo has a handful of items
    await db.update(t.memoItem).set({ told }).where(eq(t.memoItem.id, row.id));
    done.set(row.id, { ...row, told });
  }
  return rows.map((r) => done.get(r.id) ?? r);
}

/** Who a set of parts reaches; students' guardians are resolved when the notices are stored. */
export async function reachOfParts(db: SchoolDb, rows: Pick<Row, "audience">[], today: string) {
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

/** The people a part reaches: staff, students and the guardians who take notices. */
async function readers(db: SchoolDb, audience: MemoAudience, today: string) {
  const reach = await reachOfParts(db, [{ audience }], today);
  const links = await guardianLinks(db, reach.guardiansOf);
  return new Set<PersonId>([
    ...reach.staff,
    ...reach.students,
    ...links.filter((l) => l.receivesNotices).map((l) => l.id),
  ]);
}

/**
 * Who sees a linked event's day: everyone for a school-wide or typed day (null), otherwise the
 * event's own students and their guardians.
 */
async function seeing(db: SchoolDb, audience: Audience | undefined, today: string) {
  if (!audience || audience.scope === "school") return null;
  const { students } = await recipients(db, audience, today);
  const links = await guardianLinks(db, students);
  return new Set<PersonId>([...students, ...links.map((l) => l.id)]);
}

const over = (when: MemoTiming | null, at: string) =>
  !when || (when.allDay ? when.end.slice(0, 10) < at.slice(0, 10) : when.end < at);

const LOCALES = { en: "en-US", ar: "ar-u-nu-latn" } as const;
type Lang = keyof typeof LOCALES;

/** "Friday, December 18", with its times when it isn't all day; wall-clock text, so read as UTC. */
function said(when: MemoTiming, lang: Lang) {
  const at = (iso: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(LOCALES[lang], { ...options, timeZone: "UTC" }).format(
      new Date(`${iso}Z`),
    );
  const day = (iso: string) => at(iso, { weekday: "long", month: "long", day: "numeric" });
  const hour = (iso: string) => at(iso, { hour: "numeric", minute: "2-digit" });
  const first = day(when.start);
  const last = day(when.end);
  if (when.allDay) return first === last ? first : `${first} – ${last}`;
  return first === last
    ? `${first}, ${hour(when.start)} – ${hour(when.end)}`
    : `${first} ${hour(when.start)} – ${last} ${hour(when.end)}`;
}

type Line = Record<Lang, string>;

/** One change as one reader hears it, or nothing. `heading` is left out for one not to be named. */
function line(
  kind: "moved" | "added" | "dropped" | "back" | "out",
  heading: string | undefined,
  was: MemoTiming | null,
  now: MemoTiming | null,
): Line {
  const make = (lang: Lang) => {
    const a = was ? said(was, lang) : "";
    const b = now ? said(now, lang) : "";
    const en = {
      moved: `“${heading}” moved from ${a} to ${b}.`,
      added: `“${heading}” is now on ${b}.`,
      dropped: `“${heading}” is no longer on ${a}.`,
      back: `“${heading}” is back in the memo, on ${b}.`,
      out: heading
        ? `“${heading}” was taken out of the memo. It was on ${a}.`
        : `An item was taken out of your memo. It was on ${a}.`,
    };
    const ar = {
      moved: `انتقل «${heading}» من ${a} إلى ${b}.`,
      added: `صار موعد «${heading}» ${b}.`,
      dropped: `لم يعد «${heading}» في ${a}.`,
      back: `عاد «${heading}» إلى المذكرة، وموعده ${b}.`,
      out: heading
        ? `أُزيل «${heading}» من المذكرة. كان موعده ${a}.`
        : `أُزيل بند من مذكرتك. كان موعده ${a}.`,
    };
    return lang === "en" ? en[kind] : ar[kind];
  };
  return { en: make("en"), ar: make("ar") };
}

/** What one settled change says to each person it concerns. */
async function linesOf(db: SchoolDb, row: Row, told: MemoTold, now: Now, at: string) {
  const today = at.slice(0, 10);
  const before = toldAs(told);
  const had = await readers(db, before.audience, today);
  const addressed = await readers(db, now.audience, today);
  const has = now.removed ? new Set<PersonId>() : addressed;
  const saw = await seeing(db, before.eventAudience, today);
  const sees = await seeing(db, now.eventAudience, today);
  const lines = new Map<PersonId, Line>();
  // Someone who gains the part is new to it: nothing changed for them. Someone who had it, was told
  // it was taken out and has it again, is told it is back.
  const earlier = await Promise.all(told.had.slice(0, -1).map((a) => readers(db, a, today)));
  for (const id of new Set(earlier.flatMap((ids) => [...ids]))) {
    if (had.has(id) || !has.has(id)) continue;
    const is = !sees || sees.has(id) ? now.when : null;
    if (is && !over(is, at)) lines.set(id, line("back", row.heading, null, is));
  }
  for (const id of had) {
    const was = !saw || saw.has(id) ? before.when : null;
    if (has.has(id)) {
      const is = !sees || sees.has(id) ? now.when : null;
      if (stable(was) === stable(is) || (over(was, at) && over(is, at))) continue;
      const kind = !is ? "dropped" : was ? "moved" : told.removed ? "back" : "added";
      lines.set(id, line(kind, row.heading, was, is));
    } else if (was && !over(was, at)) {
      // Taken out altogether: named unless the checker said not to. Narrowed away from this
      // reader: never named, so nothing written for others reaches them.
      const name = now.removed && addressed.has(id) && !told.hideHeading ? row.heading : undefined;
      lines.set(id, line("out", name, was, null));
    }
  }
  return lines;
}

/** A year: no item links further ahead. shortcut: widen it if a memo is ever sent that early. */
const WATCHED_DAYS = 366;

/**
 * The server's sweep: the notices due for sent items that changed, one per person and memo week.
 * Waits until nothing waiting has changed for `wait` minutes, so several edits make one notice.
 */
export async function tellChanges(
  tx: SchoolDb,
  { schoolId, wait }: { schoolId: string; wait: number },
  at: string,
): Promise<NewNotice[]> {
  const since = addDays(at.slice(0, 10), -WATCHED_DAYS);
  const rows = await initTold(
    tx,
    await tx
      .select()
      .from(t.memoItem)
      .where(and(eq(t.memoItem.status, "published"), gte(t.memoItem.weekOf, since))),
  );
  const events = await linkedEvents(tx, rows);
  const pending: { row: Row; told: MemoTold; now: Now; since: string }[] = [];
  for (const row of rows) {
    const { told } = row;
    if (!told) continue;
    const now = nowOf(row, events);
    const key = keyOf(now);
    const next = key === keyOf(toldAs(told)) ? undefined : key;
    if (next === told.next?.key) {
      if (next) pending.push({ row, told, now, since: told.next?.since ?? at });
      continue;
    }
    const kept: MemoTold = { ...told, next: next ? { key: next, since: at } : undefined };
    // oxlint-disable-next-line no-await-in-loop -- only items that changed
    await tx.update(t.memoItem).set({ told: kept }).where(eq(t.memoItem.id, row.id));
    if (next) pending.push({ row, told: kept, now, since: at });
  }
  const quiet = new Date(Date.parse(`${at}Z`) - wait * 60_000).toISOString().slice(0, 19);
  if (!pending.length || pending.some((p) => p.since > quiet)) return [];

  const people = new Map<string, Map<PersonId, Line[]>>();
  for (const { row, told, now } of pending) {
    // oxlint-disable-next-line no-await-in-loop -- only items that changed
    const lines = await linesOf(tx, row, told, now, at);
    const week = people.get(row.weekOf) ?? new Map<PersonId, Line[]>();
    people.set(row.weekOf, week);
    for (const [id, text] of lines) week.set(id, [...(week.get(id) ?? []), text]);
    const moved = stable(told.when) !== stable(now.when);
    const next: MemoTold = {
      heading: row.heading,
      had:
        stable(told.had.at(-1)) === stable(now.audience) ? told.had : [...told.had, now.audience],
      when: now.when,
      eventAudience: now.eventAudience,
      removed: now.removed,
      hideHeading: told.hideHeading,
      was: now.when ? undefined : (told.when ?? told.was),
    };
    // oxlint-disable-next-line no-await-in-loop -- only items that changed
    await tx
      .update(t.memoItem)
      // A moved event changes what readers see without an edit: the item still says so. A day of its
      // own only changes by an edit, which has said when.
      .set({
        told: next,
        ...(moved && row.when?.kind === "event" && !now.removed && { editedAt: at }),
      })
      .where(eq(t.memoItem.id, row.id));
    if (lines.size)
      // oxlint-disable-next-line no-await-in-loop -- one entry per changed item
      await record(tx, {
        schoolId,
        actorId: SYSTEM,
        subjectId: row.id,
        action: "memo.changeNotified",
        weekOf: row.weekOf,
        heading: row.heading,
        before: told.when?.start ?? null,
        after: now.when?.start ?? null,
        people: lines.size,
      });
  }

  // People who hear the same thing share one notice.
  return [...people].flatMap(([weekOf, readersOf]) => {
    const same = new Map<string, { lines: Line[]; ids: PersonId[] }>();
    for (const [id, lines] of readersOf) {
      const key = stable(lines);
      const group = same.get(key) ?? { lines, ids: [] };
      group.ids.push(id);
      same.set(key, group);
    }
    const week = (lang: Lang) =>
      said({ start: `${weekOf}T00:00:00`, end: `${weekOf}T00:00:00`, allDay: true }, lang);
    return [...same.values()].map(({ lines, ids }) => ({
      title: `Memo change, week of ${week("en")}`,
      body: lines.map((l) => l.en).join("\n"),
      translations: {
        ar: {
          title: `تغيير في مذكرة أسبوع ${week("ar")}`,
          body: lines.map((l) => l.ar).join("\n"),
        },
      },
      path: `/memo?week=${weekOf}`,
      people: ids,
    }));
  });
}
