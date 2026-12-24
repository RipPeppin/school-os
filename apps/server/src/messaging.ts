// Messages (loop 3 of the pilot, issue 131), served from PostgreSQL. The rules are
// docs/privacy.md's.
import { ORPCError } from "@orpc/server";
import {
  type MessageCursor,
  type MessageFilter,
  holds,
  mayManageGroups,
  runsGroup,
  type Person,
  type PersonId,
  type SectionId,
  type ThreadWithPeople,
} from "@school-os/contract";
import { and, asc, desc, eq, getTableColumns, inArray, lt, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  authed,
  can,
  childrenAmong,
  inConversation,
  mustExist,
  type SignedIn,
  type Viewer,
} from "./access.ts";
import * as audit from "./audit.ts";
import { visibleGroups } from "./groups.ts";
import { schoolNow as stamp } from "./clock.ts";
import { peopleById, sectionsWhere, toPerson } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { noticeText, threadPath } from "./notice-text.ts";

import { containsText, excerpt, rankName, type Ranked, type SearchTerms } from "./search-query.ts";

const os = authed;
/** Home uses the original bounded list. The inbox and conversation use keyset pages. */
const THREAD_LIMIT = 100;
const MESSAGE_LIMIT = 200;
const PAGE_SIZE = 50;
type PersonRow = typeof t.person.$inferSelect;

/** Unread when someone else wrote since the person last opened it, or they marked it unread. */
function isUnread(
  messages: { authorId: string; sentAt: string }[],
  readAt: string | undefined,
  personId: string,
) {
  const last = messages.at(-1);
  if (!last) return false;
  return readAt === undefined ? last.authorId !== personId : readAt < last.sentAt;
}

function aboutOf(
  { givenName, familyName, arabicName }: Person,
  participants: { personId: PersonId }[],
  guardians: Set<PersonId>,
) {
  return {
    givenName,
    familyName,
    ...(arabicName && { arabicName }),
    guardianIds: participants.flatMap((p) => (guardians.has(p.personId) ? [p.personId] : [])),
  };
}

/** The conversations a person may read. Join `messageThread`. */
const mayRead = (personId: PersonId) =>
  and(eq(t.threadParticipant.personId, personId), inConversation);

