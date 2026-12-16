// The safety drills and training log (issue 485). Who may record and read it is the school's choice: the
// `recordDrills` ability, Principal only until the school gives it to another role. Staff attendance and
// follow-up actions (issue 541): every staff member reads their own, and marks themselves present when
// the school allows it; the organiser marks anyone and reads who missed.
import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import { schoolYearStart, type PersonId } from "@school-os/contract";
import { and, arrayOverlaps, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { authed, can } from "./access.ts";
import { school, schoolToday, todayIn } from "./clock.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = authed;

/** The newest drills a list returns. */
const DRILL_LIMIT = 500;

// Who removed a drill stays on the server: removed drills are never listed.
const toDrill = (d: typeof t.drill.$inferSelect) => ({
  ...d,
  recordedAt: new Date(d.recordedAt).toISOString(),
});

/** Drills staff haven't removed. */
const kept = isNull(t.drill.removedAt);

/** A kind the school doesn't have yet joins its list, so the next drill can pick it. */
const addKind = (tx: Pick<SchoolDb, "update">, kind: string) =>
  tx
    .update(t.school)
    .set({ drillKinds: sql`array_append(${t.school.drillKinds}, ${kind})` })
    .where(sql`not (${kind} = any(${t.school.drillKinds}))`);

/** Current staff: the people the organiser marks, and who can miss a drill. */
// shortcut: "missed" is today's staff, so someone hired after a drill shows as missing it and someone who
// left isn't listed; count only staff employed on the day once people have start and end dates.
const staffNames = (db: Pick<SchoolDb, "select">) =>
  db
    .select({
      id: t.person.id,
      givenName: t.person.givenName,
      familyName: t.person.familyName,
      arabicName: t.person.arabicName,
    })
    .from(t.person)
    .where(and(arrayOverlaps(t.person.roles, ["teacher", "admin"]), eq(t.person.disabled, false)))
    .orderBy(asc(t.person.familyName), asc(t.person.givenName));

async function mustFindDrill(db: Pick<SchoolDb, "select">, drillId: string) {
  const [row] = await db
    .select({ id: t.drill.id })
    .from(t.drill)
    .where(and(eq(t.drill.id, drillId), kept));
  if (!row) throw new ORPCError("NOT_FOUND");
}

export const drills = {
  list: os.drills.list.handler(async ({ context }) => {
    can.recordDrills(context.viewer);
    const { db } = context;
    const { drillKinds, drillSelfMark } = await school(db);
    const rows = await db
      .select()
      .from(t.drill)
      .where(kept)
      .orderBy(desc(t.drill.heldOn), desc(t.drill.startsAt), desc(t.drill.id))
      // shortcut: older drills can't be listed; add paging when a school passes 500.
      .limit(DRILL_LIMIT);
    // Only the marks of the drills listed: the table grows every year.
    const marks = rows.length
      ? await db
          .select({
            drillId: t.drillAttendance.drillId,
            personId: t.drillAttendance.personId,
            followUp: t.drillAttendance.followUp,
          })
          .from(t.drillAttendance)
          .where(
            and(
              eq(t.drillAttendance.present, true),
              inArray(
                t.drillAttendance.drillId,
                rows.map((d) => d.id),
              ),
            ),
          )
      : [];
    const byDrill = new Map<string, { personId: PersonId; followUp: string }[]>();
    for (const { drillId, ...mark } of marks) {
      const list = byDrill.get(drillId) ?? [];
      list.push(mark);
      byDrill.set(drillId, list);
    }
    const staff = await staffNames(db);
    return {
      kinds: drillKinds,
      selfMark: drillSelfMark,
      staff: staff.map(({ arabicName, ...s }) => (arabicName ? { ...s, arabicName } : s)),
      drills: rows.map((d) => ({
        ...toDrill(d),
        attendance: byDrill.get(d.id) ?? [],
      })),
    };
  }),

  record: os.drills.record.handler(async ({ context, input }) => {
    can.recordDrills(context.viewer);
    const { db, schoolId, viewer } = context;
    // The log records what happened: a drill can't be held later than today.
    if (input.heldOn > (await schoolToday(db))) throw new ORPCError("BAD_REQUEST");
    const [row] = await db.transaction(async (tx) => {
      await addKind(tx, input.kind);
      return tx
        .insert(t.drill)
        .values({ ...input, id: `drill-${randomUUID()}`, schoolId, recordedById: viewer.id })
        .returning();
    });
    if (!row) throw new Error("the drill wasn't saved");
    return toDrill(row);
  }),

  change: os.drills.change.handler(async ({ context, input }) => {
    can.recordDrills(context.viewer);
    const { db } = context;
    const { drillId, ...fields } = input;
    if (fields.heldOn > (await schoolToday(db))) throw new ORPCError("BAD_REQUEST");
    const [row] = await db.transaction(async (tx) => {
      const [old] = await tx
        .select({ kind: t.drill.kind })
        .from(t.drill)
        .where(and(eq(t.drill.id, drillId), kept));
      // Only a new kind joins the list: fixing a drill of a removed kind mustn't bring it back.
      if (old && old.kind !== fields.kind) await addKind(tx, fields.kind);
      return tx
        .update(t.drill)
        .set(fields)
        .where(and(eq(t.drill.id, drillId), kept))
        .returning();
    });
    if (!row) throw new ORPCError("NOT_FOUND");
    return toDrill(row);
  }),

  // The row and its attendance stay, hidden, so a removal can be traced and the purge job erases them together.
  remove: os.drills.remove.handler(async ({ context, input }) => {
    can.recordDrills(context.viewer);
    const removed = await context.db
      .update(t.drill)
      .set({ removedAt: sql`now()`, removedById: context.viewer.id })
      .where(and(eq(t.drill.id, input.drillId), kept))
      .returning({ id: t.drill.id });
    if (!removed.length) throw new ORPCError("NOT_FOUND");
  }),

  renameKind: os.drills.renameKind.handler(async ({ context, input }) => {
    can.recordDrills(context.viewer);
    const { kind, to } = input;
    await context.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ drillKinds: t.school.drillKinds })
        .from(t.school)
        .for("update");
      const drillKinds = row?.drillKinds ?? [];
      if (!drillKinds.includes(kind)) throw new ORPCError("NOT_FOUND");
      // Renaming onto a kind the school already has merges the two.
      const kinds = [...new Set(drillKinds.map((k) => (k === kind ? to : k)))];
      await tx.update(t.school).set({ drillKinds: kinds });
      await tx.update(t.drill).set({ kind: to }).where(eq(t.drill.kind, kind));
    });
  }),

  removeKind: os.drills.removeKind.handler(async ({ context, input }) => {
    can.recordDrills(context.viewer);
    await context.db
      .update(t.school)
      .set({ drillKinds: sql`array_remove(${t.school.drillKinds}, ${input.kind})` });
  }),

  mine: os.drills.mine.handler(async ({ context }) => {
    const { db, viewer } = context;
    can.attendDrills(viewer);
    const { drillSelfMark, timeZone } = await school(db);
    const rows = await db
      .select({
        id: t.drill.id,
        kind: t.drill.kind,
        heldOn: t.drill.heldOn,
        startsAt: t.drill.startsAt,
        present: t.drillAttendance.present,
        followUp: t.drillAttendance.followUp,
      })
      .from(t.drill)
      .leftJoin(
        t.drillAttendance,
        and(eq(t.drillAttendance.drillId, t.drill.id), eq(t.drillAttendance.personId, viewer.id)),
      )
      .where(and(kept, gte(t.drill.heldOn, schoolYearStart(todayIn(timeZone)))))
      .orderBy(desc(t.drill.heldOn), desc(t.drill.startsAt), desc(t.drill.id));
    return {
      selfMark: drillSelfMark,
      drills: rows.map((r) => ({
        ...r,
        present: r.present === true,
        followUp: r.followUp ?? "",
      })),
    };
  }),

  mark: os.drills.mark.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    const self = input.personId === viewer.id;
    if (self && (await school(db)).drillSelfMark) can.attendDrills(viewer);
    else can.recordDrills(viewer);
    await mustFindDrill(db, input.drillId);
    // Only current staff attend: a parent or student ID isn't marked.
    if (!(await staffNames(db)).some((s) => s.id === input.personId))
      throw new ORPCError("BAD_REQUEST");
    const mark = { present: input.present, markedById: viewer.id, markedAt: sql`now()` };
    await db
      .insert(t.drillAttendance)
      .values({ drillId: input.drillId, personId: input.personId, ...mark })
      .onConflictDoUpdate({
        target: [t.drillAttendance.drillId, t.drillAttendance.personId],
        set: mark,
      });
  }),

  followUp: os.drills.followUp.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    can.attendDrills(viewer);
    await mustFindDrill(db, input.drillId);
    const saved = await db
      .update(t.drillAttendance)
      .set({ followUp: input.followUp })
      .where(
        and(
          eq(t.drillAttendance.drillId, input.drillId),
          eq(t.drillAttendance.personId, viewer.id),
          eq(t.drillAttendance.present, true),
        ),
      )
      .returning({ drillId: t.drillAttendance.drillId });
    // A follow-up belongs to someone who was there.
    if (!saved.length) throw new ORPCError("BAD_REQUEST");
  }),

  setSelfMark: os.drills.setSelfMark.handler(async ({ context, input }) => {
    can.recordDrills(context.viewer);
    await context.db.update(t.school).set({ drillSelfMark: input.allowed });
  }),
};
