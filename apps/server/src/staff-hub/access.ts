// One audience check for the inbox, links, files, notifications and writes. A channel ID is
// only a reference. It never confers group membership, even for an administrator.
import { createHash } from "node:crypto";
import { ORPCError } from "@orpc/server";
import {
  hasFullAccess,
  holds,
  hubDefaults,
  schoolInstant,
  schoolYearStart,
  SURVEY_MIN_GROUP,
  usesStaffHub,
  type ErrorData,
  type HubChannel,
  type HubChannelSettings,
  type HubDirectory as PublicDirectory,
  type HubPolicy,
  type PersonId,
} from "@school-os/contract";
import {
  and,
  arrayContains,
  arrayOverlaps,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  membersOf,
  namedInGroups,
  withAccess,
  type RosterStamp,
  type SignedIn,
  type Viewer,
} from "../access.ts";
import { now, school } from "../clock.ts";
import { schoolSchema as t, type SchoolDb } from "../db/index.ts";

// The client receives the public directory only. Admission order and the review
// roster are used to scope history and notifications and must not leave the server.
export type HubDirectory = PublicDirectory & {
  joining: Map<string, ChannelRow["joined"]>;
  reviewers: PersonId[];
  channelMembers: Map<string, PersonId[]>;
};
export type TopicRow = typeof t.hubTopic.$inferSelect;
export type MessageRow = typeof t.hubMessage.$inferSelect;
export const stamp = () => now().toISOString();
export const ok = { ok: true } as const;
export function deny(): never {
  throw new ORPCError("FORBIDDEN");
}
export function missing(): never {
  throw new ORPCError("NOT_FOUND");
}
export function invalid(data?: ErrorData): never {
  throw new ORPCError("BAD_REQUEST", { data });
}
export function conflict(): never {
  throw new ORPCError("CONFLICT");
}

export const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("base64url");

const defaults: HubChannelSettings = {
  purpose: "",
  history: "year",
  since: null,
  start: "members",
  reply: "members",
  archived: false,
  idleDays: 0,
};
const defaultPolicy: HubPolicy = {
  enabled: true,
  editMinutes: 15,
  allowForward: false,
  anonymousMinimum: SURVEY_MIN_GROUP,
  holidays: [],
  resolve: "managers",
};

export async function policyOf(db: SchoolDb): Promise<HubPolicy> {
  const [saved] = await db.select().from(t.hubPolicy);
  // A policy saved before a setting existed takes that setting's default.
  return { ...defaultPolicy, ...saved?.policy };
}

export type HubRequest = Pick<SignedIn, "db" | "viewer" | "schoolId" | "today" | "rosterStamp">;
async function roster(db: SchoolDb, today?: string) {
  const groups = await db.select().from(t.staffGroup);
  const named = namedInGroups(groups);
  const p = t.person;
  const rows = await db
    .select({
      id: p.id,
      roles: p.roles,
      givenName: p.givenName,
      familyName: p.familyName,
      arabicName: p.arabicName,
      title: p.title,
      preferences: t.hubProfile.preferences,
    })
    .from(p)
    .leftJoin(t.hubProfile, eq(t.hubProfile.personId, p.id))
    .where(
      and(
        eq(p.disabled, false),
        or(arrayOverlaps(p.roles, ["teacher", "admin"]), inArray(p.id, named)),
      ),
    )
    .orderBy(asc(p.givenName), asc(p.familyName), asc(p.id));
  // Re-resolve grants on sensitive reads too: a revoked role must not survive a hot cache.
  const memberships = await membersOf(db, groups, rows, { today });
  const staff = (
    await withAccess(db, rows, {
      // In signedIn's order: a viewer taken from this roster lists its roles the same way.
      hot: {
        roles: await db
          .select()
          .from(t.staffRole)
          .orderBy(desc(t.staffRole.full), asc(t.staffRole.name)),
        groups,
      },
      memberships,
      today,
    })
  ).filter(usesStaffHub);
  const staffIds = staff.map((person) => person.id);
  const active = new Set<string>(staffIds);
  const groupIds = new Map(
    groups.map((group) => [
      `group:${group.id}`,
      [...(memberships.get(group.id) ?? [])].filter((id) => active.has(id)),
    ]),
  );
  return { staff, staffIds, active, groups, groupIds };
}

