// Live updates. Database versions survive restarts and other workers: a disconnected browser simply
// asks from its last version again. Open tabs on this worker are told in memory once a change commits,
// and tabs on other workers through LISTEN/NOTIFY. No chat content in any signal, event or notification.
import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import { PersonId, usesStaffHub } from "@school-os/contract";
import { sql } from "drizzle-orm";
import * as z from "zod";
import type { SignedIn, StaffChange } from "../access.ts";
import { todayIn } from "../clock.ts";
import { listen, schoolSchema as t } from "../db/index.ts";
import { log } from "../log.ts";
import {
  audience,
  cachedChannelInfo,
  deny,
  digest,
  directory,
  stamp,
  topicFor,
  type HubDirectory,
} from "./access.ts";
import { badges } from "./read.ts";
import { onTypingChange, typing, typingIn } from "./typing.ts";

type Live =
  | { kind: "change"; change: StaffChange }
  // Targeted: sent only to the topic's audience, so a long poll may report it.
  | { kind: "typing"; topicId: string; targeted: boolean }
  // Signed out: this worker's streams for the person end.
  | { kind: "end" };
type Listener = (event: Live) => void;
type Viewer = Pick<SignedIn, "db" | "schoolId" | "viewer">;
const listeners = new Map<string, Map<PersonId, Set<Listener>>>();
// A change sent to everyone in a school carries nothing about any one topic or channel.
const everyone: StaffChange = { scope: "directory", structural: true };

function deliver(schoolId: string, people: Iterable<PersonId> | undefined, event: Live) {
  const school = listeners.get(schoolId);
  if (!school) return;
  if (people) for (const id of people) school.get(id)?.forEach((wake) => wake(event));
  else for (const set of school.values()) set.forEach((wake) => wake(event));
}

/** Tell this worker's open tabs, after commit. Without a list of people, every tab in the school. */
export function wakeStaff(schoolId: string, people?: Iterable<PersonId>, change?: StaffChange) {
  deliver(schoolId, people, { kind: "change", change: people && change ? change : everyone });
}

onTypingChange((schoolId, topicId) =>
  deliver(schoolId, undefined, { kind: "typing", topicId, targeted: false }),
);

// ---- Other workers: one LISTEN connection per school with open tabs (db/index.ts: listen).
const CHANNEL = "hub_live";
const WORKER = randomUUID();
const change = z.object({
  scope: z.enum(["topic", "directory", "personal", "policy", "report"]),
  topicId: z.string().nullish(),
  channelId: z.string().nullish(),
  structural: z.boolean().optional(),
  actorId: PersonId.nullish(),
  versionHint: z.number().nullish(),
});
const wire = z.discriminatedUnion("k", [
  z.object({
    w: z.string(),
    k: z.literal("c"),
    p: z.array(PersonId).optional(),
    ch: z.string().optional(),
    c: change,
    // A sender's typing hint ends with their message.
    x: z.tuple([z.string(), PersonId]).optional(),
  }),
  z.object({
    w: z.string(),
    k: z.literal("t"),
    t: z.string(),
    p: PersonId,
    a: z.boolean(),
    to: z.array(PersonId).optional(),
  }),
  z.object({ w: z.string(), k: z.literal("e"), p: PersonId }),
]);
type Wire = z.input<typeof wire>;
// NOTIFY payloads stop at 8000 bytes. A longer list of people becomes "everyone, no details".
const payload = (full: Wire, fallback: Wire) => {
  const text = JSON.stringify(full);
  return Buffer.byteLength(text) < 7000 ? text : JSON.stringify(fallback);
};

function received(schoolId: string, text: string | null) {
  if (text === null) {
    // The connection closed: anything may have been missed.
    remote.delete(schoolId);
    wakeStaff(schoolId);
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return;
  }
  const message = wire.safeParse(parsed);
  if (!message.success || message.data.w === WORKER) return;
  const m = message.data;
  if (m.k === "e") {
    deliver(schoolId, [m.p], { kind: "end" });
    return;
  }
  if (m.k === "t") {
    typing(schoolId, m.t, m.p, m.a);
    if (m.to) deliver(schoolId, m.to, { kind: "typing", topicId: m.t, targeted: true });
    return;
  }
  if (m.x) typing(schoolId, m.x[0], m.x[1], false);
  if (m.p || !m.ch) {
    wakeStaff(schoolId, m.p, m.c);
    return;
  }
  // Senders name the readers when a late joiner may not read the topic. A channel this worker sees
  // as "joining", or does not know, gets no details: its members simply reload.
  const info = cachedChannelInfo(schoolId, m.ch);
  wakeStaff(schoolId, info?.members, info && !info.joining ? m.c : everyone);
}

