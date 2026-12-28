import { hubPlain } from "@school-os/contract/staff-text";
import {
  schoolInstant,
  type HubAddress,
  type HubFilter,
  type HubHistory,
  type HubMessage,
  type HubTopic,
  type PersonId,
} from "@school-os/contract";
import {
  and,
  arrayContains,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { now } from "../clock.ts";
import { typingIn } from "./typing.ts";
import { schoolSchema as t, type SchoolDb } from "../db/index.ts";
import {
  type HubDirectory,
  audience,
  currentTopicId,
  missing,
  moveChannels,
  readableMessage,
  stamp,
  visible,
  type MessageRow,
  type TopicRow,
} from "./access.ts";

const {
  hubTopic: h,
  hubMessage: m,
  hubMark: mark,
  hubState: s,
  hubAlert: alert,
  hubResolution: resolution,
} = t;
export const PAGE = 40;
/** A deadline can pass without any write waking the open screens. Return one timer per page. */
function refreshAfter(d: HubDirectory, rows: { topic: TopicRow; row: MessageRow }[]) {
  const current = Date.parse(d.now);
  let next = Infinity;
  for (const { topic, row } of rows) {
    const state = audience(d, topic);
    if (state.end && !topic.resolvedAt && Date.parse(state.end) > current)
      next = Math.min(next, Date.parse(state.end));
    if (row.poll?.closesAt && !row.closed && Date.parse(row.poll.closesAt) > current)
      next = Math.min(next, Date.parse(row.poll.closesAt));
    if (row.senderId === d.viewerId) {
      const expires = Date.parse(row.sentAt) + d.policy.editMinutes * 60000;
      if (expires > current) next = Math.min(next, expires);
    }
  }
  return next === Infinity ? null : Math.min(next - current + 50, 86400000);
}

const viewerState = (user: PersonId) => and(eq(s.topicId, h.id), eq(s.personId, user));
const isUnread = (d: HubDirectory) =>
  and(
    eq(m.topicId, h.id),
    gt(m.seq, sql`coalesce(${s.readSeq},0)`),
    ne(m.senderId, d.viewerId),
    readableMessage(d),
  );
// The latest message answers most checks: last_sender_id is set only while it is readable.
const hasUnread = (d: HubDirectory) =>
  and(
    gt(h.lastSeq, sql`coalesce(${s.readSeq},0)`),
    sql`((${h.lastSenderId} is not null and ${h.lastSenderId} <> ${d.viewerId})
      or exists(select 1 from ${m} where ${isUnread(d)}))`,
  );
const countUnread = (d: HubDirectory) =>
  sql<number>`(case when ${h.lastSeq} <= coalesce(${s.readSeq},0) then 0
    else (select count(*)::int from ${m} where ${isUnread(d)}) end)`;

export const editable = (d: HubDirectory, topic: TopicRow, row: MessageRow) =>
  !row.deleted &&
  row.senderId === d.viewerId &&
  audience(d, topic).canReply &&
  d.policy.editMinutes > 0 &&
  now().getTime() - Date.parse(row.sentAt) < d.policy.editMinutes * 60_000;

export const pollClosed = (row: MessageRow) =>
  row.closed || !!(row.poll?.closesAt && row.poll.closesAt <= stamp());

type Vote = { personId: PersonId; choices: number[] };
function byMessage<T extends { messageId: string }>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.messageId);
    if (group) group.push(row);
    else groups.set(row.messageId, [row]);
  }
  return groups;
}
function pollView(
  d: HubDirectory,
  row: MessageRow,
  votes: Vote[],
  locked: boolean,
): HubMessage["poll"] {
  if (!row.poll || row.deleted) return null;
  const { eligible, minimum: atCreation, ...poll } = row.poll;
  const minimum = Math.max(atCreation ?? 0, d.policy.anonymousMinimum);
  const closed = pollClosed(row);
  const mine = votes.find((v) => v.personId === d.viewerId)?.choices ?? [];
  const results = poll.anonymous
    ? closed && votes.length >= minimum
    : poll.results === "organiser"
      ? row.authorId === d.viewerId
      : closed || poll.results === "immediate" || (poll.results === "voted" && mine.length > 0);
  const tallies = results
    ? poll.options.map((_, i) => {
        const answers = votes.filter((v) => v.choices.includes(i));
        return {
          total: answers.length,
          voters: poll.anonymous ? [] : answers.map((v) => v.personId),
        };
      })
    : null;
  return {
    ...poll,
    closed,
    minimum,
    mine,
    tallies,
    mayVote:
      !closed && !locked && eligible.includes(d.viewerId) && (mine.length === 0 || poll.changes),
  };
}

