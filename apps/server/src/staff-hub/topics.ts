import {
  widensHistory,
  type HubChannelChange,
  type HubOrganise,
  type HubStateChange,
  type PersonId,
} from "@school-os/contract";
import { and, desc, eq, gte, inArray, isNull, lt, ne, sql, type SQL } from "drizzle-orm";
import type { SignedIn } from "../access.ts";
import { schoolSchema as t, type SchoolDb } from "../db/index.ts";
import {
  type HubDirectory,
  admission,
  audience,
  audit,
  directory,
  moveChannels,
  conflict,
  deny,
  digest,
  invalid,
  missing,
  ok,
  readableMessage,
  stamp,
  topicFor,
  type TopicRow,
} from "./access.ts";
import { announceTyping, changed, changedChannel } from "./live.ts";
import { answered, follows, receiptLinks } from "./read.ts";
import { directMembers, readThrough } from "./send.ts";

const { hubChannel: ch, hubTopic: h, hubMessage: m, hubState: s } = t;
function validateMembers(d: HubDirectory, ids: PersonId[]) {
  const staff = new Set(d.people.map((p) => p.id));
  if (ids.some((id) => !staff.has(id))) deny();
}

export async function channel(c: SignedIn, d: HubDirectory, a: HubChannelChange) {
  const { db, schoolId } = c;
  const id = a.kind === "create" ? crypto.randomUUID() : a.channelId;
  const current = d.channels.find((x) => x.id === id);
  const [row] = await db.select().from(ch).where(eq(ch.id, id)).for("update");
  const at = await admission(db);
  if (
    (a.kind === "configure" || a.kind === "create") &&
    a.settings.history === "date" &&
    (!a.settings.since || a.settings.since > c.today)
  )
    invalid();
  switch (a.kind) {
    case "create": {
      if (!d.canCreate) deny();
      if (d.channels.some((x) => x.name.toLowerCase() === a.name.toLowerCase())) conflict();
      const members = [...new Set([d.viewerId, ...a.members])];
      validateMembers(d, members);
      await db.insert(ch).values({
        id,
        schoolId,
        name: a.name,
        kind: a.mode,
        owner: d.viewerId,
        settings: a.settings,
        joined: Object.fromEntries(members.map((person) => [person, at])),
      });
      break;
    }
    case "configure": {
      if (!current?.canManage) deny();
      if (current.audience !== a.audience) conflict();
      if (widensHistory(current, a.settings) && !a.discloseHistory) deny();
      // Automatic membership always follows core. Keep the original admission order.
      const joined = Object.fromEntries(
        current.members.map((person) => [person, row?.joined[person] ?? at]),
      );
      const values = { settings: a.settings, joined };
      await db
        .insert(ch)
        .values({ id, schoolId, name: current.name, kind: current.kind, ...values })
        .onConflictDoUpdate({ target: ch.id, set: values });
      break;
    }
    case "members": {
      if (!row || !current?.canManage || (row.kind !== "managed" && row.kind !== "open")) deny();
      if (a.audience !== current.audience) conflict();
      if (!a.members.includes(d.viewerId)) invalid();
      validateMembers(d, a.members);
      if (
        !a.discloseHistory &&
        row.settings.history !== "joining" &&
        a.members.some((person) => !current.members.includes(person))
      )
        deny();
      const joined = Object.fromEntries(
        a.members.map((person) => [person, row.joined[person] ?? at]),
      );
      await db.update(ch).set({ joined }).where(eq(ch.id, id));
      break;
    }
    case "join": {
      if (
        !row ||
        row.kind !== "open" ||
        !current ||
        current.archived ||
        (!a.join && row.owner === d.viewerId)
      )
        deny();
      const joined = { ...row.joined };
      if (a.join) joined[d.viewerId] ??= at;
      else delete joined[d.viewerId];
      await db.update(ch).set({ joined }).where(eq(ch.id, id));
      break;
    }
    default:
      return a satisfies never;
  }
  await audit(c, `channel.${a.kind}`, id);
  const next = await directoryMembers(db, id);
  await changed(
    c,
    current?.kind === "open" || (a.kind === "create" && a.mode === "open")
      ? d.people.map((p) => p.id)
      : [...(current?.members ?? []), ...d.people.filter((p) => next.has(p.id)).map((p) => p.id)],
    { scope: "directory", channelId: id, structural: true, actorId: d.viewerId },
  );
  return { id };
}