const remote = new Map<string, () => void>();
function ensureRemote(c: Viewer) {
  if (remote.has(c.schoolId)) return;
  const stop = listen(c.db, CHANNEL, (text) => received(c.schoolId, text));
  if (stop) remote.set(c.schoolId, stop);
}

function subscribe(c: Viewer, listener: Listener) {
  const school = listeners.get(c.schoolId) ?? new Map<PersonId, Set<Listener>>();
  listeners.set(c.schoolId, school);
  const set = school.get(c.viewer.id) ?? new Set<Listener>();
  school.set(c.viewer.id, set);
  set.add(listener);
  ensureRemote(c);
  return () => {
    set.delete(listener);
    if (!set.size && school.get(c.viewer.id) === set) school.delete(c.viewer.id);
    if (school.size || listeners.get(c.schoolId) !== school) return;
    listeners.delete(c.schoolId);
    remote.get(c.schoolId)?.();
    remote.delete(c.schoolId);
  };
}

type Changes = Pick<SignedIn, "db" | "staffChanged">;
/** Increment in the same transaction as the change. Wake the matching open tabs after commit. */
export async function changed(
  c: Changes,
  people: PersonId[],
  meta: StaffChange = { scope: "topic" },
  stopTyping?: [string, PersonId],
) {
  const ids = [...new Set(people)].toSorted();
  if (!ids.length) return;
  const note = payload(
    { w: WORKER, k: "c", p: ids, c: meta, ...(stopTyping && { x: stopTyping }) },
    { w: WORKER, k: "c", c: everyone },
  );
  // One array parameter and consistent lock order. NOTIFY is sent only if this commits.
  await c.db.execute(sql`with bump as (insert into ${t.hubProfile} (person_id, version)
    select id,1 from unnest(${sql.param(ids)}::text[]) as id order by id
    on conflict(person_id) do update set version=${t.hubProfile.version}+1 returning 1)
    select pg_notify(${CHANNEL}, ${note}) from (select count(*) from bump) done`);
  c.staffChanged?.(ids, meta);
}

/**
 * A change in a channel: one counter row instead of one per member. `participants` are those who may
 * read it. Call it last in the transaction, as it holds the channel's row until commit.
 */
export async function changedChannel(
  c: Pick<SignedIn, "db" | "schoolId" | "staffChanged">,
  channelId: string,
  participants: PersonId[],
  meta: StaffChange,
  stopTyping?: [string, PersonId],
) {
  const v = t.hubChannelVersion;
  const details = { ...meta, channelId };
  const ids = [...new Set(participants)].toSorted();
  const info = cachedChannelInfo(c.schoolId, channelId);
  const readers = new Set(ids);
  // Another worker routes a channel note to the channel's current members: only when each may read it.
  const wide = info && !info.joining && info.members.every((id) => readers.has(id));
  const x = stopTyping && { x: stopTyping };
  const named = { w: WORKER, k: "c", p: ids, ...x };
  const fits = Buffer.byteLength(JSON.stringify({ ...named, c: details })) < 7000;
  const [note, sent] = wide
    ? [{ w: WORKER, k: "c", ch: channelId, ...x }, details]
    : fits
      ? [named, details]
      : [{ w: WORKER, k: "c" }, everyone];
  const {
    rows: [row],
  } = await c.db.execute<{ version: number }>(sql`with bump as (
      insert into ${v} (channel_id, version) values (${channelId}, 1)
      on conflict (channel_id) do update set version = ${v.version} + 1 returning version)
    select version, pg_notify(${CHANNEL}, (${JSON.stringify(note)}::jsonb || jsonb_build_object('c',
      ${JSON.stringify(sent)}::jsonb || jsonb_build_object('versionHint', version)))::text)
    from bump`);
  c.staffChanged?.(participants, { ...details, versionHint: row?.version ?? null });
}

/** A typing hint: this worker's tabs at once, other workers' through NOTIFY. Nothing is stored. */
export async function announceTyping(
  c: Pick<SignedIn, "db" | "schoolId">,
  topicId: string,
  personId: PersonId,
  active: boolean,
  readers: PersonId[],
) {
  typing(c.schoolId, topicId, personId, active);
  const to = readers.filter((id) => id !== personId);
  deliver(c.schoolId, to, { kind: "typing", topicId, targeted: true });
  const note = payload(
    { w: WORKER, k: "t", t: topicId, p: personId, a: active, to },
    { w: WORKER, k: "t", t: topicId, p: personId, a: active },
  );
  await c.db.execute(sql`select pg_notify(${CHANNEL}, ${note})`);
}

