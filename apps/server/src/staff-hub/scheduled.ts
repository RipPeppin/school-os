import { ORPCError } from "@orpc/server";
import { and, asc, eq, isNotNull, lte } from "drizzle-orm";
import { type PersonId } from "@school-os/contract";
import { withAccess, type SignedIn, type StaffChange } from "../access.ts";
import { schoolToday } from "../clock.ts";
import { schoolSchema as t, type SchoolConnection } from "../db/index.ts";
import { deny, directory, guard, stamp } from "./access.ts";
import { changed, wakeStaff } from "./live.ts";
import { send } from "./send.ts";

// Commit each delivery independently. Otherwise a later job could wait for a topic
// whose author is waiting for a profile locked by an earlier job in the same sweep.
export async function deliverDue(school: SchoolConnection) {
  const q = t.hubScheduled;
  const due = and(lte(q.at, stamp()), isNotNull(q.send), eq(q.failed, false));
  const jobs = await school.db
    .select({ personId: q.personId, clientId: q.clientId })
    .from(q)
    .where(due)
    .orderBy(asc(q.at), asc(q.personId), asc(q.clientId))
    .limit(25);
  let count = 0;
  for (const { personId, clientId } of jobs) {
    const notified = new Set<PersonId>();
    let change: StaffChange | undefined;
    const staffChanged = (ids: PersonId[], meta?: StaffChange) => {
      ids.forEach((id) => notified.add(id));
      change = meta;
    };
    // oxlint-disable-next-line no-await-in-loop -- bound pool use and preserve delivery order
    const claimed = await school.db.transaction(async (db) => {
      await guard(db);
      const where = and(eq(q.personId, personId), eq(q.clientId, clientId));
      // A different worker or the author may have taken the job since the sweep started.
      const [item] = await db
        .select({ send: q.send })
        .from(q)
        .where(and(where, due))
        .for("update", { skipLocked: true });
      const input = item?.send;
      if (!input) return false;
      try {
        await db.transaction(async (tx) => {
          const [viewer] = await withAccess(
            tx,
            await tx.select().from(t.person).where(eq(t.person.id, personId)),
          );
          if (!viewer || viewer.disabled) deny();
          const c: SignedIn = {
            ...school,
            db: tx,
            viewer,
            viewerId: personId,
            today: await schoolToday(tx),
            origin: "",
            staffChanged,
          };
          await send(c, await directory(c), input, true);
          await tx.update(q).set({ send: null }).where(where);
        });
      } catch (error) {
        if (!(error instanceof ORPCError) || error.status >= 500) throw error;
        // Roll back all send side effects, but keep the refused message in its author's outbox.
        await db.update(q).set({ failed: true }).where(where);
        await changed({ db, staffChanged }, [personId], { scope: "personal", actorId: personId });
      }
      return true;
    });
    if (claimed) {
      count++;
      wakeStaff(school.schoolId, notified, change);
    }
  }
  return count;
}
