import { hubTitle } from "@school-os/contract/staff-text";
import { type HubAction, type PersonId } from "@school-os/contract";
import { and, asc, desc, eq, inArray, lt, ne, or, sql } from "drizzle-orm";
import type { SignedIn } from "../access.ts";
import { schoolSchema as t, type SchoolDb } from "../db/index.ts";
import {
  type HubDirectory,
  audience,
  audit,
  conflict,
  deny,
  digest,
  invalid,
  missing,
  ok,
  stamp,
  topicFor,
  visible,
  type MessageRow,
} from "./access.ts";
import { changed, changedChannel } from "./live.ts";
import { editable, pollClosed } from "./read.ts";
import { readThrough } from "./send.ts";

const {
  hubMessage: m,
  hubTopic: h,
  hubMark: mark,
  hubReport: report,
  hubVoter: v,
  hubBallot: b,
} = t;

/** Called with the topic and message locked. A repeated vote cannot create another ballot. */
async function vote(db: SchoolDb, row: MessageRow, personId: PersonId, choices: number[]) {
  const poll = row.poll ?? missing();
  if (pollClosed(row) || !poll.eligible.includes(personId)) deny();
  if (
    new Set(choices).size !== choices.length ||
    choices.some((i) => i >= poll.options.length) ||
    (choices.length > 1 && (poll.mode === "one" || poll.mode === "yesNoMaybe"))
  )
    invalid();
  const [previous] = await db
    .select({ id: b.id, choices: b.choices })
    .from(v)
    .innerJoin(b, eq(v.ballotId, b.id))
    .where(and(eq(v.messageId, row.id), eq(v.personId, personId)));
  const sorted = choices.toSorted((left, right) => left - right);
  if (previous) {
    if (previous.choices.join() === sorted.join()) return;
    if (!poll.changes) conflict();
    await db.update(b).set({ choices: sorted }).where(eq(b.id, previous.id));
  } else {
    if (!choices.length) invalid();
    const ballotId = crypto.randomUUID();
    await db.insert(b).values({ id: ballotId, messageId: row.id, choices: sorted });
    await db.insert(v).values({ personId, messageId: row.id, ballotId });
  }
}

// A proposed title can contain the entire first message. Keep that derived copy in
// step with author edits, and remove it on redaction without changing a renamed topic.
async function reviseTitle(db: SchoolDb, row: MessageRow, replacement: string) {
  await db
    .update(h)
    .set({ title: hubTitle(replacement), titleSource: replacement ? row.id : null })
    .where(and(eq(h.id, row.topicId), eq(h.titleSource, row.id)));
}

async function redact(c: SignedIn, row: MessageRow, reason: string) {
  if (!row.deleted) {
    await c.db.insert(t.hubRevision).values({ messageId: row.id, body: row.body, at: stamp() });
    await c.db.update(m).set({ deleted: true, body: "", pinned: false }).where(eq(m.id, row.id));
    await c.db
      .update(h)
      .set({ lastSenderId: null })
      .where(and(eq(h.id, row.topicId), eq(h.lastSeq, row.seq)));
    await reviseTitle(c.db, row, "");
    await audit(c, "redact", row.id, reason);
  }
}