/** End a signed-out person's open streams: this worker's at once, other workers' through NOTIFY. */
export async function closeStaffStreams(c: Pick<SignedIn, "db" | "schoolId">, personId: PersonId) {
  deliver(c.schoolId, [personId], { kind: "end" });
  const note = JSON.stringify({ w: WORKER, k: "e", p: personId } satisfies Wire);
  await c.db.execute(sql`select pg_notify(${CHANNEL}, ${note})`);
}

// Idle waits read the viewer's own counter, due reminders and joined channels' counters in one
// query; the roster comes from the cached directory. Authorize the actual page afresh on change.
async function version(c: SignedIn, d: HubDirectory) {
  const { db, viewer } = c;
  const joined = d.channels.filter((ch) => ch.joined);
  const p = t.hubProfile;
  const mark = t.hubMark;
  const v = t.hubChannelVersion;
  const {
    rows: [row],
  } = await db.execute<{ value: number; due: string | null; channels: [string, number][] }>(sql`
    select coalesce((select ${p.version} from ${p} where ${p.personId}=${viewer.id}),0) as value,
      (select max(${mark.reminder}) from ${mark} where ${mark.personId}=${viewer.id}
        and ${mark.reminder}<=${stamp()}) as due,
      (select coalesce(json_agg(json_build_array(${v.channelId}, ${v.version}) order by ${v.channelId}), '[]')
        from ${v} where ${v.channelId} = any(${sql.param(joined.map((ch) => ch.id))}::text[])) as channels`);
  return digest([
    row,
    viewer.id,
    viewer.roles,
    viewer.access,
    d.today,
    d.policy.enabled,
    joined.map((ch) => [ch.id, ch.audience]),
  ]);
}

async function status(c: SignedIn, d: HubDirectory, next: string) {
  const counts = d.policy.enabled
    ? await badges(c.db, d)
    : { unread: 0, alerts: 0, latest: null, reminders: 0, reminder: null };
  return { kind: "updated" as const, version: next, enabled: d.policy.enabled, ...counts };
}

export async function pulse(
  c: SignedIn,
  input: { after: string; wait: boolean; watch?: string | undefined },
  signal?: AbortSignal,
) {
  if (c.viewer.disabled || !usesStaffHub(c.viewer)) deny();
  let typingSeen = false;
  let finish = () => {};
  const ready = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const stop = subscribe(c, (event) => {
    if (event.kind === "typing") {
      if (!event.targeted || event.topicId !== input.watch) return;
      typingSeen = true;
    } else typingSeen = false;
    finish();
  });
  const cancel = () => {
    typingSeen = false;
    finish();
  };
  signal?.addEventListener("abort", cancel, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    let d = await directory(c, true);
    let next = await version(c, d);
    if (signal?.aborted) return { kind: "idle" as const, version: next, typing: false };
    if (next === input.after && input.wait) {
      timer = setTimeout(cancel, 12000);
      await ready;
      if (!signal?.aborted) {
        d = await directory(c, true);
        next = await version(c, d);
      }
      if (next === input.after) return { kind: "idle" as const, version: next, typing: typingSeen };
    }
    return await status(c, d, next);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    stop();
  }
}

// Also how often an open stream rechecks access: no longer than the long poll's 12-second bound.
const KEEPALIVE_MS = 12_000;
const frame = (event: string, data: unknown) =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/**
 * GET /staff-hub/events: a status frame, then a change frame for each committed change this person
 * may see and typing frames for the watched topic. Frames carry IDs and counts, never chat content.
 * Throws FORBIDDEN for someone outside the Staff Hub roster.
 */