/** Threads as `personId` sees them, in the order of `ids`. */
async function threadViews(
  db: SchoolDb,
  ids: string[],
  personId: string,
  limit = MESSAGE_LIMIT,
  before?: MessageCursor,
  anchor?: string,
): Promise<ThreadWithPeople[]> {
  if (ids.length === 0) return [];
  const newest = db
    .select({
      ...getTableColumns(t.message),
      n: sql<number>`row_number() over (partition by ${t.message.threadId} order by ${t.message.sentAt} desc, ${t.message.id} desc)`.as(
        "n",
      ),
    })
    .from(t.message)
    .where(
      and(
        inArray(t.message.threadId, ids),
        // The anchor is an ID, never a time or search term in the URL. It can only
        // position the conversation the caller has already been admitted to.
        anchor
          ? sql`(${t.message.sentAt},${t.message.id}) <=
          (select a.sent_at,a.id from ${t.message} a where a.id=${anchor} and a.thread_id=${ids[0]})`
          : undefined,
        before
          ? sql`(${t.message.sentAt},${t.message.id}) < (${before.sentAt},${before.id})`
          : undefined,
      ),
    )
    .as("newest");
  // Oversight supplies a transaction. Its three reads share one PostgreSQL client.
  const threads = await db.select().from(t.messageThread).where(inArray(t.messageThread.id, ids));
  const participants = await db
    .select({
      ...getTableColumns(t.threadParticipant),
      current: inConversation,
    })
    .from(t.threadParticipant)
    .innerJoin(t.messageThread, eq(t.messageThread.id, t.threadParticipant.threadId))
    .where(inArray(t.threadParticipant.threadId, ids))
    .orderBy(asc(t.threadParticipant.position));
  const messages = await db
    .select()
    .from(newest)
    .where(lte(newest.n, limit + 1))
    .orderBy(asc(newest.sentAt), asc(newest.id));
  const studentIds = threads.flatMap((th) => th.studentId ?? []);
  const own = await childrenAmong(
    db,
    [...new Set(participants.map((p) => p.personId))],
    studentIds,
  );
  const people = await peopleById(db, [
    ...new Set([...participants.map((p) => p.personId), ...studentIds]),
  ]);
  const sectionIds = threads.flatMap((th) => th.sectionId ?? []);
  const sections = sectionIds.length
    ? await db.select().from(t.section).where(inArray(t.section.id, sectionIds))
    : [];
  return ids.map((id) => {
    const {
      studentId,
      sectionId,
      otherStudentIds: _,
      ...th
    } = mustExist(threads.find((x) => x.id === id));
    const ps = participants.filter((p) => p.threadId === id);
    const loaded = messages.filter((m) => m.threadId === id);
    const ms = loaded
      .slice(-limit)
      .map((m) => ({ id: m.id, authorId: m.authorId, body: m.body, sentAt: m.sentAt }));
    const mine = ps.find((p) => p.personId === personId);
    const student = studentId && people.get(studentId);
    // Only guardians who are in the thread, so it names no one the viewer can't already see.
    const guardians = new Set(own.flatMap((o) => (o.studentId === studentId ? [o.staffId] : [])));
    const sectionName = sections.find((s) => s.id === sectionId)?.courseName;
    return {
      ...th,
      ...(studentId && { studentId }),
      ...(sectionId && { sectionId }),
      participantIds: ps.flatMap((p) => (p.current ? [p.personId] : [])),
      participants: ps.flatMap((p) => {
        const row = people.get(p.personId);
        return row ? [toPerson(row)] : [];
      }),
      messages: ms,
      ...(loaded.length > limit && { hasOlder: true }),
      readAt: Object.fromEntries(
        // Null: never opened. "": marked unread, which only `unread` tells, and only to that person.
        ps.flatMap((p) => (p.readAt ? [[p.personId, p.readAt]] : [])),
      ),
      ...(sectionName && { sectionName }),
      ...(student && { about: aboutOf(toPerson(student), ps, guardians) }),
      unread: isUnread(ms, mine?.readAt ?? undefined, personId),
      starred: mine?.starred ?? false,
      archived: mine?.archived ?? false,
    };
  });
}

/** Someone else's thread answers NOT_FOUND, the same as a missing one, so IDs reveal nothing. */
async function ownThread(context: SignedIn, threadId: string) {
  const [row] = await context.db
    .select({ id: t.messageThread.id })
    .from(t.threadParticipant)
    .innerJoin(t.messageThread, eq(t.messageThread.id, t.threadParticipant.threadId))
    .where(and(eq(t.messageThread.id, threadId), mayRead(context.viewer.id)));
  if (!row) throw new ORPCError("NOT_FOUND");
}

export type Writer = Pick<SchoolDb, "insert" | "update" | "select">;

/**
 * A message id that sorts after earlier ones in its thread (the time in milliseconds, never repeated
 * by this server) and never collides when two people send at once (random characters).
 */
let lastMs = 0;
function messageId(threadId: string) {
  lastMs = Math.max(Date.now(), lastMs + 1);
  return `${threadId}-${lastMs.toString(36).padStart(9, "0")}-${crypto.randomUUID().slice(0, 8)}`;
}

/**
 * Adds a message inside the caller's transaction; it brings the thread back to everyone's inbox.
 * Returns the notice to send once the transaction commits.
 */
async function addMessage(
  tx: Writer,
  threadId: string,
  author: PersonRow,
  body: string,
  sentAt: string,
) {
  await tx
    .insert(t.message)
    .values({ id: messageId(threadId), threadId, authorId: author.id, body, sentAt });
  await tx
    .update(t.threadParticipant)
    .set({ archived: false })
    .where(eq(t.threadParticipant.threadId, threadId));
  await tx
    .update(t.threadParticipant)
    .set({ readAt: sentAt })
    .where(
      and(eq(t.threadParticipant.threadId, threadId), eq(t.threadParticipant.personId, author.id)),
    );
  const others = await tx
    .select({ id: t.threadParticipant.personId })
    .from(t.threadParticipant)
    .innerJoin(t.messageThread, eq(t.messageThread.id, t.threadParticipant.threadId))
    .where(
      and(
        eq(t.threadParticipant.threadId, threadId),
        ne(t.threadParticipant.personId, author.id),
        inConversation,
      ),
    );
  // The notice says who wrote, not what: the message stays behind sign-in.
  return {
    ...noticeText.newMessage(author),
    path: threadPath(threadId),
    people: others.map((p) => p.id),
  };
}