// Quoted or forwarded content must be checked on every read, including the outbox.
export async function references(db: SchoolDb, d: HubDirectory, sourcesNeeded: string[]) {
  // The sender and destination may still see a forward after a transfer. A reader
  // without access to its original gets only a marker, never its text or id.
  const sources = new Map(
    sourcesNeeded.length
      ? (
          await db
            .select({
              id: m.id,
              body: m.body,
              topicId: m.topicId,
              authorId: m.authorId,
              editedAt: m.editedAt,
            })
            .from(m)
            .innerJoin(h, eq(h.id, m.topicId))
            .where(and(inArray(m.id, sourcesNeeded), eq(m.deleted, false), visible(d)))
        ).map((v) => [v.id, v])
      : [],
  );
  return {
    original: (id: string) => sources.get(id),
    quote(topicId: string, quote: MessageRow["quote"]) {
      const source = quote && sources.get(quote.messageId);
      return source &&
        quote &&
        source.topicId === topicId &&
        hubPlain(source.body).includes(quote.passage)
        ? { ...quote, authorId: source.authorId }
        : null;
    },
  };
}

/** Hydrate one bounded page with set queries, independent of how many cards or quotes it has. */
async function cards(
  db: SchoolDb,
  d: HubDirectory,
  pairs: { row: MessageRow; topic: TopicRow }[],
): Promise<HubMessage[]> {
  if (!pairs.length) return [];
  const ids = pairs.map((p) => p.row.id);
  const sourcesNeeded = pairs.flatMap(({ row }) => row.forwardedFrom ?? row.quote?.messageId ?? []);
  const pollIds = pairs.flatMap((p) => (p.row.poll ? p.row.id : []));
  const b = t.hubBallot;
  const voter = t.hubVoter;
  const [markRows, sources, voteRows] = await Promise.all([
    db.select().from(mark).where(inArray(mark.messageId, ids)),
    references(db, d, sourcesNeeded),
    pollIds.length
      ? db
          .select({ messageId: b.messageId, personId: voter.personId, choices: b.choices })
          .from(b)
          .innerJoin(voter, eq(b.id, voter.ballotId))
          .where(inArray(b.messageId, pollIds))
      : [],
  ]);
  const marks = byMessage(markRows);
  const votes = byMessage(voteRows);
  return pairs.map(({ row, topic }) => {
    const all = marks.get(row.id) ?? [];
    const mine = all.find((v) => v.personId === d.viewerId);
    const reactions = new Map<string, { emoji: string; count: number; mine: boolean }>();
    for (const rowMark of all)
      for (const emoji of rowMark.reactions) {
        const r = reactions.get(emoji) ?? { emoji, count: 0, mine: false };
        r.count++;
        if (rowMark.personId === d.viewerId) r.mine = true;
        reactions.set(emoji, r);
      }
    const rights = audience(d, topic);
    const original = row.forwardedFrom ? sources.original(row.forwardedFrom) : undefined;
    const deleted = row.deleted || (!!row.forwardedFrom && !original);
    const own = editable(d, topic, row);
    return {
      id: row.id,
      clientId: row.senderId === d.viewerId ? row.clientId : null,
      seq: row.seq,
      topicId: row.topicId,
      authorId: deleted ? row.senderId : row.authorId,
      sentAt: row.sentAt,
      body: deleted ? "" : (original?.body ?? row.body),
      files: deleted ? [] : row.files,
      mentions: deleted ? [] : row.mentions,
      everyone: !deleted && row.everyone,
      quote: deleted ? null : sources.quote(row.topicId, row.quote),
      forwardedBy: !deleted && original ? row.senderId : null,
      originalId: deleted ? null : (original?.id ?? null),
      editedAt: deleted ? null : (original?.editedAt ?? row.editedAt),
      deleted,
      pinned: !deleted && row.pinned,
      reactions: deleted ? [] : [...reactions.values()],
      saved: !deleted && !!mine?.saved,
      reminder: deleted ? null : (mine?.reminder ?? null),
      poll: pollView(
        d,
        row,
        (votes.get(row.id) ?? []).filter((v) => v.choices.length > 0),
        topic.locked || !!rights.channel?.archived,
      ),
      canReact: !deleted && !topic.locked && !rights.channel?.archived,
      canEdit: own && !row.forwardedFrom,
      canDelete:
        !deleted && !topic.locked && !rights.channel?.archived && (own || rights.canModerate),
    };
  });
}

type Summary = { topic: TopicRow; state: typeof s.$inferSelect | null; unread: number };
function describe(
  d: HubDirectory,
  { topic, state, unread }: Summary,
  latest: HubMessage | null,
): HubTopic {
  const a = audience(d, topic);
  return {
    id: topic.id,
    title: topic.title,
    channelId: topic.channelId,
    createdBy: topic.createdBy,
    participants:
      a.channel && a.participants.length === a.channel.members.length ? [] : a.participants,
    audience: a.token,
    canReply: a.canReply,
    canManage: a.canManage,
    canModerate: a.canModerate,
    canResolve: a.canResolve,
    canReopen: a.canReopen,
    canDecide: a.canDecide,
    resolvedAt: a.resolvedAt,
    resolvedBy: topic.resolvedBy,
    summary: topic.summary,
    closesAt: topic.closesAt,
    locked: topic.locked,
    pinned: topic.pinned,
    personalPin: state?.pinned ?? false,
    muted: state?.muted ?? false,
    following: state?.following ?? false,
    readSeq: state?.readSeq ?? 0,
    unread,
    related: [],
    latest,
  };
}