export async function events(
  c: SignedIn,
  watch: string | undefined,
  signal: AbortSignal,
  { keepaliveMs = KEEPALIVE_MS }: { keepaliveMs?: number } = {},
) {
  if (c.viewer.disabled || !usesStaffHub(c.viewer)) deny();
  let d = await directory(c, true);
  const encoder = new TextEncoder();
  // Frames wait until the status frame has gone, so it always comes first.
  const backlog: string[] = [];
  let emit = (_text: string) => {};
  let ready = false;
  const write = (text: string) => (ready ? emit(text) : void backlog.push(text));
  let watched: { topicId: string; participants: PersonId[] } | undefined;
  let typers = "[]";
  // What this person may reach: channels and their audiences, abilities, the hub's switch, the day.
  const accessOf = (hub: HubDirectory) =>
    digest([
      hub.policy.enabled,
      hub.today,
      hub.channels.filter((ch) => ch.joined).map((ch) => [ch.id, ch.audience]),
      hub.canCreate,
      hub.canConfigure,
      hub.canReview,
      hub.canRedact,
      hub.canExport,
    ]);
  let lastAccess = "";
  let lastVersion = "";
  // Rechecked on each directory or policy change and each keepalive, against the database, as
  // membership also changes outside the hub (a timetable import, midnight): someone removed from
  // the hub gets one "revoked" frame and the stream ends; changed access sends a new status and a
  // structural change, so the tab reloads its directory; a missed change sends a new status.
  const authorize = async () => {
    // The school day moves on at local midnight while the stream stays open; no request's stamp.
    const fresh = { ...c, today: todayIn(d.timeZone), rosterStamp: undefined };
    try {
      d = await directory(fresh, true);
    } catch (error) {
      if (!(error instanceof ORPCError) || error.code !== "FORBIDDEN") throw error;
      emit(frame("revoked", {}));
      close();
      return;
    }
    if (ready) {
      const access = accessOf(d);
      const next = await version(c, d);
      if (access !== lastAccess || next !== lastVersion) {
        const moved = access !== lastAccess;
        lastAccess = access;
        lastVersion = next;
        write(frame("status", await status(c, d, next)));
        if (moved) write(frame("change", { ...blank, scope: "directory", structural: true }));
      }
    }
    if (!watch) return;
    try {
      const topic = await topicFor(c.db, d, watch);
      watched = { topicId: topic.id, participants: audience(d, topic).participants };
    } catch (error) {
      if (!(error instanceof ORPCError)) throw error;
      watched = undefined;
    }
  };
  const sendTyping = (initial = false) => {
    if (!watched) return;
    const people = typingIn(c.schoolId, watched.topicId, c.viewer.id, watched.participants);
    const text = JSON.stringify(people);
    if (text === typers && !initial) return;
    typers = text;
    if (!initial || people.length) write(frame("typing", { topicId: watched.topicId, people }));
  };
  // A reminder falls due without any write: wake this tab when the next one does.
  let reminder: ReturnType<typeof setTimeout> | undefined;
  const nextReminder = async () => {
    const mark = t.hubMark;
    const {
      rows: [row],
    } = await c.db.execute<{ at: string | null }>(sql`select min(${mark.reminder}) as at
      from ${mark} where ${mark.personId}=${c.viewer.id} and ${mark.reminder}>${stamp()}`);
    clearTimeout(reminder);
    const wait = row?.at ? Date.parse(row.at) - Date.now() : NaN;
    if (wait >= 0 && wait < 2 ** 31 - 1)
      reminder = setTimeout(
        () => write(frame("change", { ...blank, scope: "personal", actorId: c.viewer.id })),
        wait + 50,
      ).unref();
  };
  const blank = {
    scope: "topic",
    topicId: null,
    channelId: null,
    structural: false,
    actorId: null,
    versionHint: null,
  };
  const stop = subscribe(c, (event) => {
    if (event.kind === "end") {
      close();
      return;
    }
    if (event.kind === "typing") {
      if (event.topicId === watched?.topicId) sendTyping();
      return;
    }
    write(frame("change", { ...blank, ...event.change }));
    if (event.change.scope === "personal") void nextReminder().catch(fail);
    const { scope, structural } = event.change;
    if (structural || scope === "directory" || scope === "policy")
      void authorize()
        .then(() => sendTyping())
        .catch(fail);
  });
  let close = () => {};
  const fail = (error: unknown) => {
    log.error("staff hub events failed", { error });
    close();
  };
  let keepalive: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      close = () => {
        if (!open) return;
        open = false;
        stop();
        clearInterval(keepalive);
        clearTimeout(reminder);
        signal.removeEventListener("abort", close);
        try {
          controller.close();
        } catch {
          // Already closed by the client.
        }
      };
      emit = (text) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          close();
        }
      };
      signal.addEventListener("abort", close, { once: true });
      if (signal.aborted) {
        close();
        return;
      }
      keepalive = setInterval(() => {
        write(": keepalive\n\n");
        ensureRemote(c);
        // Membership can change by any route, so recheck the watched topic now and then.
        void authorize()
          .then(() => sendTyping())
          .catch(fail);
      }, keepaliveMs);
      keepalive.unref();
      void (async () => {
        await authorize();
        if (!open) return;
        lastAccess = accessOf(d);
        lastVersion = await version(c, d);
        emit(frame("status", await status(c, d, lastVersion)));
        ready = true;
        for (const text of backlog.splice(0)) emit(text);
        sendTyping(true);
        await nextReminder();
      })().catch(fail);
    },
    cancel() {
      close();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "private, no-store",
      "x-accel-buffering": "no",
    },
  });
}
