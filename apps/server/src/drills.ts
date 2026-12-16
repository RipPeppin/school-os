// The safety drills and training log (issue 485). Who may record and read it is the school's choice: the
// `recordDrills` ability, Principal only until the school gives it to another role. Staff attendance and
// follow-up actions (issue 541): every staff member reads their own, and marks themselves present when
// the school allows it; the organiser marks anyone and reads who missed.
import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import { schoolYearStart, type PersonId } from "@school-os/contract";
import { and, arrayOverlaps, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { authed, can } from "./access.ts";
import { school, schoolToday, todayIn } from "./clock.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = authed;

/** The newest drills a list returns. */
const DRILL_LIMIT = 500;

const toDrill = (d: typeof t.drill.$inferSelect) => ({
  ...d,
  recordedAt: new Date(d.recordedAt).toISOString(),
});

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
  const [row] = await db.select({ id: t.drill.id }).from(t.drill).where(eq(t.drill.id, drillId));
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
      // A kind the school doesn't have yet joins its list, so the next drill can pick it.
      await tx
        .update(t.school)
        .set({ drillKinds: sql`array_append(${t.school.drillKinds}, ${input.kind})` })
        .where(sql`not (${input.kind} = any(${t.school.drillKinds}))`);
      return tx
        .insert(t.drill)
        .values({ ...input, id: `drill-${randomUUID()}`, schoolId, recordedById: viewer.id })
        .returning();
    });
    if (!row) throw new Error("the drill wasn't saved");
    return toDrill(row);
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
      .where(gte(t.drill.heldOn, schoolYearStart(todayIn(timeZone))))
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
