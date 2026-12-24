// A student's last day (issue 948), for the office's screen and the host command alike. `leftOn`
// stays the one fact every other module reads; this file also cancels the conferences and lunches
// after the last day, keeps what it cancelled so a later change can put it back, and keeps the
// office's reason. Every change locks the student's row, which a booking and a lunch order read
// with a share lock, so none slips in between.
import type { LeavingBooking, LeavingReason, PersonId } from "@school-os/contract";
import { and, asc, eq, gte, inArray, lt, gt, sql } from "drizzle-orm";
import { record } from "./audit.ts";
import { addDays, schoolNow } from "./clock.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { noticeText } from "./notice-text.ts";
import type { NewNotice } from "./notifications.ts";

const slot = t.conferenceSlot;
const order = t.lunchOrder;

/** A booking a save cancelled: enough to put it back, or to say which one couldn't be. */
export type Cancelled =
  | { kind: "conference"; slotId: string; teacherId: PersonId; startsAt: string }
  | { kind: "lunch"; date: string; optionId: string; meal: string; orderedBy: PersonId };

/** What Undo needs to know about the last change. */
export type LeavingUndo = {
  id: string;
  leftOn: string | null;
  reason: LeavingReason | null;
  /** Entries the change forgot without putting them back. */
  dropped: Cancelled[];
};

type Input = {
  studentId: PersonId;
  /** The first day no longer at school; null: not leaving. */
  leftOn: string | null;
  /** Undefined keeps the reason on record. */
  reason?: LeavingReason | null | undefined;
  actorId: PersonId;
};

/** Holds `key` until the transaction ends; conference bookings take the same ones. */
const lock = (tx: SchoolDb, key: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);

/** The student's row, locked against bookings and other saves until the transaction ends. */
async function lockStudent(tx: SchoolDb, id: PersonId) {
  const [row] = await tx
    .select()
    .from(t.person)
    .where(and(eq(t.person.id, id), sql`'student' = any(${t.person.roles})`))
    // Not "update": a message about this student may be written while we hold the row.
    .for("no key update");
  return row;
}

/** Puts one booking back, unless its time was taken since. */
async function putBack(tx: SchoolDb, studentId: PersonId, entry: Cancelled, now: string) {
  if (entry.kind === "lunch") {
    const o = t.lunchOption;
    const [option] = await tx
      .select({ startsOn: o.startsOn, schoolId: o.schoolId })
      .from(o)
      .where(and(eq(o.id, entry.optionId), eq(o.date, entry.date)));
    if (!option) return false;
    // The same lock as saving a menu, so the meal can't be removed while it is ordered again.
    await lock(tx, `lunch-week:${option.startsOn}`);
    const added = await tx
      .insert(order)
      .values({
        personId: studentId,
        date: entry.date,
        schoolId: option.schoolId,
        optionId: entry.optionId,
        orderedBy: entry.orderedBy,
      })
      .onConflictDoNothing()
      .returning();
    return added.length > 0;
  }
  // No parent is in two meetings at once: the same children conferences.ts counts.
  const parents = tx
    .select({ id: t.guardianship.guardianId })
    .from(t.guardianship)
    .where(eq(t.guardianship.studentId, studentId));
  const children = await tx
    .select({ id: t.guardianship.studentId })
    .from(t.guardianship)
    .where(inArray(t.guardianship.guardianId, parents));
  const family = [...new Set([studentId, ...children.map((c) => c.id)])].toSorted();
  // oxlint-disable-next-line no-await-in-loop -- one at a time, in order, so bookings never deadlock
  for (const id of family) await lock(tx, `conference-student:${id}`);
  const [free] = await tx.select().from(slot).where(eq(slot.id, entry.slotId)).for("update");
  if (!free || free.studentId !== null || free.startsAt < now) return false;
  const [clash] = await tx
    .select({ id: slot.id })
    .from(slot)
    .where(
      sql`(${and(
        inArray(slot.studentId, family),
        lt(slot.startsAt, free.endsAt),
        gt(slot.endsAt, free.startsAt),
      )}) or (${and(
        eq(slot.teacherId, free.teacherId),
        eq(slot.studentId, studentId),
        gte(slot.startsAt, now.slice(0, 10)),
      )})`,
    )
    .limit(1);
  if (clash) return false;
  await tx.update(slot).set({ studentId }).where(eq(slot.id, free.id));
  return true;
}

/** Cancels what is booked from `from` on, and says what that was. */
async function cancelFrom(tx: SchoolDb, studentId: PersonId, from: string, now: string) {
  const booked = await tx
    .select()
    .from(slot)
    // A meeting that has started happened; its record stays.
    .where(and(eq(slot.studentId, studentId), gte(slot.startsAt, from), gte(slot.startsAt, now)))
    .orderBy(asc(slot.startsAt))
    .for("update");
  if (booked.length)
    await tx
      .update(slot)
      .set({ studentId: null })
      .where(
        inArray(
          slot.id,
          booked.map((s) => s.id),
        ),
      );
  const today = now.slice(0, 10);
  const day = from > today ? from : today;
  const meals = await tx
    .delete(order)
    .where(and(eq(order.personId, studentId), gte(order.date, day)))
    .returning();
  const names = meals.length
    ? await tx
        .select({ id: t.lunchOption.id, name: t.lunchOption.name })
        .from(t.lunchOption)
        .where(
          inArray(
            t.lunchOption.id,
            meals.map((m) => m.optionId),
          ),
        )
    : [];
  return [
    ...booked.map((s): Cancelled => ({
      kind: "conference",
      slotId: s.id,
      teacherId: s.teacherId,
      startsAt: s.startsAt,
    })),
    ...meals
      .toSorted((a, b) => a.date.localeCompare(b.date))
      .map((m): Cancelled => ({
        kind: "lunch",
        date: m.date,
        optionId: m.optionId,
        meal: names.find((n) => n.id === m.optionId)?.name ?? "",
        orderedBy: m.orderedBy,
      })),
  ];
}