export async function act(c: SignedIn, d: HubDirectory, messageId: string, a: HubAction) {
  const { db } = c;
  const personId = d.viewerId;
  // Reactions, saves, reminders and votes change only the person's own rows. They keep the
  // topic and message from moving or changing, and colleagues' marks and votes run in parallel.
  const ownOnly =
    a.kind === "react" || a.kind === "save" || a.kind === "remind" || a.kind === "vote";
  const lock = ownOnly ? ("key share" as const) : ("update" as const);
  const [source] = await db.select({ topicId: m.topicId }).from(m).where(eq(m.id, messageId));
  const topic = await topicFor(db, d, source?.topicId ?? missing(), ownOnly ? "key share" : true);
  const [row] = await db
    .select()
    .from(m)
    .where(and(eq(m.id, messageId), eq(m.topicId, topic.id)))
    .for(lock);
  if (!row || row.deleted) missing();
  const [original] = row.forwardedFrom
    ? await db
        .select({ body: m.body })
        .from(m)
        .innerJoin(h, eq(m.topicId, h.id))
        .where(and(eq(m.id, row.forwardedFrom), eq(m.deleted, false), visible(d)))
    : [];
  if (row.forwardedFrom && !original) missing();
  const rights = audience(d, topic);
  const personal = a.kind === "save" || a.kind === "remind";
  if (!personal && a.kind !== "report" && (topic.locked || rights.channel?.archived)) deny();
  const where = eq(m.id, messageId);
  switch (a.kind) {
    case "react":
    case "save":
    case "remind": {
      const [own] = await db
        .select()
        .from(mark)
        .where(and(eq(mark.messageId, messageId), eq(mark.personId, personId)));
      const reactions = new Set(own?.reactions);
      if (a.kind === "react") {
        if (a.active) reactions.add(a.emoji);
        else reactions.delete(a.emoji);
        if (reactions.size > 24) invalid();
      }
      const values =
        a.kind === "save"
          ? { saved: a.saved }
          : a.kind === "remind"
            ? { reminder: a.at }
            : { reactions: [...reactions] };
      await db
        .insert(mark)
        .values({ personId, messageId, ...values })
        .onConflictDoUpdate({ target: [mark.messageId, mark.personId], set: values });
      break;
    }
    case "pin":
      if (!rights.canManage) deny();
      await db.update(m).set({ pinned: a.pinned }).where(where);
      await audit(c, a.pinned ? "pin" : "unpin", messageId);
      break;
    case "edit": {
      if (!editable(d, topic, row) || row.forwardedFrom) deny();
      if (row.editedAt !== a.editedAt) conflict();
      // The edit instant is also the receipt version. Two edits in one tick must differ.
      const at = stamp();
      const editedAt =
        row.editedAt && row.editedAt >= at
          ? new Date(Date.parse(row.editedAt) + 1).toISOString()
          : at;
      await db.insert(t.hubRevision).values({ messageId, body: row.body, at: editedAt });
      await reviseTitle(db, row, a.body);
      await db.update(m).set({ body: a.body, editedAt }).where(where);
      await audit(c, "edit", messageId);
      break;
    }
    case "delete":
      if (!editable(d, topic, row) && !rights.canModerate) deny();
      await redact(c, row, a.reason);
      break;
    case "report": {
      if (personId === row.authorId || personId === row.senderId) deny();
      const existing = await db
        .select({ id: report.id })
        .from(report)
        .where(
          and(
            eq(report.messageId, messageId),
            eq(report.reporter, personId),
            eq(report.reviewed, false),
          ),
        )
        .limit(1);
      if (existing.length) return ok;
      const marks = await db
        .select({ personId: mark.personId, values: mark.reactions })
        .from(mark)
        .where(eq(mark.messageId, messageId));
      const evidence = {
        forwardedText: original?.body ?? null,
        reactions: marks.flatMap((entry) =>
          entry.values.map((emoji) => ({ emoji, personId: entry.personId })),
        ),
      };
      const reportId = crypto.randomUUID();
      await db.insert(report).values({
        id: reportId,
        messageId,
        reporter: personId,
        reportedAt: stamp(),
        reason: a.reason,
        evidence,
      });
      await audit(c, "report", messageId);
      await changed(
        c,
        [personId, ...d.reviewers.filter((id) => id !== row.senderId && id !== row.authorId)],
        { scope: "report", actorId: personId },
      );
      return ok;
    }
    case "vote":
      // A double click must not create two ballots. Other voters are not held up.
      await db.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`vote:${messageId}:${personId}`}, 0))`,
      );
      await vote(db, row, personId, a.choices);
      break;
    case "suggest": {
      const poll = row.poll ?? missing();
      if (
        poll.anonymous ||
        !poll.suggestions ||
        !poll.eligible.includes(personId) ||
        pollClosed(row) ||
        poll.mode === "yesNoMaybe"
      )
        deny();
      if (
        poll.options.length >= 20 ||
        poll.options.some((o) => o.toLowerCase() === a.option.toLowerCase())
      )
        invalid();
      await db
        .update(m)
        .set({ poll: { ...poll, options: [...poll.options, a.option] } })
        .where(where);
      break;
    }
    case "closePoll": {
      const poll = row.poll ?? missing();
      if (row.authorId !== personId && !rights.canModerate) deny();
      // After an anonymous result could have been seen, reopening would expose the next vote by subtraction.
      if (!a.closed && poll.anonymous && pollClosed(row)) deny();
      if (!a.closed && a.closesAt && a.closesAt <= stamp()) invalid();
      await db
        .update(m)
        .set({ closed: a.closed, poll: { ...poll, closesAt: a.closesAt } })
        .where(where);
      await audit(c, a.closed ? "closePoll" : "updateDeadline", messageId);
      break;
    }
    default:
      return a satisfies never;
  }
  // An edit or removal can change a quotation in anyone's draft or outbox: tabs recheck them.
  const structural = a.kind === "edit" || a.kind === "delete";
  const meta = { topicId: topic.id, actorId: personId, structural };
  if (personal) await changed(c, [personId], { ...meta, scope: "personal" });
  else if (topic.channelId)
    await changedChannel(c, topic.channelId, rights.participants, { ...meta, scope: "topic" });
  else await changed(c, rights.participants, { ...meta, scope: "topic" });
  return ok;
}

export async function forward(
  c: SignedIn,
  d: HubDirectory,
  input: { messageIds: string[]; topicId: string; audience: string; clientId: string },
) {
  const { db } = c;
  if (!d.policy.allowForward) deny();
  const target = await topicFor(db, d, input.topicId, true);
  const rights = audience(d, target);
  if (!rights.canReply || rights.token !== input.audience) deny();
  const rows = await db
    .select({ row: m, topic: h })
    .from(m)
    .innerJoin(h, eq(h.id, m.topicId))
    .where(and(inArray(m.id, input.messageIds), visible(d), eq(m.deleted, false)))
    .orderBy(asc(m.seq));
  if (rows.length !== input.messageIds.length) missing();
  const sentAt = stamp();
  const values = rows.map(({ row, topic }, i) => {
    const source = audience(d, topic);
    if (
      !source.channel ||
      topic.id === target.id ||
      topic.locked ||
      source.channel.archived ||
      row.files.length ||
      row.poll ||
      row.forwardedFrom ||
      !row.body ||
      !rights.participants.every((id) => source.participants.includes(id))
    )
      deny();
    return {
      id: digest([input.clientId, d.viewerId, row.id, target.id]),
      clientId: `forward:${input.clientId}:${i}`,
      topicId: target.id,
      senderId: d.viewerId,
      authorId: row.authorId,
      body: "",
      forwardedFrom: row.id,
      sentAt,
    };
  });
  const saved = await db.insert(m).values(values).onConflictDoNothing().returning({ seq: m.seq });
  if (!saved.length) {
    const prior = await db
      .select({ id: m.id })
      .from(m)
      .where(
        inArray(
          m.id,
          values.map((entry) => entry.id),
        ),
      );
    if (prior.length !== values.length) conflict();
    return ok;
  }
  if (saved.length !== rows.length) conflict();
  const lastSeq = Math.max(...saved.map((row) => row.seq));
  await db
    .update(h)
    .set({ lastSeq, lastAt: sentAt, lastSenderId: null })
    .where(eq(h.id, target.id));
  await readThrough(db, target.id, d.viewerId, lastSeq);
  await audit(c, "forward", target.id);
  const meta = { scope: "topic" as const, topicId: target.id, actorId: d.viewerId };
  if (target.channelId) await changedChannel(c, target.channelId, rights.participants, meta);
  else await changed(c, rights.participants, meta);
  return ok;
}

// If several people report the same message, none may review any of its cases.
const independent = (id: PersonId) =>
  and(
    ne(m.senderId, id),
    ne(m.authorId, id),
    sql`not exists(select 1 from ${report} r where r.message_id=${m.id} and r.reporter=${id})`,
  );
type Cursor = { id: string; reportedAt: string; reviewed: boolean };
export async function reports(db: SchoolDb, d: HubDirectory, before?: Cursor) {
  if (!d.canReview) deny();
  const size = 40;
  const rows = await db
    .select({
      id: report.id,
      messageId: report.messageId,
      reportedAt: report.reportedAt,
      held: m.held,
      reviewed: report.reviewed,
    })
    .from(report)
    .innerJoin(m, eq(m.id, report.messageId))
    .where(
      and(
        independent(d.viewerId),
        before
          ? or(
              before.reviewed ? undefined : eq(report.reviewed, true),
              and(
                eq(report.reviewed, before.reviewed),
                or(
                  lt(report.reportedAt, before.reportedAt),
                  and(eq(report.reportedAt, before.reportedAt), lt(report.id, before.id)),
                ),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(asc(report.reviewed), desc(report.reportedAt), desc(report.id))
    .limit(size + 1);
  return { items: rows.slice(0, size), more: rows.length > size };
}
export async function inspect(
  c: SignedIn,
  d: HubDirectory,
  input: {
    messageId: string;
    reportId?: string | undefined;
    reason: string;
    purpose: "review" | "export";
  },
) {
  const exporting = input.purpose === "export";
  if (exporting ? !d.canExport : !d.canReview) deny();
  const [row] = await c.db
    .select({
      authorId: m.authorId,
      sentAt: m.sentAt,
      body: m.body,
      held: m.held,
      files: m.files,
      poll: m.poll,
      evidence: report.evidence,
      concern: report.reason,
    })
    .from(m)
    .innerJoin(report, eq(report.messageId, m.id))
    .where(
      and(
        eq(m.id, input.messageId),
        input.reportId ? eq(report.id, input.reportId) : undefined,
        independent(d.viewerId),
        exporting ? undefined : or(eq(report.reviewed, false), eq(m.held, true)),
      ),
    )
    .orderBy(desc(report.reportedAt))
    .limit(1);
  if (!row) missing();
  const r = t.hubRevision;
  const revisions = await c.db
    .select({ body: r.body, at: r.at })
    .from(r)
    .where(eq(r.messageId, input.messageId))
    .orderBy(asc(r.seq));
  await audit(c, input.purpose, input.messageId, input.reason);
  // No reporter identity, storage capabilities, poll electorate or ballot data.
  return {
    authorId: row.authorId,
    sentAt: row.sentAt,
    body: row.evidence?.forwardedText ?? row.body,
    held: row.held,
    revisions,
    concern: exporting ? null : row.concern,
    files: row.files.map(({ name, caption, type }) => ({ name, caption, type })),
    poll: row.poll ? { question: row.poll.question, options: row.poll.options } : null,
    reactions: row.evidence?.reactions ?? [],
  };
}

export async function review(
  c: SignedIn,
  d: HubDirectory,
  input: { reportId: string; reason: string; decision: "dismiss" | "redact" | "hold" | "release" },
) {
  if (!d.canReview) deny();
  const [found] = await c.db
    .select({ row: m, reviewed: report.reviewed })
    .from(report)
    .innerJoin(m, eq(m.id, report.messageId))
    .where(and(eq(report.id, input.reportId), independent(d.viewerId)))
    .for("update");
  if (!found) missing();
  const { row } = found;
  if (found.reviewed && input.decision !== "release") conflict();
  if (input.decision === "hold" || input.decision === "release") {
    if (!d.canConfigure) deny();
    if (row.held === (input.decision === "hold")) conflict();
    await c.db
      .update(m)
      .set({ held: input.decision === "hold" })
      .where(eq(m.id, row.id));
  } else {
    if (input.decision === "redact") {
      if (!d.canRedact) deny();
      await redact(c, row, input.reason);
    }
    await c.db.update(report).set({ reviewed: true }).where(eq(report.id, input.reportId));
  }
  await audit(c, `review.${input.decision}`, input.reportId, input.reason);
  const notify = [...d.reviewers];
  if (input.decision === "redact") {
    const [topic] = await c.db
      .select({ channel: h.channelId, participants: h.participants })
      .from(h)
      .where(eq(h.id, row.topicId));
    if (topic)
      notify.push(
        ...(topic.channel ? (d.channelMembers.get(topic.channel) ?? []) : topic.participants),
      );
  }
  // A redaction changes the conversation for everyone who can read it.
  const structural = input.decision === "redact";
  await changed(c, notify, { scope: "report", actorId: d.viewerId, structural });
  return ok;
}