type Roster = Awaited<ReturnType<typeof roster>>;
type ChannelRow = typeof t.hubChannel.$inferSelect;

// Membership writes and topic creation share the same database order. Clocks can
// tie or drift across workers. Splitting a topic copies its original position.
export async function admission(db: SchoolDb) {
  const [row] = await db
    .select({ position: sql<number>`nextval(pg_get_serial_sequence('hub_topic','opened'))::int` })
    .from(t.school);
  return row?.position ?? missing();
}

/** Keep positions only, never use them to decide who belongs to a core group.
 * The conditional update prevents a stale read from undoing a concurrent change. */
async function reconcile(db: SchoolDb, rows: ChannelRow[], current: Roster) {
  const changed = rows.flatMap((row) => {
    const members =
      row.kind === "staff"
        ? current.staffIds
        : row.kind === "group"
          ? (current.groupIds.get(row.id) ?? [])
          : Object.keys(row.joined).filter((id) => current.active.has(id));
    if (
      members.length === Object.keys(row.joined).length &&
      members.every((id) => Object.hasOwn(row.joined, id))
    )
      return [];
    return [{ row, previous: row.joined, members }];
  });
  if (changed.length) {
    const at = await admission(db);
    for (const { row, previous, members } of changed) {
      row.joined = Object.fromEntries(members.map((id) => [id, previous[id] ?? at]));
    }
    const ch = t.hubChannel;
    await db
      .update(ch)
      .set({
        joined: sql`case ${sql.join(
          changed.map(
            ({ row, previous }) =>
              sql`when ${ch.id}=${row.id} and ${ch.joined}=${JSON.stringify(previous)}::jsonb then ${JSON.stringify(row.joined)}::jsonb`,
          ),
          sql` `,
        )}
      else ${ch.joined} end`,
      })
      .where(
        inArray(
          ch.id,
          changed.map((item) => item.row.id),
        ),
      );
  }
}

export async function reconcileMembership(db: SchoolDb) {
  const rows = await db.select().from(t.hubChannel);
  const current = await roster(db);
  await reconcile(db, rows, current);
  // A former staff member's queued sends must stay cancelled even if they rejoin.
  const q = t.hubScheduled;
  const active = sql`${sql.param(current.staffIds)}::text[]`;
  await db
    .update(q)
    .set({ send: null })
    .where(sql`${q.send} is not null and not (${q.personId} = any(${active}))`);
  await stopDirectDeliveries(db, current.staffIds);
  return current.staffIds;
}

/** Direct sends can address people or an existing topic. Never resume a failed send
 * automatically when someone rejoins or opts back in. The author can reschedule. */
export async function stopDirectDeliveries(db: SchoolDb, allowed: PersonId[]) {
  const q = t.hubScheduled;
  const h = t.hubTopic;
  const active = sql`${sql.param(allowed)}::text[]`;
  const target = sql`${q.send}->'target'`;
  await db.update(q).set({ failed: true }).where(sql`${q.send} is not null and not ${q.failed} and (
    (${target}->>'kind' = 'direct' and not (${q.personId} = any(${active})))
    or exists(select 1 from jsonb_array_elements_text(${target}->'recipients') as r(id)
      where not (r.id = any(${active})))
    or exists(select 1 from ${h} where ${h.id}=${target}->>'topicId'
      and ${h.channelId} is null and not (${h.participants} <@ ${active}))
  )`);
}

