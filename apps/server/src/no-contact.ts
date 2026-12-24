// "No school contact" for one guardian and one student (issue 789): the only writer. What it closes is
// decided in access.ts (`inConversation`) and, for new conversations, messaging.ts (`familiesToWrite`).
import { ORPCError } from "@orpc/server";
import { and, eq } from "drizzle-orm";
import { authed, can } from "./access.ts";
import * as audit from "./audit.ts";
import { schoolSchema as t } from "./db/index.ts";

export const setNoContact = authed.students.setNoContact.handler(async ({ context, input }) => {
  const { db, schoolId, viewer } = context;
  const { studentId, guardianId, on, reason, was } = input;
  can.manageStudents(viewer);
  await can.setNoContact(context, studentId);
  const closed = t.noSchoolContact;
  const g = t.guardianship;
  return audit.change(db, async (tx) => {
    const [link] = await tx
      .select({ id: g.id })
      .from(g)
      .where(and(eq(g.guardianId, guardianId), eq(g.studentId, studentId)));
    if (!link) throw new ORPCError("NOT_FOUND");
    // Waits for what `holdContact` (messaging.ts) let through under the old state, and for another save.
    await tx
      .select({ id: t.person.id })
      .from(t.person)
      .where(eq(t.person.id, guardianId))
      .for("no key update");
    const mine = and(eq(closed.guardianId, guardianId), eq(closed.studentId, studentId));
    const [now] = await tx.select().from(closed).where(mine);
    // Decided on a page that shows something else by now, so the person looks again.
    if ((now?.reason ?? null) !== was)
      throw new ORPCError("CONFLICT", { message: "This was changed since the page was opened." });
    const changed = on !== Boolean(now);
    if (changed && on) await tx.insert(closed).values({ guardianId, studentId, schoolId, reason });
    else if (changed) await tx.delete(closed).where(mine);
    return {
      result: { ok: true as const },
      audit: changed
        ? {
            schoolId,
            actorId: viewer.id,
            subjectId: studentId,
            action: "student.noContact",
            guardianId,
            on,
            reason,
          }
        : null,
    };
  });
});