async function directoryMembers(db: SchoolDb, id: string) {
  const [record] = await db.select({ joined: ch.joined }).from(ch).where(eq(ch.id, id));
  return new Set(Object.keys(record?.joined ?? {}));
}

async function refreshLast(db: SchoolDb, id: string) {
  const [latest] = await db
    .select({
      lastSeq: m.seq,
      lastAt: m.sentAt,
      senderId: m.senderId,
      deleted: m.deleted,
      forwardedFrom: m.forwardedFrom,
    })
    .from(m)
    .where(eq(m.topicId, id))
    .orderBy(desc(m.seq))
    .limit(1);
  if (!latest) invalid();
  const { lastSeq, lastAt, senderId, deleted, forwardedFrom } = latest;
  await db
    .update(h)
    .set({ lastSeq, lastAt, lastSenderId: !deleted && !forwardedFrom ? senderId : null })
    .where(eq(h.id, id));
}

/** Who is typing changes often and is never stored, so it takes no transaction or lock. */
export async function typingNow(c: SignedIn, id: string, active: boolean) {
  const d = await directory(c);
  const topic = await topicFor(c.db, d, id);
  const rights = audience(d, topic);
  if (active && (!d.preferences.typing || !rights.canReply)) deny();
  await announceTyping(c, topic.id, d.viewerId, active, rights.participants);
  return ok;
}

/** The topic lock serializes edits and splits. A forward's original has a separate audience and
 * revision, so it cannot stand as a receipt for this topic. */
async function checkReceipts(db: SchoolDb, topicId: string, receipts: TopicRow["receipts"]) {
  if (!receipts.length) return;
  const rows = await db
    .select({ id: m.id, editedAt: m.editedAt })
    .from(m)
    .where(
      and(
        eq(m.topicId, topicId),
        inArray(
          m.id,
          receipts.map((r) => r.messageId),
        ),
        eq(m.deleted, false),
        isNull(m.forwardedFrom),
      ),
    );
  if (
    rows.length !== receipts.length ||
    receipts.some((r) => !rows.some((row) => row.id === r.messageId && row.editedAt === r.editedAt))
  )
    conflict();
}