type Staff = Roster["staff"][number];
type ChannelEntry = {
  id: string;
  name: string;
  kind: HubChannel["kind"];
  row: ChannelRow | undefined;
  settings: HubChannelSettings;
  members: PersonId[];
  memberSet: ReadonlySet<PersonId>;
  audience: string;
  historyFrom: string | null;
};
/** Everything in a directory that is the same for every viewer on one school day. */
type Snapshot = {
  policy: HubPolicy;
  timeZone: string;
  staff: ReadonlyMap<PersonId, Staff>;
  people: PublicDirectory["people"];
  channels: ChannelEntry[];
  channelMembers: Map<string, PersonId[]>;
  reviewers: PersonId[];
};

async function snapshot(db: SchoolDb, today: string): Promise<Snapshot> {
  const policy = await policyOf(db);
  const stored = await db.select().from(t.hubChannel);
  const current = await roster(db, today);
  const { staff, staffIds: memberIds, groups, groupIds } = current;
  await reconcile(db, stored, current);
  const saved = new Map(stored.map((row) => [row.id, row]));
  const timeZone = (await school(db)).timeZone;
  const year = schoolYearStart(today);
  const starts = new Map<string, string>();
  const midnight = (day: string) => {
    const start = starts.get(day) ?? schoolInstant(day, timeZone);
    starts.set(day, start);
    return start;
  };
  const channels: ChannelEntry[] = [];
  const channelMembers = new Map<string, PersonId[]>();
  const add = (id: string, name: string, kind: HubChannel["kind"], members: PersonId[]) => {
    channelMembers.set(id, members);
    const row = saved.get(id);
    const settings = row?.settings ?? defaults;
    channels.push({
      id,
      name,
      kind,
      row,
      settings,
      members,
      memberSet: new Set(members),
      audience: digest([
        id,
        members.toSorted().map((person) => [person, row?.joined[person]]),
        settings,
        year,
      ]),
      historyFrom:
        settings.history === "year"
          ? midnight(year)
          : settings.history === "date"
            ? midnight(settings.since ?? today)
            : null,
    });
  };
  add("staff", "", "staff", memberIds);
  for (const group of groups)
    add(`group:${group.id}`, group.name, "group", groupIds.get(`group:${group.id}`) ?? []);
  for (const row of stored)
    if (row.kind === "managed" || row.kind === "open")
      add(
        row.id,
        row.name,
        row.kind,
        memberIds.filter((id) => Object.hasOwn(row.joined, id)),
      );
  return {
    policy,
    timeZone,
    staff: new Map(staff.map((person) => [person.id, person])),
    people: staff.map(({ id, givenName, familyName, arabicName, title, preferences }) => ({
      id,
      givenName,
      familyName,
      arabicName,
      title,
      available: preferences?.available ?? "hidden",
      acceptDirect: preferences?.acceptDirect ?? true,
    })),
    channels,
    channelMembers,
    reviewers: staff
      .filter((person) => holds(person, "overseeMessages"))
      .map((person) => person.id),
  };
}

// One roster per school, rebuilt when hub_roster_seq moves (any change to people, roles, groups,
// classes, channels, settings or preferences, including direct SQL) or the school day changes.
// Only a roster built while no such change was uncommitted is kept (hub_roster_stamp).
const MAX_SCHOOLS = 64;
const snapshots = new Map<
  string,
  { key: string; value: Promise<Snapshot>; ready?: Snapshot | undefined }
>();

/**
 * A channel's members in this worker's latest roster, to route a change between workers, and
 * whether late joiners miss older topics (then not every member may hear of every topic).
 */
export const cachedChannelInfo = (schoolId: string, channelId: string) => {
  const entry = snapshots.get(schoolId)?.ready?.channels.find((ch) => ch.id === channelId);
  return entry && { members: entry.members, joining: entry.settings.history === "joining" };
};

async function rosterStamp(db: SchoolDb) {
  const {
    rows: [current = missing()],
  } = await db.execute<{ version: string; settled: boolean }>(
    sql`select version, settled from hub_roster_stamp()`,
  );
  return current;
}