function resolved(d: HubDirectory) {
  const idle = d.channels.flatMap((c) =>
    c.idleDays
      ? [
          and(
            eq(h.channelId, c.id),
            sql`${h.lastAt} <= ${new Date(now().getTime() - c.idleDays * 86400000).toISOString()}`,
          ),
        ]
      : [],
  );
  return or(isNotNull(h.resolvedAt), sql`${h.closesAt} <= ${stamp()}`, ...idle);
}

function topicWhere(d: HubDirectory, f: HubFilter) {
  return and(
    visible(d),
    f.channelId ? eq(h.channelId, f.channelId) : undefined,
    f.topicId ? eq(h.id, f.topicId) : undefined,
    f.filter === "direct" ? isNull(h.channelId) : undefined,
    f.filter === "followed" ? eq(s.following, true) : undefined,
    f.filter === "resolved" ? resolved(d) : undefined,
  );
}

export async function inbox(db: SchoolDb, d: HubDirectory, f: HubFilter) {
  // A pin is a property of the whole inbox. Resolve the two-part cursor before
  // fetching bodies, counting unread messages or loading attachments for a page.
  const pin = sql<boolean>`(${h.pinned} or coalesce(${s.pinned},false))`;
  // Pinned and other topics separately, each newest first, so neither sorts the whole inbox.
  const branch = (pinned: boolean) =>
    db
      .select({ id: h.id, last: h.lastSeq, pin: sql<boolean>`${pinned}::boolean`.as("pin") })
      .from(h)
      .leftJoin(s, viewerState(d.viewerId))
      .where(
        and(
          topicWhere(d, f),
          gt(h.lastSeq, 0),
          pinned ? or(eq(h.pinned, true), eq(s.pinned, true)) : sql`not ${pin}`,
          // The cursor is (pin, last) in descending order.
          f.before && (f.beforePinned ?? false) === pinned ? lt(h.lastSeq, f.before) : undefined,
          f.before && pinned && !f.beforePinned ? sql`false` : undefined,
          f.phrase ? matchesSummary(f.phrase, h.title) : undefined,
          f.filter === "unread" ? hasUnread(d) : undefined,
          f.filter === "pins" && !pinned ? sql`false` : undefined,
          !f.filter || f.filter === "all" ? sql`not coalesce(${resolved(d)},false)` : undefined,
        ),
      )
      .orderBy(desc(h.lastSeq))
      .limit(PAGE + 1);
  const candidates = branch(true)
    .unionAll(branch(false))
    .orderBy(sql`"pin" desc`, sql`"last_seq" desc`)
    .limit(PAGE + 1)
    .as("candidates");
  const rows = await db
    .select({ topic: h, state: s, row: m, unread: countUnread(d) })
    .from(candidates)
    .innerJoin(h, eq(h.id, candidates.id))
    .innerJoin(m, and(eq(m.seq, candidates.last), eq(m.topicId, h.id)))
    .leftJoin(s, viewerState(d.viewerId))
    .orderBy(desc(candidates.pin), desc(candidates.last));
  const page = rows.slice(0, PAGE);
  const latest = await cards(db, d, page);
  return {
    refreshAfter: refreshAfter(d, page),
    topics: page.map((r, i) => describe(d, r, latest[i] ?? null)),
    more: rows.length > PAGE,
  };
}

// LIKE without wildcards from the user: the same test as position(...) > 0, which a trigram index can serve.
const likeTerms = (terms: string) =>
  sql`'%' || hub_norm(${terms.replace(/[\\%_]/g, "\\$&")}::text) || '%'`;
function matchesSummary(
  terms: string,
  field: typeof resolution.summary | typeof h.summary | typeof h.title | SQL,
) {
  return sql`hub_norm(${field}) like ${likeTerms(terms)}`;
}