export async function organise(c: SignedIn, d: HubDirectory, id: string, a: HubOrganise) {
  const { db } = c;
  const topic = await topicFor(db, d, id, true);
  const rights = audience(d, topic);
  // Three changes have rules of their own; everything else is for whoever manages the topic.
  const allowed =
    a.kind === "resolve"
      ? rights.canResolve
      : a.kind === "reopen"
        ? rights.canReopen
        : a.kind === "decide"
          ? rights.canDecide
          : rights.canManage;
  if (!allowed || (topic.locked && a.kind !== "lock")) deny();
  if (!topic.channelId && a.kind !== "invite" && a.kind !== "promote") deny();
  const update = (values: Partial<TopicRow>) => db.update(h).set(values).where(eq(h.id, id));
  let result = id;
  let notify = rights.participants;
  switch (a.kind) {
    case "resolve": {
      if (rights.resolvedAt) conflict();
      const receipts = a.receipts ?? [];
      await checkReceipts(db, id, receipts);
      await update({
        summary: a.summary || null,
        resolvedAt: stamp(),
        resolvedBy: d.viewerId,
        receipts,
      });
      break;
    }
    case "decide": {
      // A note written for a resolution since reopened, or over one the writer never saw, is refused.
      // Compare the sources they could see: one that was edited or removed since is not a colleague's change.
      const links = await receiptLinks(db, d, topic.receipts);
      const key = (rows: TopicRow["receipts"]) => rows.map((r) => r.messageId).join();
      if (
        topic.resolvedAt !== a.resolvedAt ||
        topic.summary !== a.previous.summary ||
        key(links(id, topic.receipts)) !== key(a.previous.receipts)
      )
        conflict();
      await checkReceipts(db, id, a.receipts);
      await update({ summary: a.summary || null, receipts: a.receipts });
      break;
    }
    case "reopen":
      if (!rights.resolvedAt) conflict();
      if (a.undo) {
        if (topic.resolvedAt !== a.undo || topic.resolvedBy !== d.viewerId) conflict();
        // A planned closing time and the time of last activity stay. A note is kept in the history below.
        if (!topic.summary && !topic.receipts.length) {
          await update({ resolvedAt: null, resolvedBy: null });
          break;
        }
      }
      await db.insert(t.hubResolution).values({
        topicId: id,
        resolvedAt: rights.resolvedAt,
        resolvedBy: topic.resolvedBy,
        summary: topic.summary,
        receipts: topic.receipts,
        reopenedAt: stamp(),
        reopenedBy: d.viewerId,
      });
      await update({
        resolvedAt: null,
        resolvedBy: null,
        summary: null,
        receipts: [],
        ...(a.undo ? {} : { closesAt: null, lastAt: stamp() }),
      });
      break;
    case "closeAt":
      if (rights.resolvedAt || (a.closesAt && a.closesAt <= stamp())) invalid();
      await update({ closesAt: a.closesAt });
      break;
    case "lock":
      if (!rights.canModerate) deny();
      await update({ locked: a.locked });
      break;
    case "rename":
      await update({ title: a.title, titleSource: null });
      break;
    case "pin":
      if (!rights.canModerate) deny();
      await update({ pinned: a.pinned });
      break;
    case "link": {
      const other = await topicFor(db, d, a.other, true);
      if (
        other.id === id ||
        !other.channelId ||
        other.channelId !== topic.channelId ||
        other.locked ||
        !audience(d, other).canManage
      )
        deny();
      if (topic.related.length >= 50 || other.related.length >= 50) invalid();
      await update({ related: [...new Set([...topic.related, other.id])] });
      await db
        .update(h)
        .set({ related: [...new Set([...other.related, id])] })
        .where(eq(h.id, other.id));
      break;
    }
    case "promote":
    case "move": {
      if ((a.kind === "move") !== !!topic.channelId) deny();
      const next = moveChannels(d, topic, rights).find((row) => row.id === a.channelId);
      if (!next || next.audience !== a.audience) deny();
      await update({
        channelId: next.id,
        title: a.kind === "promote" ? a.title : topic.title,
        participants: [],
        directKey: null,
      });
      break;
    }
    case "invite": {
      if (topic.channelId || a.audience !== rights.token || !a.discloseHistory) deny();
      const participants = directMembers(d, [...topic.participants, ...a.participants]);
      if (participants.length === topic.participants.length) invalid();
      const directKey = digest(participants);
      const [exists] = await db.select({ id: h.id }).from(h).where(eq(h.directKey, directKey));
      if (exists) conflict();
      await update({ participants, directKey });
      notify = participants;
      break;
    }
    case "split": {
      if (!rights.canModerate) deny();
      const [first] = await db
        .select()
        .from(m)
        .where(and(eq(m.topicId, id), eq(m.id, a.messageId)));
      if (!first) missing();
      const [earlier] = await db
        .select({ id: m.id })
        .from(m)
        .where(and(eq(m.topicId, id), lt(m.seq, first.seq)))
        .limit(1);
      if (!earlier || topic.related.length >= 50) invalid();
      result = crypto.randomUUID();
      await db.insert(h).values({
        id: result,
        schoolId: c.schoolId,
        createdBy: d.viewerId,
        // History visibility belongs to the original discussion. A later reply
        // may postdate a new member who was never allowed to read that discussion.
        createdAt: topic.createdAt,
        opened: topic.opened,
        lastAt: topic.lastAt,
        lastSeq: topic.lastSeq,
        lastSenderId: topic.lastSenderId,
        title: a.title,
        channelId: topic.channelId,
        related: [id],
      });
      await db
        .update(m)
        .set({ topicId: result })
        .where(and(eq(m.topicId, id), gte(m.seq, first.seq)));
      await carrySplit(db, id, result, topic.createdBy);
      await refreshLast(db, id);
      // A merge can put the title's source after the split point. Do not
      // keep displaying text from a message that now has a separate audience.
      const [movedTitle] = topic.titleSource
        ? await db
            .select({ id: m.id })
            .from(m)
            .where(and(eq(m.id, topic.titleSource), eq(m.topicId, result)))
        : [];
      await update({
        related: [...topic.related, result],
        ...(movedTitle ? { title: "", titleSource: null } : {}),
      });
      break;
    }
    case "merge": {
      if (!rights.canModerate || a.into === id || rights.resolvedAt) deny();
      const other = await topicFor(db, d, a.into, true);
      const destinationRights = audience(d, other);
      if (
        other.channelId !== topic.channelId ||
        destinationRights.token !== rights.token ||
        !destinationRights.canReply ||
        !destinationRights.canModerate
      )
        deny();
      await carryWaiting(db, id, other.id);
      await db.update(m).set({ topicId: other.id }).where(eq(m.topicId, id));
      await db
        .update(t.hubResolution)
        .set({ topicId: other.id })
        .where(eq(t.hubResolution.topicId, id));
      // Redirect every earlier link straight to the live topic, including repeated merges.
      await db.update(h).set({ mergedInto: other.id }).where(eq(h.mergedInto, id));
      await update({
        mergedInto: other.id,
        lastSeq: 0,
        lastSenderId: null,
        title: "",
        titleSource: null,
      });
      await db
        .update(h)
        .set({
          createdAt: topic.createdAt < other.createdAt ? topic.createdAt : other.createdAt,
          opened: Math.min(topic.opened, other.opened),
        })
        .where(eq(h.id, other.id));
      await refreshLast(db, other.id);
      result = other.id;
      break;
    }
    default:
      return a satisfies never;
  }
  await audit(c, `topic.${a.kind}`, id);
  const meta = {
    scope: "topic" as const,
    topicId: result,
    structural: ["split", "merge", "move", "promote", "invite", "link"].includes(a.kind),
    actorId: d.viewerId,
  };
  if (topic.channelId) await changedChannel(c, topic.channelId, notify, meta);
  else await changed(c, notify, meta);
  return { topicId: result };
}