const dayOf = (e: Cancelled) => (e.kind === "lunch" ? e.date : e.startsAt.slice(0, 10));
const passed = (e: Cancelled, now: string) =>
  e.kind === "lunch" ? e.date < now.slice(0, 10) : e.startsAt < now;

/** The entries as the screen names them. */
async function named(tx: SchoolDb, entries: Cancelled[]): Promise<LeavingBooking[]> {
  const ids = entries.flatMap((e) => (e.kind === "conference" ? [e.teacherId] : []));
  const teachers = ids.length
    ? await tx.select().from(t.person).where(inArray(t.person.id, ids))
    : [];
  return entries.map((e): LeavingBooking => {
    if (e.kind === "lunch") return { kind: "lunch", date: e.date, meal: e.meal };
    const p = teachers.find((x) => x.id === e.teacherId);
    return {
      kind: "conference",
      startsAt: e.startsAt,
      teacher: {
        id: e.teacherId,
        givenName: p?.givenName ?? "",
        familyName: p?.familyName ?? "",
        ...(p?.arabicName && { arabicName: p.arabicName }),
      },
    };
  });
}

/**
 * Sets, moves or clears a student's last day, inside the caller's transaction, which must also store
 * the returned `notices`. `undefined` when there is no such student. With `undoOf`, puts back the
 * change with that ID, or returns `"changed"` when another change came after it.
 */
export async function changeLeaving(
  tx: SchoolDb,
  {
    actorId,
    studentId,
    ...input
  }: Input | { actorId: PersonId; studentId: PersonId; undoOf: string },
) {
  const student = await lockStudent(tx, studentId);
  if (!student) return undefined;
  const now = await schoolNow(tx);
  const today = now.slice(0, 10);
  const [kept] = await tx
    .select()
    .from(t.studentLeaving)
    .where(eq(t.studentLeaving.studentId, studentId));
  const before = student.leftOn;
  const undo = "undoOf" in input ? kept?.undo : undefined;
  if ("undoOf" in input && undo?.id !== input.undoOf) return "changed" as const;
  const leftOn = "undoOf" in input ? (undo?.leftOn ?? null) : input.leftOn;
  const oldReason = kept?.reason ?? null;
  // Not leaving, no reason: it goes with the date (docs/privacy.md).
  const reason =
    leftOn === null
      ? null
      : "undoOf" in input
        ? (undo?.reason ?? null)
        : input.reason === undefined
          ? oldReason
          : input.reason;

  // Someone who had left and comes back books again; anything else puts back what now falls
  // before the last day.
  const cameBack = !undo && leftOn === null && before !== null && before <= today;
  const ledger = [...(kept?.cancelled ?? []), ...(undo?.dropped ?? [])];
  const restored: Cancelled[] = [];
  const lost: Cancelled[] = [];
  const stays: Cancelled[] = [];
  const dropped: Cancelled[] = [];
  for (const entry of ledger) {
    if (cameBack || passed(entry, now)) dropped.push(entry);
    else if (leftOn !== null && dayOf(entry) >= leftOn) stays.push(entry);
    // oxlint-disable-next-line no-await-in-loop -- one at a time, so each sees the one before
    else if (await putBack(tx, studentId, entry, now)) restored.push(entry);
    else {
      lost.push(entry);
      dropped.push(entry);
    }
  }
  const cancelled = leftOn === null ? [] : await cancelFrom(tx, studentId, leftOn, now);

  // A second press changes nothing, and must not take the place of what Undo would put back.
  const changed =
    before !== leftOn ||
    reason !== oldReason ||
    cancelled.length + restored.length + lost.length > 0;
  let saveId = kept?.undo?.id;
  if (changed) {
    saveId = undo ? undefined : crypto.randomUUID();
    const row = {
      reason,
      cancelled: [...stays, ...cancelled],
      undo: saveId ? { id: saveId, leftOn: before, reason: oldReason, dropped } : null,
    };
    await tx
      .insert(t.studentLeaving)
      .values({ studentId, schoolId: student.schoolId, ...row })
      .onConflictDoUpdate({ target: t.studentLeaving.studentId, set: row });
    await tx.update(t.person).set({ leftOn }).where(eq(t.person.id, studentId));
  }
  if (before !== leftOn)
    await record(tx, {
      schoolId: student.schoolId,
      actorId,
      subjectId: studentId,
      action: "student.leaving",
      // The last days, as people say them; never the reason.
      before: before && addDays(before, -1),
      after: leftOn && addDays(leftOn, -1),
    });

  const lastDay = leftOn && addDays(leftOn, -1);
  const notices = [
    ...cancelled.flatMap((e): NewNotice[] =>
      e.kind === "conference" && lastDay
        ? [
            {
              ...noticeText.conferenceCancelledByLeaving(student, e.startsAt, lastDay),
              path: "/conferences",
              people: [e.teacherId],
            },
          ]
        : [],
    ),
    ...restored.flatMap((e): NewNotice[] =>
      e.kind === "conference"
        ? [
            {
              ...noticeText.conferenceBackOn(student, e.startsAt),
              path: "/conferences",
              people: [e.teacherId],
            },
          ]
        : [],
    ),
  ];
  const [cancelledNamed, restoredNamed, lostNamed] = await Promise.all([
    named(tx, cancelled),
    named(tx, restored),
    named(tx, lost),
  ]);
  return {
    ...(saveId && { saveId }),
    cancelled: cancelledNamed,
    restored: restoredNamed,
    lost: lostNamed,
    notices,
  };
}