// Fetch one authorised page per source before merging by unique sequence. Unioning
// every matching id first made a common word materialise millions of rows per keystroke.
function textSearch(words: string) {
  const phrase = sql`translate(${words}::text,'أإآٱىيـًٌٍَُِّْ','اااايي')`;
  const exact = sql`to_tsvector('simple',translate(${m.body},'أإآٱىيـًٌٍَُِّْ','اااايي'))
    @@ phraseto_tsquery('simple',${phrase})`;
  // A phrase match is always a substring of hub_phrase_norm (words run together), so the trigram
  // index narrows rows by word order too. Under three letters a trigram index cannot help.
  return words.replace(/[^\p{L}\p{N}]+/gu, "").length >= 3
    ? sql`(hub_phrase_norm(${m.body}) like '%' || hub_phrase_norm(${words}::text) || '%' and ${exact})`
    : exact;
}
// Topics found by title, summary or decision, as the one message to show for each, or undefined when
// none match. Prefer a readable post. A topic with only removal markers still has a title and
// decisions of its own. The latest marker links to that topic. A set last_sender_id means the
// latest post is neither removed nor forwarded, so it is readable. Resolved first, so the message
// query probes (topic, seq) directly: in one query the planner hashed or walked every message.
async function topicSearch(db: SchoolDb, words: string, d: HubDirectory) {
  // Raw SQL keeps every column table-qualified: a one-table select drops the qualifiers, and the
  // correlated subquery's "topic_id"="id" would then compare two hub_message columns.
  const { rows: found } = await db.execute<{ topic_id: string; seq: number }>(sql`
    select ${h.id} as topic_id, case when ${h.lastSenderId} is not null then ${h.lastSeq}
      else coalesce((select ${m.seq} from ${m} where ${m.topicId}=${h.id}
        and ${readableMessage(d)} order by ${m.seq} desc limit 1),${h.lastSeq}) end as seq
    from ${h} where ${and(
      visible(d),
      or(
        sql`(hub_norm(${h.title} || ' ' || coalesce(${h.summary}, '')) like ${likeTerms(words)}
          and (${matchesSummary(words, h.title)} or ${matchesSummary(words, h.summary)}))`,
        sql`exists(select 1 from ${resolution} where ${resolution.topicId}=${h.id} and ${resolution.summary} is not null
          and ${matchesSummary(words, resolution.summary)})`,
      ),
    )}`);
  return found.length
    ? sql`(${m.topicId}, ${m.seq}) in (${sql.join(
        found.map((row) => sql`(${row.topic_id}, ${row.seq}::int)`),
        sql`, `,
      )})`
    : undefined;
}
function mediaSearch(words: string) {
  // Only user-visible text is searched. File storage keys and poll eligibility are private.
  return and(
    sql`(jsonb_array_length(${m.files})>0 or ${m.poll} is not null)`,
    // Narrow through the trigram index on all visible media text, then check each field.
    sql`hub_norm(hub_media_text(${m.files}, ${m.poll})) like ${likeTerms(words)}`,
    or(
      matchesSummary(words, sql`${m.poll}->>'question'`),
      sql`exists(select 1 from jsonb_array_elements_text(${m.poll}->'options') answer
        where ${matchesSummary(words, sql`answer`)})`,
      sql`exists(select 1 from jsonb_array_elements(${m.files}) file
        where ${matchesSummary(words, sql`file->>'name'`)} or ${matchesSummary(words, sql`file->>'caption'`)})`,
    ),
  );
}

function matching(f: HubFilter, d: HubDirectory, topicResult: boolean) {
  const me = d.viewerId;
  const wanted = f.file;
  // A removed post can locate an authorised decision, never answer a question
  // about its author, files, mentions or other message-level details.
  const allowMarker =
    topicResult &&
    !f.authorId &&
    !wanted &&
    (!f.filter || ["all", "resolved", "direct", "followed", "recent"].includes(f.filter));
  const tomorrow = f.until
    ? new Date(Date.parse(f.until) + 86400000).toISOString().slice(0, 10)
    : undefined;
  const types = {
    image: "image/",
    voice: "audio/",
    video: "video/",
    document: "^(application|text)/",
  };
  return and(
    topicWhere(d, f),
    f.filter === "unread" || f.filter === "alerts"
      ? isUnread(d)
      : allowMarker
        ? undefined
        : readableMessage(d),
    f.before ? lt(m.seq, f.before) : undefined,
    f.authorId ? eq(m.authorId, f.authorId) : undefined,
    f.from ? gte(m.sentAt, schoolInstant(f.from, d.timeZone)) : undefined,
    tomorrow ? lt(m.sentAt, schoolInstant(tomorrow, d.timeZone)) : undefined,
    wanted === "poll"
      ? isNotNull(m.poll)
      : wanted === "link"
        ? sql`${m.body} ~* '(https?://|/(staff-hub[?]|classes/))'`
        : wanted === "any"
          ? sql`jsonb_array_length(${m.files})>0`
          : wanted
            ? sql`jsonb_array_length(${m.files})>0 and exists(select 1 from jsonb_array_elements(${m.files}) a where a->>'type' ~ ${types[wanted]})`
            : undefined,
    f.filter === "saved" ? eq(mark.saved, true) : undefined,
    f.filter === "reminders" ? isNotNull(mark.reminder) : undefined,
    f.filter === "pins" ? eq(m.pinned, true) : undefined,
    f.filter === "mentions" ? arrayContains(m.mentions, [me]) : undefined,
    f.filter === "groups" ? eq(m.everyone, true) : undefined,
    f.filter === "alerts" ? isNotNull(alert.kind) : undefined,
    f.filter === "replies"
      ? sql`exists(select 1 from ${m} original where original.id=${m.quote}->>'messageId'
      and original.author_id=${me} and original.topic_id=${m.topicId} and not original.deleted)`
      : undefined,
  );
}