/**
 * Starts conversations from one author, each with its first message, in three inserts however many
 * there are (issue 529). Returns each thread's ID and the notice to send once the transaction commits.
 */
export async function startThreads(
  tx: Writer,
  author: PersonRow,
  sentAt: string,
  threads: {
    schoolId: string;
    subject: string;
    studentId?: PersonId | undefined;
    /** Brothers and sisters it is also about. Everyone in `to` must be a guardian of each. */
    otherStudentIds?: PersonId[];
    sectionId?: SectionId | undefined;
    to: PersonId[];
    body: string;
  }[],
) {
  if (threads.length === 0) return [];
  const rows = threads.map((th) => ({
    ...th,
    id: `thread-${crypto.randomUUID()}`,
    // A teacher who writes to their own child's class is in it once, and isn't told.
    to: th.to.filter((id) => id !== author.id),
  }));
  await tx.insert(t.messageThread).values(
    rows.map(({ id, schoolId, subject, studentId, otherStudentIds, sectionId }) => ({
      id,
      schoolId,
      subject,
      studentId,
      otherStudentIds,
      sectionId,
    })),
  );
  await tx.insert(t.threadParticipant).values(
    rows.flatMap((r) =>
      [author.id, ...r.to].map((personId, position) => ({
        threadId: r.id,
        personId,
        position,
        // The author has read their own message.
        readAt: position === 0 ? sentAt : null,
      })),
    ),
  );
  await tx.insert(t.message).values(
    rows.map((r) => ({
      id: messageId(r.id),
      threadId: r.id,
      authorId: author.id,
      body: r.body,
      sentAt,
    })),
  );
  // The notice says who wrote, not what: the message stays behind sign-in.
  return rows.map((r) => ({
    id: r.id,
    notice: { ...noticeText.newMessage(author), path: threadPath(r.id), people: r.to },
  }));
}

/**
 * Each student's homes, one family each, with only that student's own guardians in it: a parent who
 * joined the family for a brother or sister isn't one (issue 972).
 */
export async function familiesOf(db: Pick<SchoolDb, "select">, studentIds: PersonId[]) {
  if (studentIds.length === 0) return [];
  const child = alias(t.familyMember, "child");
  const members = await db
    .select({
      id: child.familyId,
      studentId: child.personId,
      guardianId: t.familyMember.personId,
    })
    .from(child)
    .innerJoin(
      t.familyMember,
      and(eq(t.familyMember.familyId, child.familyId), eq(t.familyMember.kind, "guardian")),
    )
    .innerJoin(t.person, eq(t.person.id, t.familyMember.personId))
    .where(
      and(
        eq(child.kind, "student"),
        inArray(child.personId, studentIds),
        // A guardian who left the school is no longer written to or told (issue 537).
        eq(t.person.disabled, false),
      ),
    )
    .orderBy(asc(child.familyId), asc(child.personId), asc(t.familyMember.personId));
  const own = await childrenAmong(db, [...new Set(members.map((m) => m.guardianId))], studentIds);
  const homes = new Map<string, { id: string; studentId: PersonId; guardianIds: PersonId[] }>();
  for (const { id, studentId, guardianId } of members) {
    if (!own.some((o) => o.staffId === guardianId && o.studentId === studentId)) continue;
    const key = `${id} ${studentId}`;
    const home = homes.get(key) ?? { id, studentId, guardianIds: [] };
    home.guardianIds.push(guardianId);
    homes.set(key, home);
  }
  return [...homes.values()];
}

/**
 * Classes a person may write about: a teacher their own, and staff those their roles cover.
 * Parents and students reply only. Families are reached through their child.
 */