/**
 * A Staff Hub request's viewer from the cached roster: one roster read instead of the person's
 * grants, groups and classes. No viewer when the roster is cold, stale or lacks them. The stamp
 * serves the request's first directory on the same connection, so a write transaction (another
 * connection) or a long poll's second look reads it afresh.
 */
export async function staffViewerFromSnapshot(
  c: Pick<SignedIn, "db" | "schoolId">,
  today: string,
  row: typeof t.person.$inferSelect,
): Promise<{ viewer: Viewer | undefined; rosterStamp: RosterStamp }> {
  const current = await rosterStamp(c.db);
  const hit = snapshots.get(c.schoolId);
  const staff =
    !row.disabled && hit?.key === `${current.version} ${today}`
      ? hit.ready?.staff.get(row.id)
      : undefined;
  const viewer = staff && { ...row, roles: staff.roles, access: staff.access };
  return { viewer, rosterStamp: { ...current, db: c.db, used: false } };
}

async function cachedSnapshot(
  db: SchoolDb,
  schoolId: string,
  today: string,
  known?: { version: string; settled: boolean },
) {
  const current = known ?? (await rosterStamp(db));
  const key = `${current.version} ${today}`;
  const hit = snapshots.get(schoolId);
  if (hit?.key === key) {
    snapshots.delete(schoolId);
    snapshots.set(schoolId, hit);
    return hit.value;
  }
  const value = snapshot(db, today);
  if (!current.settled) return value;
  // Concurrent requests after a change share one build.
  const entry: { key: string; value: Promise<Snapshot>; ready?: Snapshot } = { key, value };
  snapshots.delete(schoolId);
  snapshots.set(schoolId, entry);
  value.then(
    (ready) => (entry.ready = ready),
    () => snapshots.get(schoolId) === entry && snapshots.delete(schoolId),
  );
  const oldest = snapshots.keys().next().value;
  if (snapshots.size > MAX_SCHOOLS && oldest !== undefined) snapshots.delete(oldest);
  return value;
}

export async function directory(c: HubRequest, allowDisabled = false): Promise<HubDirectory> {
  const { db, viewer, today } = c;
  if (viewer.disabled || !usesStaffHub(viewer)) deny();
  const pre = c.rosterStamp;
  const known = pre?.db === db && !pre.used ? pre : undefined;
  if (known) known.used = true;
  const s = await cachedSnapshot(db, c.schoolId, today, known);
  if (!s.policy.enabled && !allowDisabled) deny();
  const actor = s.staff.get(viewer.id) ?? deny();
  const canConfigure = hasFullAccess(actor);
  const canCreate = holds(actor, "createStaffChannels");
  const moderate = holds(actor, "moderateStaffChat");
  const postAll = holds(actor, "postAllStaff");
  const postChannel = holds(actor, "postStaffChannel");
  const channels: HubChannel[] = [];
  const joining = new Map<string, ChannelRow["joined"]>();
  for (const entry of s.channels) {
    const { id, name, kind, row, settings, members, memberSet, historyFrom } = entry;
    const joined = memberSet.has(viewer.id);
    if (!joined && kind !== "open") continue;
    const canPublish = joined && (postAll || (kind !== "staff" && postChannel));
    const canManage = joined && (moderate || (row?.owner === viewer.id && canCreate));
    if (row && settings.history === "joining") joining.set(id, row.joined);
    const active = joined && !settings.archived;
    channels.push({
      ...settings,
      id,
      name,
      kind,
      joined,
      canPublish,
      canManage,
      historyFrom,
      canLeave: active && kind === "open" && row?.owner !== viewer.id,
      canStart: active && (settings.start === "members" || canPublish),
      canReply: active && (settings.reply === "members" || canPublish),
      members: joined ? members : [],
      audience: joined ? entry.audience : "",
    });
  }
  return {
    viewerId: actor.id,
    people: s.people,
    channels,
    preferences: actor.preferences ?? hubDefaults,
    policy: s.policy,
    canCreate,
    canConfigure,
    canReview: holds(actor, "overseeMessages"),
    canRedact: moderate && holds(actor, "overseeMessages"),
    canExport: canConfigure && holds(actor, "exportRecords"),
    channelMembers: s.channelMembers,
    timeZone: s.timeZone,
    today,
    now: stamp(),
    joining,
    reviewers: s.reviewers,
  };
}