export async function activity(
  db: SchoolDb,
  d: HubDirectory,
  f: HubFilter,
  authors?: PersonId[],
  ids?: string[],
) {
  const words = f.phrase?.replace(/^"|"$/g, "").trim();
  const decision = words
    ? sql<string | null>`case when ${matchesSummary(words, h.summary)} then ${h.summary}
      else (select ${resolution.summary} from ${resolution} where ${resolution.topicId}=${h.id} and ${matchesSummary(words, resolution.summary)}
        order by ${resolution.id} desc limit 1) end`
    : sql<null>`null`;
  const find = (extra?: SQL, summary?: SQL<string | null>) =>
    db
      .select({ topic: h, row: m, decision: summary ?? sql<null>`null` })
      .from(m)
      .innerJoin(h, eq(h.id, m.topicId))
      .leftJoin(s, viewerState(d.viewerId))
      .leftJoin(mark, and(eq(mark.messageId, m.id), eq(mark.personId, d.viewerId)))
      .leftJoin(alert, and(eq(alert.messageId, m.id), eq(alert.personId, d.viewerId)))
      .where(
        and(
          matching(f, d, !!summary),
          authors && inArray(m.authorId, authors),
          ids && inArray(m.id, ids),
          extra,
        ),
      )
      .orderBy(desc(m.seq))
      .limit(PAGE + 1);
  // One after another: each is an index lookup, and a search must not hold three connections.
  const topics = words && !authors ? await topicSearch(db, words, d) : undefined;
  const matches = words
    ? [
        ...(await find(textSearch(words))),
        ...(await find(mediaSearch(words))),
        // Keep the decision when a message also matches by body or file.
        ...(topics ? await find(topics, decision) : []),
      ]
    : await find();
  const rows = words
    ? [...new Map(matches.map((hit) => [hit.row.seq, hit])).values()].toSorted(
        (a, b) => b.row.seq - a.row.seq,
      )
    : matches;
  const page = rows.slice(0, PAGE);
  const messages = await cards(db, d, page);
  return {
    refreshAfter: refreshAfter(d, page),
    more: rows.length > PAGE,
    items: page.map(({ topic }, i) => {
      const a = audience(d, topic);
      return {
        title: topic.title,
        resolved: a.resolvedAt !== null,
        decision: page[i]?.decision ?? null,
        channelId: topic.channelId,
        participants:
          a.channel && a.participants.length === a.channel.members.length ? [] : a.participants,
        audience: a.token,
        canReply: a.canReply,
        message: messages[i] ?? missing(),
      };
    }),
  };
}

/** A device sends only addresses. Neither locally saved text nor private filenames cross here. */
export async function destinations(db: SchoolDb, d: HubDirectory, addresses: HubAddress[]) {
  const ids = addresses.flatMap((a) => (a.kind === "topic" ? [a.topicId] : []));
  const sources = await references(
    db,
    d,
    addresses.flatMap((a) => (a.kind === "topic" && a.source ? [a.source.messageId] : [])),
  );
  // A merge keeps old links alive. Look up the latest topic for each requested
  // address in one query, and apply today's membership and history window there.
  const requested = db
    .select({ id: h.id, mergedInto: h.mergedInto })
    .from(h)
    .where(inArray(h.id, ids))
    .as("requested");
  const topics = new Map(
    (ids.length
      ? await db
          .select({
            requestedId: requested.id,
            id: h.id,
            title: h.title,
            channelId: h.channelId,
            participants: h.participants,
          })
          .from(requested)
          .innerJoin(h, eq(h.id, sql`coalesce(${requested.mergedInto}, ${requested.id})`))
          .where(visible(d))
      : []
    ).map((row) => [row.requestedId, row]),
  );
  const channels = new Set(d.channels.filter((c) => c.joined).map((c) => c.id));
  const contacts = new Set(d.people.filter((p) => p.acceptDirect).map((p) => p.id));
  const rows = addresses.flatMap(
    (
      address,
      index,
    ): {
      index: number;
      title: string;
      channelId: string | null;
      participants: PersonId[];
      quoteChanged?: boolean;
      replySent?: boolean;
      mergedInto?: string;
    }[] => {
      switch (address.kind) {
        case "topic": {
          const row = topics.get(address.topicId);
          if (!row) return [];
          const source = address.source && sources.original(address.source.messageId);
          const changed =
            address.source &&
            (source?.topicId !== row.id ||
              source.editedAt !== (address.source.sourceEditedAt ?? null));
          return [
            {
              index,
              title: row.title,
              channelId: row.channelId,
              participants: row.participants,
              ...(row.id === address.topicId ? {} : { mergedInto: row.id }),
              ...(changed ? { quoteChanged: true } : {}),
            },
          ];
        }
        case "channel":
          return channels.has(address.channelId)
            ? [{ index, title: "", channelId: address.channelId, participants: [] }]
            : [];
        case "direct":
          return d.preferences.acceptDirect && address.recipients.every((id) => contacts.has(id))
            ? [{ index, title: "", channelId: null, participants: address.recipients }]
            : [];
        default:
          return address satisfies never;
      }
    },
  );
  // A queued reply can already be on the server when its quotation disappears.
  // Only check those stale copies, in one batch against the sender/client index.
  const stale = rows.flatMap((row) => {
    const a = addresses[row.index];
    return row.quoteChanged && a?.kind === "topic" && a.replyClientId
      ? [{ row, clientId: a.replyClientId, topicId: row.mergedInto ?? a.topicId }]
      : [];
  });
  if (stale.length) {
    const replyIds = stale.map((item) => item.clientId);
    const sent = await db
      .select({ clientId: m.clientId, topicId: m.topicId })
      .from(m)
      .where(and(eq(m.senderId, d.viewerId), inArray(m.clientId, replyIds)));
    const receipts = new Map(sent.map(({ clientId, topicId }) => [clientId, topicId]));
    for (const { row, clientId, topicId } of stale) {
      if (receipts.get(clientId) === topicId) row.replySent = true;
    }
  }
  return rows;
}