/**
 * `x`, with `person`'s state `d` there, is a reply still to be read by them: not set aside, or
 * already carried.
 */
const unread = (person: SQL) => sql`x.sender_id <> ${person} and not x.deleted
  and not ${person} = any(x.mentions) and x.seq > coalesce(d.read_seq, 0)
  and (x.seq > coalesce(d.done_seq, 0) or x.seq = any(d.kept_seqs))`;

/**
 * A split makes the moderator the new conversation's creator, so the old starter's unread replies
 * are carried. Message numbers don't change, so what was read, set aside, muted or carried before
 * still means the same ones.
 */
async function carrySplit(db: SchoolDb, from: string, to: string, startedBy: PersonId) {
  await db.execute(sql`insert into ${s}
    (person_id, topic_id, read_seq, done_seq, muted, kept_seqs, kept_after)
    select who.id, ${to}, coalesce(d.read_seq, 0), coalesce(d.done_seq, 0), coalesce(d.muted, false),
      coalesce(d.kept_seqs, '{}') || array(select x.seq from ${m} x
        where x.topic_id = ${to} and who.id = ${startedBy} and ${unread(sql`who.id`)}),
      coalesce(d.kept_after, 0)
    from (select person_id from ${s} where topic_id = ${from} union select ${startedBy}) who(id)
    left join ${s} d on d.person_id = who.id and d.topic_id = ${from}`);
}

/**
 * Before two conversations become one. A post in one must not answer what waited in the other, and
 * an unread reply to your own must not be lost in someone else's (issue 848), so both are kept
 * waiting: a mention until the person writes after the merge, a reply until they read it. "No reply
 * needed" reaches as far as either conversation's did, but stops short of the first mention still
 * waiting. Only channel conversations merge (moderators do it), so there are no private chats here.
 */