export async function recipients(db: SchoolDb, person: Viewer, today: string, only?: SectionId[]) {
  if (!can.writeFirst(person)) return [];
  // A student who left is off a teacher's list (issue 947); those whose role starts conversations
  // still reach the family, about records or a refund (issue 925).
  const [all, here] = await Promise.all([
    sectionsWhere(db, only, today, true),
    sectionsWhere(db, only, today),
  ]);
  const sections = here
    .map((s) =>
      holds(person, "startConversations", s.id) ? (all.find((a) => a.id === s.id) ?? s) : s,
    )
    .filter((s) => can.messageClass(person, s));
  const studentIds = [...new Set(sections.flatMap((s) => s.studentIds))];
  const families = await familiesOf(db, studentIds);
  const people = await peopleById(db, [...studentIds, ...families.flatMap((f) => f.guardianIds)]);
  const guardiansOf = (studentId: PersonId) =>
    families
      .filter((f) => f.studentId === studentId)
      .flatMap((f) => f.guardianIds)
      .flatMap((id) => people.get(id) ?? [])
      .map(toPerson);
  return sections.map((s) => ({
    section: { id: s.id, courseName: s.courseName },
    students: s.studentIds
      .flatMap((id) => people.get(id) ?? [])
      .map((student) => ({ student: toPerson(student), guardians: guardiansOf(student.id) }))
      .filter((r) => r.guardians.length > 0)
      .sort((a, b) => a.student.familyName.localeCompare(b.student.familyName)),
  }));
}

/**
 * A group's families, for the person who runs it or manages groups, and only when they may already
 * write to every one of them (`recipients`): naming a group never widens who may be written to.
 */
async function groupRecipients(context: SignedIn, groupId: string) {
  const { db, viewer, today } = context;
  const [group] = (await visibleGroups(context, eq(t.studentGroup.id, groupId))).visible;
  if (!group) throw new ORPCError("NOT_FOUND");
  if (!runsGroup(viewer.id, group) && !mayManageGroups(viewer)) return [];
  const reachable = new Map(
    (await recipients(db, viewer, today)).flatMap((r) => r.students.map((s) => [s.student.id, s])),
  );
  const members = new Set((await familiesOf(db, group.studentIds)).map((f) => f.studentId));
  if (![...members].every((id) => reachable.has(id))) return [];
  return [...members]
    .flatMap((id) => reachable.get(id) ?? [])
    .sort((a, b) => a.student.familyName.localeCompare(b.student.familyName));
}

/** The viewer's conversations, newest first (messaging.threads, home.teacher). */
export async function threadsOf(context: SignedIn) {
  const { db } = context;
  const me = context.viewer;
  const rows = await db
    .select({ id: t.threadParticipant.threadId, last: sql<string>`max(${t.message.sentAt})` })
    .from(t.threadParticipant)
    .innerJoin(t.messageThread, eq(t.messageThread.id, t.threadParticipant.threadId))
    .innerJoin(t.message, eq(t.message.threadId, t.threadParticipant.threadId))
    .where(mayRead(context.viewer.id))
    .groupBy(t.threadParticipant.threadId)
    .orderBy(sql`max(${t.message.sentAt}) desc`, asc(t.threadParticipant.threadId))
    .limit(THREAD_LIMIT);
  return threadViews(
    db,
    rows.map((r) => r.id),
    me.id,
  );
}

/** Choose the current member's folder, class and search results before paging. The
 * newest message determines unread state. A match or a sent reply can be years older. */