/** A receipt points to a revision, never a copy of its text. Resolve the whole page together.
 * A split, edit, removal or lost membership must remove the link and the excerpt. */
export async function receiptLinks(db: SchoolDb, d: HubDirectory, refs: TopicRow["receipts"]) {
  const rows = refs.length
    ? await db
        .select({
          id: m.id,
          topicId: m.topicId,
          editedAt: m.editedAt,
          body: m.body,
          files: m.files,
          poll: m.poll,
        })
        .from(m)
        .innerJoin(h, eq(m.topicId, h.id))
        .where(
          and(
            visible(d),
            inArray(
              m.id,
              refs.map((r) => r.messageId),
            ),
            eq(m.deleted, false),
            isNull(m.forwardedFrom),
          ),
        )
    : [];
  const byId = new Map(rows.map((row) => [row.id, row]));
  return (topicId: string, sources: TopicRow["receipts"]) =>
    sources.flatMap((ref) => {
      const row = byId.get(ref.messageId);
      if (!row || row.topicId !== topicId || row.editedAt !== ref.editedAt) return [];
      const excerpt = (hubPlain(row.body) || row.poll?.question || row.files[0]?.name || "").slice(
        0,
        160,
      );
      return [{ ...ref, excerpt }];
    });
}

type DecisionTopic = Pick<TopicRow, "id" | "receipts">;

/** One history page per visible topic. Resolve all current and previous receipts
 * together, so five matches cost the same number of queries as one. */
export async function decisionPages(
  db: SchoolDb,
  d: HubDirectory,
  topics: DecisionTopic[],
  before?: number,
) {
  const newest = db
    .select({
      ...getTableColumns(resolution),
      n: sql<number>`row_number() over (partition by ${resolution.topicId} order by ${resolution.id} desc)`.as(
        "n",
      ),
    })
    .from(resolution)
    .innerJoin(h, eq(h.id, resolution.topicId))
    .where(
      and(
        visible(d),
        inArray(
          h.id,
          topics.map((topic) => topic.id),
        ),
        before ? lt(resolution.id, before) : undefined,
      ),
    )
    .as("newest");
  const rows = await db
    .select({
      id: newest.id,
      topicId: newest.topicId,
      summary: newest.summary,
      receipts: newest.receipts,
      resolvedAt: newest.resolvedAt,
      resolvedBy: newest.resolvedBy,
      reopenedAt: newest.reopenedAt,
      reopenedBy: newest.reopenedBy,
    })
    .from(newest)
    .where(lte(newest.n, PAGE + 1))
    .orderBy(desc(newest.id));
  const links = await receiptLinks(
    db,
    d,
    [...topics, ...rows].flatMap((row) => row.receipts),
  );
  return ({ id, receipts }: DecisionTopic) => {
    const page = rows.filter((row) => row.topicId === id);
    return {
      current: links(id, receipts),
      more: page.length > PAGE,
      items: page.slice(0, PAGE).map((row) => ({ ...row, receipts: links(id, row.receipts) })),
    };
  };
}

export async function resolutions(
  db: SchoolDb,
  d: HubDirectory,
  f: { topicId: string; before?: number | undefined },
) {
  const topic = { id: f.topicId, receipts: [] };
  const page = await decisionPages(db, d, [topic], f.before);
  const { items, more } = page(topic);
  return { items, more };
}