async function carryWaiting(db: SchoolDb, from: string, into: string) {
  const both = sql`(${from}, ${into})`;
  // A mention of `person` in `x` they haven't answered or set aside.
  const unanswered = (person: SQL) => sql`x.sender_id <> ${person} and not x.deleted
    and ${person} = any(x.mentions) and x.seq > coalesce(d.done_seq, 0)
    and not ${answered(person, sql`x`, sql`d`)}`;
  const state = (person: SQL) =>
    sql`left join ${s} d on d.person_id = ${person} and d.topic_id = x.topic_id`;
  // A reply from a muted conversation isn't carried, so a merge never mutes the one it joins.
  await db.execute(sql`insert into ${s} (person_id, topic_id, kept_seqs, kept_after)
    select who.id, ${into}, array_agg(distinct x.seq), (select max(seq) from ${m})
    from ${m} x
    cross join lateral (select unnest(x.mentions)
      union select created_by from ${h} where id = x.topic_id
      union select person_id from ${s} where topic_id = x.topic_id and kept_seqs <> '{}'
    ) who(id)
    ${state(sql`who.id`)}
    where x.topic_id in ${both} and (
      (${unanswered(sql`who.id`)} and exists(select 1 from ${m} mine where mine.topic_id in ${both}
        and mine.sender_id = who.id and mine.seq > x.seq and not mine.deleted))
      or (${unread(sql`who.id`)} and not coalesce(d.muted, false) and (x.seq = any(d.kept_seqs)
        or who.id = (select created_by from ${h} where id = x.topic_id)
        or ${follows(sql`who.id`, sql`x`, sql`d`)})))
    group by who.id
    on conflict (person_id, topic_id) do update
      set kept_seqs = excluded.kept_seqs, kept_after = excluded.kept_after`);
  await db.execute(sql`insert into ${s} (person_id, topic_id, done_seq)
    select st.person_id, ${into}, least(max(st.done_seq), coalesce((
      select min(x.seq) - 1 from ${m} x
      ${state(sql`st.person_id`)}
      where x.topic_id in ${both} and ${unanswered(sql`st.person_id`)}
    ), 2147483647))
    from ${s} st where st.topic_id in ${both}
    group by st.person_id having max(st.done_seq) > 0
    on conflict (person_id, topic_id) do update set done_seq = excluded.done_seq`);
  // Screens mark read only what counts as unread, so a carried reply must be past the read marker.
  await db.execute(sql`update ${s} set read_seq = least(read_seq, coalesce((
      select min(x.seq) - 1 from ${m} x where x.seq = any(${s}.kept_seqs)
        and x.topic_id in ${both} and not ${s}.person_id = any(x.mentions)
        and x.seq > coalesce((select d.read_seq from ${s} d
          where d.person_id = ${s}.person_id and d.topic_id = x.topic_id), 0)
    ), read_seq))
    where topic_id = ${into}`);
}

export async function updateState(c: SignedIn, d: HubDirectory, id: string, a: HubStateChange) {
  const { db } = c;
  const personId = d.viewerId;
  const topic = await topicFor(db, d, id);
  const rights = audience(d, topic);
  if (a.kind === "typing") {
    if (a.active && (!d.preferences.typing || !rights.canReply)) deny();
    await announceTyping(c, id, personId, a.active, rights.participants);
    return ok;
  }
  if (a.kind === "noReply" && a.through > topic.lastSeq) invalid();
  if (a.kind === "read") {
    if (a.through > topic.lastSeq) invalid();
    const [row] = await db
      .select({ seq: m.seq })
      .from(m)
      .where(and(eq(m.topicId, id), eq(m.seq, a.through)));
    if (!row) missing();
    await readThrough(db, id, personId, a.through);
  } else {
    const [lastReceived] =
      a.kind === "unread"
        ? await db
            .select({ seq: m.seq })
            .from(m)
            .where(and(eq(m.topicId, id), ne(m.senderId, personId), readableMessage(d)))
            .orderBy(desc(m.seq))
            .limit(1)
        : [];
    const values =
      a.kind === "pin"
        ? { pinned: a.active }
        : a.kind === "follow"
          ? { following: a.active, muted: false }
          : a.kind === "mute"
            ? { muted: a.active, following: false }
            : a.kind === "noReply"
              ? { doneSeq: a.through }
              : { readSeq: Math.max(0, (lastReceived?.seq ?? 1) - 1) };
    await db
      .insert(s)
      .values({ topicId: id, personId, ...values })
      .onConflictDoUpdate({ target: [s.personId, s.topicId], set: values });
  }
  await changed(c, [personId], { scope: "personal", topicId: id, actorId: personId });
  return ok;
}