async function householdInbox(
  context: SignedIn,
  { before, phrase, folder = "inbox", sectionId }: MessageFilter,
) {
  const { threadParticipant: p, message: m, messageThread: th, person, section } = t;
  const { db, viewer } = context;
  const member = mayRead(context.viewer.id);
  const last = eq(
    m.id,
    sql`(select recent.id from ${m} recent where recent.thread_id=${p.threadId}
    order by recent.sent_at desc,recent.id desc limit 1)`,
  );
  const unread = sql`case when ${p.readAt} is null then ${m.authorId}<>${viewer.id} else ${p.readAt}<${m.sentAt} end`;
  const inFolder = {
    inbox: eq(p.archived, false),
    unread: and(eq(p.archived, false), unread),
    archived: eq(p.archived, true),
    starred: eq(p.starred, true),
    sent: sql`exists(select 1 from ${m} sent where sent.thread_id=${p.threadId} and sent.author_id=${viewer.id})`,
  }[folder];
  const contains = phrase
    ? sql`(position(lower(${phrase}) in lower(${th.subject}))>0
    or exists(select 1 from ${m} entry where entry.thread_id=${p.threadId} and position(lower(${phrase}) in lower(entry.body))>0)
    or exists(select 1 from ${p} member join ${person} family on family.id=member.person_id
      where member.thread_id=${p.threadId} and position(lower(${phrase}) in
      lower(concat_ws(' ',family.given_name,family.family_name,family.arabic_name)))>0))`
    : undefined;
  // An ID is only a position. Starred items precede the rest, even across timestamp ties.
  const cursor = before
    ? sql`(${p.starred},${m.sentAt},${p.threadId}) <
    (${before.starred ?? false}::boolean,${before.sentAt},${before.id})`
    : undefined;
  const [rows, counts, classes] = await Promise.all([
    db
      .select({
        cursor: { id: p.threadId, sentAt: m.sentAt, starred: p.starred },
        messageCount: sql<number>`(select count(*)::int from ${m} totals where totals.thread_id=${p.threadId})`,
      })
      .from(p)
      .innerJoin(m, last)
      .innerJoin(th, eq(th.id, p.threadId))
      .where(
        and(
          member,
          inFolder,
          sectionId ? eq(th.sectionId, sectionId) : undefined,
          contains,
          cursor,
        ),
      )
      .orderBy(desc(p.starred), desc(m.sentAt), desc(p.threadId))
      .limit(PAGE_SIZE + 1),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(p)
      .innerJoin(m, last)
      .innerJoin(th, eq(th.id, p.threadId))
      .where(and(member, eq(p.archived, false), unread)),
    db
      .select({ id: section.id, name: section.courseName })
      .from(p)
      .innerJoin(th, eq(th.id, p.threadId))
      .innerJoin(section, eq(section.id, th.sectionId))
      .where(member)
      .groupBy(section.id)
      .orderBy(asc(section.courseName), asc(section.id)),
  ]);
  const page = rows.slice(0, PAGE_SIZE);
  const items = await threadViews(
    db,
    page.map((row) => row.cursor.id),
    viewer.id,
    1,
  );
  return {
    items: items.map((item, i) => ({ ...item, messageCount: mustExist(page[i]).messageCount })),
    classes,
    next: rows.length > PAGE_SIZE ? (page.at(-1)?.cursor ?? null) : null,
    unread: counts[0]?.total ?? 0,
  };
}