export async function history(db: SchoolDb, d: HubDirectory, f: HubHistory) {
  // Resolve an exact message after a split, move or merge, without trusting the old topic ID.
  const [anchor] = f.anchor
    ? await db
        .select({ seq: m.seq, id: h.id })
        .from(m)
        .innerJoin(h, eq(h.id, m.topicId))
        .where(and(eq(m.id, f.anchor), visible(d)))
    : [];
  if (f.anchor && !anchor) missing();
  const requested = anchor?.id ?? f.topicId ?? missing();
  // An old topic ID confers no access at the destination.
  const current = eq(h.id, anchor ? requested : currentTopicId(requested));
  const [summary] = await db
    .select({ topic: h, state: s, unread: countUnread(d) })
    .from(h)
    .leftJoin(s, viewerState(d.viewerId))
    .where(and(current, visible(d)));
  if (!summary) missing();
  const { topic } = summary;
  const id = topic.id;
  const same = eq(m.topicId, id);
  const seq = summary.state?.readSeq ?? 0;
  const [jump] =
    f.day || f.firstUnread
      ? await db
          .select({ seq: m.seq })
          .from(m)
          .where(
            and(
              same,
              f.day
                ? sql`${m.sentAt}::timestamptz >= (${f.day}::date::timestamp at time zone ${d.timeZone})`
                : and(gt(m.seq, seq), ne(m.senderId, d.viewerId), readableMessage(d)),
            ),
          )
          .orderBy(asc(m.seq))
          .limit(1)
      : [];
  const center = anchor?.seq ?? jump?.seq;
  const cursor = f.before ?? f.after;
  const surrounding =
    center && !cursor
      ? await db
          .select({ seq: m.seq })
          .from(m)
          .where(and(same, lt(m.seq, center)))
          .orderBy(desc(m.seq))
          .limit(10)
      : [];
  const start = f.after ? f.after + 1 : cursor ? undefined : (surrounding.at(-1)?.seq ?? center);
  const rows = await db
    .select()
    .from(m)
    .where(
      and(same, start ? gte(m.seq, start) : undefined, f.before ? lt(m.seq, f.before) : undefined),
    )
    .orderBy(start ? asc(m.seq) : desc(m.seq))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  if (!start) page.reverse();
  const pairs = page.map((row) => ({ topic, row }));
  const [messages, related, [first], links] = await Promise.all([
    cards(db, d, pairs),
    topic.related.length
      ? db
          .select({ id: h.id, title: h.title })
          .from(h)
          .where(and(visible(d), inArray(h.id, topic.related)))
      : [],
    db.select({ seq: m.seq }).from(m).where(same).orderBy(asc(m.seq)).limit(1),
    receiptLinks(db, d, topic.receipts),
  ]);
  const view = describe(d, summary, messages.at(-1) ?? null);
  view.related = related;
  const rights = audience(d, topic);
  const typing = typingIn(topic.schoolId, id, d.viewerId, rights.participants);
  return {
    refreshAfter: refreshAfter(d, pairs),
    topic: view,
    receipts: links(id, topic.receipts),
    moveAudiences: moveChannels(d, topic, rights).map((channel) => channel.audience),
    messages,
    focus: center ?? null,
    older: (first?.seq ?? 0) < (messages[0]?.seq ?? 0),
    newer: topic.lastSeq > (messages.at(-1)?.seq ?? topic.lastSeq),
    typing,
  };
}

/** Not muted by the viewer: the conversations that may count or call for them. */
function unmuted(d: HubDirectory) {
  const muted = d.preferences.mutedChannels;
  return and(
    sql`coalesce(${s.muted},false)=false`,
    muted.length
      ? or(isNull(h.channelId), eq(s.following, true), sql`not (${inArray(h.channelId, muted)})`)
      : undefined,
  );
}

/**
 * Whether `person` answered the message `x`: wrote after it in its conversation, or, for one a merge
 * brought in unanswered, after that merge (issue 848). `state` is their hub_state row for it.
 */
export const answered = (person: SQL, x: SQL, state: SQL) =>
  sql`exists(select 1 from ${m} mine where mine.topic_id = ${x}.topic_id
    and mine.sender_id = ${person} and not mine.deleted
    and mine.seq > case when ${x}.seq = any(${state}.kept_seqs) then ${state}.kept_after else ${x}.seq end)`;

/** `x` came after a merge, into a conversation still holding a carried reply `person` hasn't read. */
export const follows = (person: SQL, x: SQL, state: SQL) =>
  sql`${x}.seq > ${state}.kept_after and ${state}.kept_seqs <> '{}' and exists(
    select 1 from ${m} k where k.seq = any(${state}.kept_seqs) and k.topic_id = ${x}.topic_id
      and k.seq > coalesce(${state}.read_seq, 0) and not k.deleted
      and not ${person} = any(k.mentions))`;

/**
 * Needs you (issue 748), one message of each conversation: an unanswered channel mention if there is
 * one, else the newest. A mention or direct message waits, read or
 * not, until the viewer writes after it or says no reply is needed. A reply in a conversation they
 * started waits only until read. Nothing waits in a conversation someone resolved, until it is
 * reopened (issue 753); one that closed by itself still waits. The same visibility and history rules as the inbox. The front page
 * and the teacher Home (issue 766) both show these.
 */
