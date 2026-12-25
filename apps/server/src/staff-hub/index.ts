import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { authed } from "../access.ts";
import { schoolSchema as t } from "../db/index.ts";
import { audit, change, deny, directory, guard, ok, stopDirectDeliveries } from "./access.ts";
import { changed, pulse } from "./live.ts";
import { act, forward, inspect, reports, review } from "./messages.ts";
import { activity, destinations, front, history, inbox, references, resolutions } from "./read.ts";
import { reschedule, send } from "./send.ts";
import { channel, organise, typingNow, updateState } from "./topics.ts";

const hub = authed.staffHub;
export const staffHub = {
  directory: hub.directory.handler(async ({ context: c }) => {
    const d = await directory(c, true);
    if (!d.policy.enabled && !d.canConfigure) deny();
    const { joining: _, reviewers: __, channelMembers: ___, ...visible } = d;
    return visible;
  }),
  policy: hub.policy.handler(({ context: c, input }) =>
    c.db.transaction(async (db) => {
      await guard(db, true);
      const scoped = { ...c, db };
      const d = await directory(scoped, true);
      if (!d.canConfigure) deny();
      await db
        .insert(t.hubPolicy)
        .values({ schoolId: c.schoolId, policy: input })
        .onConflictDoUpdate({ target: t.hubPolicy.schoolId, set: { policy: input } });
      await audit(scoped, "policy", c.schoolId);
      await changed(
        scoped,
        d.people.map((person) => person.id),
        { scope: "policy", structural: true, actorId: d.viewerId },
      );
      return ok;
    }),
  ),
  preferences: hub.preferences.handler(({ context, input }) =>
    change(
      context,
      async (c, d) => {
        const p = t.hubProfile;
        if (!input.acceptDirect && d.preferences.acceptDirect) {
          await stopDirectDeliveries(
            c.db,
            d.people
              .filter((person) => person.id !== d.viewerId && person.acceptDirect)
              .map((person) => person.id),
          );
        }
        // This also creates missing profiles and locks them in person ID order.
        // Updating the caller first can deadlock with a colleague changing availability.
        await changed(
          c,
          input.available === d.preferences.available &&
            input.acceptDirect === d.preferences.acceptDirect
            ? [d.viewerId]
            : d.people.map((person) => person.id),
          { scope: "directory", actorId: d.viewerId },
        );
        await c.db.update(p).set({ preferences: input }).where(eq(p.personId, d.viewerId));
        return ok;
      },
      !input.acceptDirect,
    ),
  ),
  channel: hub.channel.handler(({ context, input }) =>
    change(context, (c, d) => channel(c, d, input), true),
  ),
  inbox: hub.inbox.handler(async ({ context: c, input }) => inbox(c.db, await directory(c), input)),
  front: hub.front.handler(async ({ context: c }) => front(c.db, await directory(c))),
  activity: hub.activity.handler(async ({ context: c, input }) =>
    activity(c.db, await directory(c), input),
  ),
  history: hub.history.handler(async ({ context: c, input }) =>
    history(c.db, await directory(c), input),
  ),
  pulse: hub.pulse.handler(({ context, input, signal }) => pulse(context, input, signal)),
  resolutions: hub.resolutions.handler(async ({ context: c, input }) =>
    resolutions(c.db, await directory(c), input),
  ),
  send: hub.send.handler(({ context, input }) => change(context, (c, d) => send(c, d, input))),
  organise: hub.organise.handler(({ context, input }) =>
    change(context, (c, d) => organise(c, d, input.topicId, input.action), true),
  ),
  state: hub.state.handler(({ context, input }) =>
    input.action.kind === "typing"
      ? typingNow(context, input.topicId, input.action.active)
      : change(context, (c, d) => updateState(c, d, input.topicId, input.action)),
  ),
  act: hub.act.handler(({ context, input }) =>
    change(context, (c, d) => act(c, d, input.messageId, input.action)),
  ),
  forward: hub.forward.handler(({ context, input }) =>
    change(context, (c, d) => forward(c, d, input), true),
  ),
  destinations: hub.destinations.handler(async ({ context: c, input }) =>
    destinations(c.db, await directory(c), input.addresses),
  ),
  scheduled: hub.scheduled.handler(async ({ context: c, input }) => {
    const d = await directory(c);
    const q = t.hubScheduled;
    const after = input?.after;
    const pageSize = 20;
    const rows = await c.db
      .select({ send: q.send, failed: q.failed, at: q.at, clientId: q.clientId })
      .from(q)
      .where(
        and(
          eq(q.personId, d.viewerId),
          isNotNull(q.send),
          after && sql`(${q.at}, ${q.clientId}) > (${after.at}, ${after.clientId})`,
        ),
      )
      .orderBy(asc(q.at), asc(q.clientId))
      .limit(pageSize + 1);
    const last = rows.length > pageSize ? rows[pageSize - 1] : undefined;
    const pending = rows
      .slice(0, pageSize)
      .flatMap((row) => (row.send ? [{ send: row.send, failed: row.failed }] : []));
    const visible = new Map(
      (
        await destinations(
          c.db,
          d,
          pending.map((row) => row.send.target),
        )
      )
        .filter((v) => !v.mergedInto)
        .map((v) => [v.index, v.title]),
    );
    const sources = await references(
      c.db,
      d,
      pending.flatMap((row) => row.send.quote?.messageId ?? []),
    );
    const items = pending.map((row, index) => {
      const { target, quote } = row.send;
      const title = visible.get(index);
      return title === undefined ||
        (quote && (target.kind !== "topic" || !sources.quote(target.topicId, quote)))
        ? { kind: "unavailable" as const, clientId: row.send.clientId }
        : { kind: "scheduled" as const, ...row, title };
    });
    return { items, next: last ? { at: last.at, clientId: last.clientId } : null };
  }),
  reschedule: hub.reschedule.handler(({ context, input }) =>
    change(context, (c, d) => reschedule(c, d, input)),
  ),
  reports: hub.reports.handler(async ({ context: c, input }) =>
    reports(c.db, await directory(c), input?.before),
  ),
  inspect: hub.inspect.handler(({ context, input }) =>
    change(context, (c, d) => inspect(c, d, input)),
  ),
  review: hub.review.handler(({ context, input }) =>
    change(context, (c, d) => review(c, d, input), true),
  ),
};