export function channelOf(d: HubDirectory, id: string) {
  return d.channels.find((channel) => channel.joined && channel.id === id) ?? missing();
}

/** Apply the history cutoff before counting, sorting or paginating. Hide even older titles. */
export function visible(d: HubDirectory) {
  const h = t.hubTopic;
  const windows = new Map<string | number | null, string[]>();
  for (const channel of d.channels)
    if (channel.joined) {
      const from =
        channel.history === "joining"
          ? (d.joining.get(channel.id)?.[d.viewerId] ?? missing())
          : channel.historyFrom;
      const ids = windows.get(from) ?? [];
      ids.push(channel.id);
      windows.set(from, ids);
    }
  return and(
    isNull(h.mergedInto),
    or(
      and(isNull(h.channelId), arrayContains(h.participants, [d.viewerId])),
      ...[...windows].map(([from, ids]) =>
        and(
          inArray(h.channelId, ids),
          typeof from === "number"
            ? gte(h.opened, from)
            : from
              ? gte(h.createdAt, from)
              : undefined,
        ),
      ),
    ),
  );
}

// A forward becomes a tombstone when its source disappears. Apply the same check before
// filtering or counting, so author filters, reminder badges and read positions cannot reveal it.
export function readableMessage(d: HubDirectory) {
  const { hubMessage: m, hubTopic: h } = t;
  return and(
    eq(m.deleted, false),
    or(
      isNull(m.forwardedFrom),
      sql`exists(
    select 1 from ${m} source join ${h} on ${h.id}=source.topic_id
    where source.id=${m.forwardedFrom} and not source.deleted and ${visible(d)})`,
    ),
  );
}

export function audience(d: HubDirectory, h: TopicRow) {
  const channel = h.channelId ? channelOf(d, h.channelId) : null;
  const since = channel && d.joining.get(channel.id);
  const participants = channel
    ? since
      ? channel.members.filter((id) => (since[id] ?? missing()) <= h.opened)
      : channel.members
    : h.participants;
  if (
    !participants.includes(d.viewerId) ||
    h.mergedInto ||
    (channel?.historyFrom && h.createdAt < channel.historyFrom)
  )
    missing();
  const directActive =
    channel !== null ||
    participants.every((id) => d.people.some((p) => p.id === id && p.acceptDirect));
  const idle = channel?.idleDays
    ? new Date(Date.parse(h.lastAt) + channel.idleDays * 86400000).toISOString()
    : null;
  const end = [idle, h.closesAt].filter((v): v is string => v !== null).toSorted()[0];
  const resolvedAt = h.resolvedAt ?? (end && end <= stamp() ? end : null);
  const canModerate = channel?.canManage ?? false;
  const canManage = (h.createdBy === d.viewerId || canModerate) && !channel?.archived;
  // Only channel conversations resolve, and a lock holds them as they are.
  const settles = channel !== null && !h.locked;
  const canPost = channel?.canReply ?? false;
  return {
    channel,
    participants,
    resolvedAt,
    canModerate,
    canManage,
    canResolve: settles && (canManage || (d.policy.resolve === "members" && canPost)),
    canReopen: settles && (canManage || canPost),
    // Whoever resolved it, or manages it: nobody else puts words under the resolver's name.
    canDecide: settles && !!h.resolvedAt && (canManage || (h.resolvedBy === d.viewerId && canPost)),
    end,
    token: since
      ? digest([channel.audience, participants.toSorted()])
      : (channel?.audience ?? digest(participants.toSorted())),
    canReply: !h.locked && !resolvedAt && directActive && (channel?.canReply ?? true),
  };
}

