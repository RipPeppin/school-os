// The safety drills and training log (issue 485). Who may record and read it is the school's choice: the
// `recordDrills` ability, Principal only until the school gives it to another role.
import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import { desc, sql } from "drizzle-orm";
import { authed, can } from "./access.ts";
import { school, schoolToday } from "./clock.ts";
import { schoolSchema as t } from "./db/index.ts";

const os = authed;

/** The newest drills a list returns. */
export const DRILL_LIMIT = 500;

export const drills = {
  list: os.drills.list.handler(async ({ context }) => {
    can.recordDrills(context.viewer);
    const { drillKinds } = await school(context.db);
    const rows = await context.db
      .select()
      .from(t.drill)
      .orderBy(desc(t.drill.heldOn), desc(t.drill.startsAt), desc(t.drill.id))
      // shortcut: older drills can't be listed; add paging when a school passes 500.
      .limit(DRILL_LIMIT);
    return {
      kinds: drillKinds,
      drills: rows.map((d) => ({ ...d, recordedAt: new Date(d.recordedAt).toISOString() })),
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
    return { ...row, recordedAt: new Date(row.recordedAt).toISOString() };
  }),
};