export const messaging = {
  inbox: os.messaging.inbox.handler(({ context, input }) => householdInbox(context, input)),
  history: os.messaging.history.handler(async ({ context, input }) => {
    const { db, viewer } = context;
    await ownThread(context, input.threadId);
    const thread = mustExist(
      (
        await threadViews(db, [input.threadId], viewer.id, PAGE_SIZE, input.before, input.anchor)
      )[0],
    );
    if (input.anchor && thread.messages.at(-1)?.id !== input.anchor)
      throw new ORPCError("NOT_FOUND");
    return thread;
  }),
  threads: os.messaging.threads.handler(({ context }) => threadsOf(context)),
  recipients: os.messaging.recipients.handler(async ({ context }) =>
    recipients(context.db, context.viewer, context.today),
  ),
  groupRecipients: os.messaging.groupRecipients.handler(({ context, input }) =>
    groupRecipients(context, input.groupId),
  ),
  start: os.messaging.start.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const me = context.viewer;
    const students = input.groupId
      ? await groupRecipients(context, input.groupId)
      : (await recipients(db, me, context.today)).find((r) => r.section.id === input.sectionId)
          ?.students;
    const allowed = new Set(students?.map((s) => s.student.id));
    if (!input.studentIds.every((id) => allowed.has(id))) throw new ORPCError("FORBIDDEN");
    // One conversation per family, so families never see each other. A child with two homes has two.
    // Brothers and sisters share one, named for the first, only if their guardians are the same: then
    // everyone in it may see every child it is about (issue 972).
    const homes = await familiesOf(db, input.studentIds);
    const together = (a: (typeof homes)[number]) =>
      homes.filter((b) => a.id === b.id && a.guardianIds.join() === b.guardianIds.join());
    const sentAt = await stamp(db);
    // Every conversation or none: a failure halfway leaves no family without its thread.
    const started = await db.transaction((tx) =>
      startThreads(
        tx,
        me,
        sentAt,
        homes
          .filter((home) => together(home)[0] === home)
          .map((home) => ({
            schoolId,
            subject: input.subject,
            studentId: home.studentId,
            otherStudentIds: together(home)
              .slice(1)
              .map((h) => h.studentId),
            sectionId: input.sectionId,
            to: home.guardianIds,
            body: input.body,
          })),
      ),
    );
    // oxlint-disable-next-line no-await-in-loop -- notify only collects the notice in memory
    for (const { notice } of started) await context.notify?.(notice);
    return threadViews(
      db,
      started.map((s) => s.id),
      me.id,
    );
  }),
  send: os.messaging.send.handler(async ({ context, input }) => {
    const me = context.viewer;
    const { db } = context;
    await ownThread(context, input.threadId);
    const sentAt = await stamp(db);
    const notice = await db.transaction((tx) =>
      addMessage(tx, input.threadId, me, input.body, sentAt),
    );
    await context.notify?.(notice);
    return mustExist((await threadViews(db, [input.threadId], me.id))[0]);
  }),
  update: os.messaging.update.handler(async ({ context, input }) => {
    const { db } = context;
    const me = context.viewer;
    await ownThread(context, input.threadId);
    const [last] = await db
      .select({ sentAt: t.message.sentAt })
      .from(t.message)
      .where(eq(t.message.threadId, input.threadId))
      .orderBy(desc(t.message.sentAt))
      .limit(1);
    const changes = {
      ...(input.unread !== undefined && { readAt: input.unread ? "" : (last?.sentAt ?? "") }),
      ...(input.starred !== undefined && { starred: input.starred }),
      ...(input.archived !== undefined && { archived: input.archived }),
    };
    if (Object.keys(changes).length > 0)
      await db
        .update(t.threadParticipant)
        .set(changes)
        .where(
          and(
            eq(t.threadParticipant.threadId, input.threadId),
            eq(t.threadParticipant.personId, me.id),
          ),
        );
    return mustExist((await threadViews(db, [input.threadId], me.id))[0]);
  }),
  oversee: os.messaging.oversee.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const me = context.viewer;
    can.overseeThreads(me);
    const [thread] = await db
      .select()
      .from(t.messageThread)
      .where(eq(t.messageThread.id, input.threadId));
    if (!thread) throw new ORPCError("NOT_FOUND");
    // The entry commits with the read, so no one sees a thread without it being logged.
    return audit.change(db, async (tx) => ({
      result: mustExist((await threadViews(tx, [thread.id], me.id, PAGE_SIZE, input.before))[0]),
      audit: {
        schoolId,
        actorId: me.id,
        subjectId: thread.id,
        action: "thread.opened",
        reason: input.reason,
      },
    }));
  }),
};

/** Same participant check as history, including archived conversations. Household times are school-local. */
export async function searchHousehold(context: SignedIn, q: SearchTerms): Promise<Ranked[]> {
  const { message: m, messageThread: thread, threadParticipant: member, person: p } = t;
  const { text, from, before } = q;
  const rows = await context.db
    .select({ id: m.id, body: m.body, subject: thread.subject, threadId: m.threadId })
    .from(member)
    .innerJoin(thread, eq(member.threadId, thread.id))
    .innerJoin(m, eq(m.threadId, thread.id))
    .innerJoin(p, eq(p.id, m.authorId))
    .where(
      and(
        mayRead(context.viewer.id),
        q.only &&
          inArray(
            m.id,
            q.only.filter((r) => r.kind === "thread").map((r) => r.id),
          ),
        before ? lt(m.sentAt, before) : undefined,
        from
          ? containsText(
              sql`${p.givenName} || ' ' || ${p.familyName} || ' ' || coalesce(${p.arabicName},'')`,
              from,
            )
          : undefined,
        text ? or(containsText(m.body, text), containsText(thread.subject, text)) : undefined,
      ),
    )
    .orderBy(desc(m.sentAt), desc(m.id))
    .limit(40);
  return rows.map(({ id, threadId, subject, body }) => ({
    score: rankName(text, subject, body),
    hit: {
      kind: "thread",
      id,
      title: subject,
      detail: excerpt(body, text),
      href: threadPath(threadId) + "&message=" + encodeURIComponent(id),
    },
  }));
}