// The preview and the write must agree on every reader. Checking just the
// moderator's history window could promise access to a colleague who joined later.
export function moveChannels(
  d: HubDirectory,
  topic: TopicRow,
  rights: ReturnType<typeof audience>,
) {
  if (!rights.canManage || topic.locked || (rights.channel && !rights.canModerate)) return [];
  const readers = new Set(rights.participants);
  return d.channels.filter((next) => {
    if (next.id === topic.channelId || !next.canStart || (rights.channel && !next.canManage))
      return false;
    if (next.historyFrom && next.historyFrom > topic.createdAt) return false;
    const since = d.joining.get(next.id);
    return next.members.every(
      (id) => readers.has(id) && (!since || (since[id] ?? missing()) <= topic.opened),
    );
  });
}

// Merges flatten earlier links. Use this only together with visible(d) on the result.
export const currentTopicId = (id: string) =>
  sql<string>`coalesce((select merged_into from hub_topic where id=${id}), ${id})`;

/**
 * `true` locks the topic for a change to it; "key share" only keeps it from moving or merging.
 * A send takes "no key update": like `true`, except that rows pointing at the topic can still be
 * added. Someone's first read marker locks its own row, then the topic, while their send locks the
 * topic, then that marker, so with `true` the two deadlock (issue 851).
 */
export async function topicFor(
  db: SchoolDb,
  d: HubDirectory,
  id: string | SQL<string>,
  lock: boolean | "key share" | "no key update" = false,
) {
  const h = t.hubTopic;
  const read = db
    .select()
    .from(h)
    .where(and(eq(h.id, id), visible(d)));
  const [topic] = await (lock ? read.for(lock === true ? "update" : lock) : read);
  return topic ?? missing();
}

export async function audit(c: HubRequest, action: string, target: string, reason?: string) {
  await c.db.insert(t.hubAudit).values({
    schoolId: c.schoolId,
    actorId: c.viewer.id,
    action,
    target,
    at: stamp(),
    reason: reason ?? null,
  });
}

/** Lock policy and membership changes against sends. Always acquire before a topic row lock. */
export async function guard(db: SchoolDb, write = false) {
  // Core's role/group editor takes the same rows FOR UPDATE before changing grants.
  await db.select({ id: t.staffRole.id }).from(t.staffRole).for("share");
  await db.execute(
    write
      ? sql`select pg_advisory_xact_lock(398, 1)`
      : sql`select pg_advisory_xact_lock_shared(398, 1)`,
  );
}

export async function change<T>(
  c: SignedIn,
  run: (c: SignedIn, d: HubDirectory) => Promise<T>,
  exclusive = false,
) {
  return c.db.transaction(async (db) => {
    await guard(db, exclusive);
    const scoped = { ...c, db };
    return run(scoped, await directory(scoped));
  });
}

export async function mayReadUpload(c: HubRequest, key: string) {
  if (c.viewer.disabled || !usesStaffHub(c.viewer)) return false;
  const m = t.hubMessage;
  const u = t.hubUpload;
  const d = await directory(c, true);
  if (!d.policy.enabled) return false;
  // An unsent preview is private to its uploader. Linking it transfers access to the conversation.
  const [stage] = await c.db
    .select({ owner: u.personId, message: u.messageId })
    .from(u)
    .where(and(eq(u.key, key), isNull(u.expiredAt)));
  if (!stage?.message) return stage?.owner === d.viewerId;
  const [file] = await c.db
    .select({ id: m.id })
    .from(u)
    .innerJoin(m, eq(m.id, u.messageId))
    .innerJoin(t.hubTopic, eq(t.hubTopic.id, m.topicId))
    .where(and(eq(u.key, key), eq(m.deleted, false), visible(d)));
  return !!file;
}