export async function waiting(db: SchoolDb, d: HubDirectory) {
  const me = d.viewerId;
  const mentioned = arrayContains(m.mentions, [me]);
  const unanswered = sql`not ${answered(sql`${me}`, sql`${m}`, sql`${s}`)}`;
  // A split or merge moved this out of, or into, a conversation that isn't theirs.
  const carried = sql<boolean>`coalesce(${m.seq} = any(${s.keptSeqs}), false)`;
  const notDone = gt(m.seq, sql`coalesce(${s.doneSeq},0)`);
  const rows = await db
    .selectDistinctOn([h.id], {
      topic: h,
      topicId: h.id,
      messageId: m.id,
      seq: m.seq,
      authorId: m.senderId,
      sentAt: m.sentAt,
      // A forward has no words of its own; readableMessage has checked that its source can be read.
      body: sql<string>`coalesce((select source.body from ${m} source where source.id = ${m.forwardedFrom}), ${m.body})`,
      doneSeq: sql<number>`coalesce(${s.doneSeq},0)`,
      mentioned: sql<boolean>`${mentioned}`,
    })
    .from(m)
    .innerJoin(h, eq(h.id, m.topicId))
    .leftJoin(s, viewerState(me))
    .where(
      and(
        // Narrow through the indexes before looking at any message.
        sql`${h.id} in (select ${m.topicId} from ${m} where ${mentioned}
          union select ${s.topicId} from ${s} where ${s.personId} = ${me} and ${s.keptSeqs} <> '{}'
          union select ${h.id} from ${h} where ${arrayContains(h.participants, [me])} or ${h.createdBy} = ${me})`,
        visible(d),
        isNull(h.resolvedAt),
        ne(m.senderId, me),
        readableMessage(d),
        or(
          and(notDone, or(mentioned, isNull(h.channelId)), unanswered),
          and(
            // "No reply needed" elsewhere in the conversation never takes a carried reply with it.
            or(
              and(carried, sql`not ${mentioned}`),
              and(
                notDone,
                or(eq(h.createdBy, me), carried, follows(sql`${me}`, sql`${m}`, sql`${s}`)),
              ),
            ),
            gt(m.seq, sql`coalesce(${s.readSeq},0)`),
            unmuted(d),
          ),
        ),
      ),
    )
    // A plain reply must not take the row from a mention still waiting, nor one already read
    // (a merge moves the read marker back) from a carried or a newer one.
    .orderBy(
      h.id,
      desc(sql`${and(isNotNull(h.channelId), mentioned, unanswered)}`),
      desc(sql`${carried} or ${m.seq} > coalesce(${s.keptAfter},0)`),
      desc(m.seq),
    );
  return rows.toSorted((a, b) => b.seq - a.seq);
}

/** The Staff Hub front page: what needs the viewer, and each channel's unread messages. */
export async function front(db: SchoolDb, d: HubDirectory) {
  const [rows, counts] = await Promise.all([
    waiting(db, d),
    db
      .select({ channelId: h.channelId, unread: sql<number>`sum(${countUnread(d)})::int` })
      .from(h)
      .leftJoin(s, viewerState(d.viewerId))
      .where(and(visible(d), unmuted(d), isNotNull(h.channelId), hasUnread(d)))
      .groupBy(h.channelId),
  ]);
  return {
    items: rows.map(({ topic, body, mentioned, ...row }) => {
      const a = audience(d, topic);
      return {
        ...row,
        channelId: topic.channelId,
        title: topic.title,
        participants:
          a.channel && a.participants.length === a.channel.members.length ? [] : a.participants,
        kind: mentioned
          ? ("mention" as const)
          : topic.channelId
            ? ("reply" as const)
            : ("direct" as const),
        excerpt: hubPlain(body).slice(0, 200),
      };
    }),
    channels: counts.flatMap(({ channelId, unread }) => (channelId ? [{ channelId, unread }] : [])),
  };
}

export async function badges(db: SchoolDb, d: HubDirectory) {
  const id = d.viewerId;
  const allowed = and(visible(d), unmuted(d));
  const [[count], [latest], [reminder]] = await Promise.all([
    db
      .select({ unread: sql<number>`count(*)::int` })
      .from(h)
      .leftJoin(s, viewerState(id))
      .where(and(allowed, hasUnread(d))),
    // Start with this viewer's alerts instead of scanning unread messages across the school.
    db
      .select({
        count: sql<number>`count(*) over()::int`,
        seq: m.seq,
        messageId: m.id,
        topicId: h.id,
        kind: alert.kind,
      })
      .from(alert)
      .innerJoin(m, eq(m.id, alert.messageId))
      .innerJoin(h, eq(h.id, m.topicId))
      .leftJoin(s, viewerState(id))
      .where(and(eq(alert.personId, id), allowed, isUnread(d)))
      .orderBy(desc(m.seq))
      .limit(1),
    db
      .select({
        count: sql<number>`count(*) over()::int`,
        at: mark.reminder,
        messageId: m.id,
        topicId: h.id,
      })
      .from(mark)
      .innerJoin(m, eq(m.id, mark.messageId))
      .innerJoin(h, eq(h.id, m.topicId))
      .where(
        and(
          eq(mark.personId, id),
          visible(d),
          readableMessage(d),
          sql`${mark.reminder}<=${stamp()}`,
        ),
      )
      .orderBy(desc(mark.reminder))
      .limit(1),
  ]);
  const newest = latest
    ? { seq: latest.seq, messageId: latest.messageId, topicId: latest.topicId, kind: latest.kind }
    : null;
  return {
    unread: count?.unread ?? 0,
    alerts: latest?.count ?? 0,
    latest: newest,
    reminders: reminder?.count ?? 0,
    reminder: reminder?.at
      ? { at: reminder.at, messageId: reminder.messageId, topicId: reminder.topicId }
      : null,
  };
}
