// "No school contact" for one guardian and one student (issue 789): the only writer. What it closes is
// decided in access.ts (`inConversation`) and, for new conversations, messaging.ts (`familiesToWrite`).
import { ORPCError } from "@orpc/server";
import { and, eq } from "drizzle-orm";
import { authed, can } from "./access.ts";
import * as audit from "./audit.ts";
import { schoolSchema as t } from "./db/index.ts";

export const setNoContact = authed.students.setNoContact.handler(async ({ context, input }) => {
  const { db, schoolId, viewer } = context;
  const { studentId, guardianId, on, reason } = input;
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
    // Already so: nothing changes, and the reason first given stays.
    const changed = on
      ? await tx
          .insert(closed)
          .values({ guardianId, studentId, schoolId, reason })
          .onConflictDoNothing()
          .returning()
      : await tx
          .delete(closed)
          .where(and(eq(closed.guardianId, guardianId), eq(closed.studentId, studentId)))
          .returning();
    return {
      result: { ok: true as const },
      audit: changed.length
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
