// `pnpm db:seed`: loads the generated fake school into its own database and registers it in the
// control database for the host "localhost". Fake data only; it wipes that school's database first.
import { type PersonId, SectionId, SURVEY_MIN_GROUP } from "@school-os/contract";
import { DEMO, generateDataset, type Dataset } from "@school-os/fake-data";
import { sql } from "drizzle-orm";
import { config } from "../config.ts";
import {
  closeAll,
  CONTROL_DATABASE_URL,
  controlDb,
  controlSchema,
  schoolDb,
  type SchoolDb,
} from "./index.ts";
import { ensureDatabase, migrateControl, migrateSchool } from "./migrate.ts";
import { addStarterRoles } from "../staff-roles.ts";
import * as t from "./school-schema.ts";
import { digest } from "../staff-hub/access.ts";

const fakeSchoolUrl = () => {
  const url = new URL(CONTROL_DATABASE_URL);
  url.pathname = "/school_os_fake";
  return url.toString();
};

/** Loads Staff Hub's channels and conversations as sends, reads and votes would have left them. */
async function loadStaffHub(db: SchoolDb, schoolId: string, hub: Dataset["staffHub"]) {
  await db.insert(t.hubChannel).values(
    hub.channels.map(({ id, name, kind, owner, members, purpose }) => ({
      id,
      schoolId,
      name,
      kind,
      owner,
      settings: {
        purpose,
        history: "year" as const,
        since: null,
        start: "members" as const,
        reply: "members" as const,
        archived: false,
        idleDays: 0,
      },
      joined: Object.fromEntries(members.map((person) => [person, 0])),
    })),
  );
  const members = new Map(hub.channels.map((c) => [c.id, c.members]));
  // Topics and messages in the order they were written: that order is the inbox's.
  const topics = hub.topics.toSorted((a, b) =>
    a.messages[0].sentAt.localeCompare(b.messages[0].sentAt),
  );
  for (const topic of topics) {
    const [first] = topic.messages;
    await db.insert(t.hubTopic).values({
      id: topic.id,
      schoolId,
      channelId: topic.channelId,
      participants: topic.participants,
      directKey: topic.channelId ? null : digest(topic.participants),
      title: topic.title,
      createdAt: first.sentAt,
      lastAt: first.sentAt,
      createdBy: first.authorId,
      pinned: topic.pinned ?? false,
      resolvedAt: topic.resolved?.at,
      resolvedBy: topic.resolved?.by,
      summary: topic.resolved?.summary,
    });
  }
  const messages = topics
    .flatMap((topic) => topic.messages.map((message) => ({ topic, message })))
    .toSorted((a, b) => a.message.sentAt.localeCompare(b.message.sentAt));
  const seqs = new Map<string, number>();
  for (const { topic, message } of messages) {
    const { reactions, poll, ...sent } = message;
    const voters = topic.channelId ? (members.get(topic.channelId) ?? []) : topic.participants;
    const [row] = await db
      .insert(t.hubMessage)
      .values({
        ...sent,
        topicId: topic.id,
        senderId: message.authorId,
        clientId: message.id,
        poll: poll && {
          question: poll.question,
          mode: "one" as const,
          options: poll.options.map(([option]) => option),
          anonymous: false,
          changes: true,
          suggestions: false,
          results: "immediate" as const,
          eligible: voters,
          closesAt: null,
          minimum: SURVEY_MIN_GROUP,
        },
      })
      .returning({ seq: t.hubMessage.seq });
    if (!row) continue;
    seqs.set(message.id, row.seq);
    await db
      .update(t.hubTopic)
      .set({ lastSeq: row.seq, lastAt: message.sentAt, lastSenderId: message.authorId })
      .where(sql`${t.hubTopic.id} = ${topic.id}`);
    const marks = new Map<PersonId, string[]>();
    for (const [emoji, people] of Object.entries(reactions ?? {}))
      for (const personId of people) marks.set(personId, [...(marks.get(personId) ?? []), emoji]);
    if (marks.size > 0)
      await db.insert(t.hubMark).values(
        [...marks].map(([personId, emoji]) => ({
          messageId: message.id,
          personId,
          reactions: emoji,
        })),
      );
    for (const [choice, [, people]] of (poll?.options ?? []).entries())
      for (const personId of people) {
        const ballotId = `${message.id}-${personId}`;
        await db
          .insert(t.hubBallot)
          .values({ id: ballotId, messageId: message.id, choices: [choice] });
        await db.insert(t.hubVoter).values({ messageId: message.id, personId, ballotId });
      }
  }
  const states = topics.flatMap((topic) => {
    const readers =
      topic.readers ??
      (topic.channelId ? (members.get(topic.channelId) ?? []) : topic.participants);
    return readers.flatMap((personId) => {
      const read = topic.messages.at(-1 - (topic.unread[personId] ?? 0));
      const readSeq = read && seqs.get(read.id);
      return readSeq ? [{ personId, topicId: topic.id, readSeq }] : [];
    });
  });
  await db.insert(t.hubState).values(states);
  const alerts = topics.flatMap((topic) =>
    (topic.alerts ?? []).map(([personId, kind]) => ({
      personId,
      kind,
      messageId: (topic.messages.at(-1) ?? topic.messages[0]).id,
    })),
  );
  if (alerts.length > 0) await db.insert(t.hubAlert).values(alerts);
}

/** Give another copy of the generated fixture its own school, leaving record IDs local to its DB. */
function setSchoolId(value: unknown, schoolId: string) {
  if (!value || typeof value !== "object") return;
  if ("schoolId" in value && typeof value.schoolId === "string") value.schoolId = schoolId;
  for (const child of Object.values(value)) setSchoolId(child, schoolId);
}

export async function seed({
  hostname = config.SEED_HOSTNAME ?? "localhost",
  databaseUrl = config.SEED_DATABASE_URL ?? fakeSchoolUrl(),
  schoolId: fixtureSchoolId,
}: { hostname?: string; databaseUrl?: string; schoolId?: string } = {}) {
  // The same default seed as the fake client, so IDs match in the browser and on the server.
  const generated = generateDataset();
  const data = fixtureSchoolId === undefined ? generated : structuredClone(generated);
  if (fixtureSchoolId !== undefined) {
    setSchoolId(data, fixtureSchoolId);
    data.school.id = fixtureSchoolId;
  }
  await migrateControl();
  await ensureDatabase(databaseUrl);
  await controlDb
    .insert(controlSchema.school)
    .values({ id: data.school.id, hostname, databaseUrl })
    .onConflictDoUpdate({ target: controlSchema.school.id, set: { hostname, databaseUrl } });
  await migrateSchool(databaseUrl);

  const { gradingPeriods, print, ...school } = data.school;
  await schoolDb(databaseUrl).transaction(async (tx) => {
    await tx.execute(
      sql`truncate standard, standard_set, file_text, lunch_order, lunch_option, lunch_week, lunch_settings, staff_link_pin, staff_link, incident, student_group, webhook_delivery, webhook_endpoint, alert, project, conference_slot, quiz_score, quiz_attempt, quiz, discussion_reply, discussion, rubric_picks, rubric, unit, syllabus, submission, result, line_item, category, calendar_feed, message, thread_participant, message_thread, no_school_contact, announcement, calendar_event, deleted_calendar_event, dev_viewer,cover_grant, section_member, section, guardianship, family_member, family, role_grant, staff_role, person, grading_period, memo_week, school cascade`,
    );
    await tx.insert(t.school).values({ ...school, printSettings: print });
    await tx
      .insert(t.gradingPeriod)
      .values(gradingPeriods.map((p) => ({ ...p, schoolId: school.id })));
    await tx.insert(t.person).values(data.people);
    await addStarterRoles(tx, school.id);
    const { staffGroup } = data.staffHub;
    await tx.insert(t.staffGroup).values({
      id: staffGroup.id,
      schoolId: school.id,
      name: staffGroup.name,
      members: { kind: "gradeTeachers", gradeLevels: staffGroup.gradeLevels },
      roles: [],
    });
    await loadStaffHub(tx, school.id, data.staffHub);
    await tx.insert(t.roleGrant).values(
      data.people.flatMap((p) =>
        p.access.map((a) => ({
          roleId: a.roleId,
          personId: p.id,
          scope: a.sectionIds
            ? { kind: "classes" as const, sectionIds: a.sectionIds }
            : { kind: "school" as const },
        })),
      ),
    );
    await tx
      .insert(t.family)
      .values(data.families.map(({ id, schoolId, name }) => ({ id, schoolId, name })));
    await tx.insert(t.familyMember).values(
      data.families.flatMap((f) => [
        ...f.guardianIds.map((personId) => ({
          familyId: f.id,
          personId,
          kind: "guardian" as const,
        })),
        ...f.studentIds.map((personId) => ({
          familyId: f.id,
          personId,
          kind: "student" as const,
        })),
      ]),
    );
    await tx.insert(t.guardianship).values(data.guardianships);
    await tx
      .insert(t.section)
      .values(data.sections.map(({ teacherIds: _t, studentIds: _s, ...s }) => s));
    await tx.insert(t.sectionMember).values(
      data.sections.flatMap((s) => [
        ...s.teacherIds.map((personId) => ({
          sectionId: s.id,
          personId,
          kind: "teacher" as const,
        })),
        ...s.studentIds.map((personId) => {
          const e = data.enrolments.find((x) => x.sectionId === s.id && x.studentId === personId);
          return {
            sectionId: s.id,
            personId,
            kind: "student" as const,
            startsOn: e?.startsOn,
            endsOn: e?.endsOn,
          };
        }),
      ]),
    );
    if (data.coverGrants.length > 0) await tx.insert(t.coverGrant).values(data.coverGrants);
    await tx.insert(t.category).values(data.categories);
    await tx.insert(t.memoItem).values(data.memo);
    // Keyed as `take` keys them, so saving a register again replaces these marks. A daily row with no
    // reason came from the first class that marked the student; the others are the office's word.
    const classOf = new Map(
      data.attendance
        .toReversed()
        .flatMap((a) => (a.sectionId ? [[`${a.studentId}:${a.date}`, a.sectionId] as const] : [])),
    );
    const marks = data.attendance.map((a) => ({
      ...a,
      id: `${a.studentId}:${a.sectionId ?? "day"}:${a.date}`,
      fromSectionId:
        a.sectionId === null && !a.reason ? classOf.get(`${a.studentId}:${a.date}`) : undefined,
    }));
    for (let i = 0; i < marks.length; i += 4000)
      await tx.insert(t.attendanceMark).values(marks.slice(i, i + 4000));
    // In batches: PostgreSQL takes at most 65,535 parameters per statement.
    // A graded discussion is handed in by replying to it (issue 196), a quiz by taking it (issue 194).
    const discussionWork = new Set(data.discussions.flatMap((d) => d.assignmentId ?? []));
    const quizWork = new Set(data.quizzes.map((q) => q.assignmentId));
    const lineItems = data.lineItems.map((li) =>
      discussionWork.has(li.id)
        ? { ...li, submission: "discussion" as const }
        : quizWork.has(li.id)
          ? { ...li, submission: "quiz" as const }
          : li,
    );
    for (let i = 0; i < lineItems.length; i += 2000)
      await tx
        .insert(t.lineItem)
        .values(
          lineItems
            .slice(i, i + 2000)
            .map((li) => ({ ...li, standardIds: data.standardTags[li.id] })),
        );
    const teacherOf = new Map(data.sections.map((s) => [s.id, s.teacherIds[0]]));
    const markerOf = new Map(data.lineItems.map((li) => [li.id, teacherOf.get(li.sectionId)]));
    const results = data.results.map((r) =>
      r.comment ? { ...r, commentBy: markerOf.get(r.lineItemId) } : r,
    );
    for (let i = 0; i < results.length; i += 4000)
      await tx.insert(t.result).values(results.slice(i, i + 4000));
    const submissions = data.submissions.map((s) => ({ ...s, schoolId: data.school.id }));
    for (let i = 0; i < submissions.length; i += 4000)
      await tx.insert(t.submission).values(submissions.slice(i, i + 4000));
    // Positions from the fake school's order, which is each class's order.
    if (data.units.length > 0)
      await tx.insert(t.unit).values(
        data.units.map((u, position) => ({
          ...u,
          position,
          standardIds: data.standardTags[u.id],
        })),
      );
    if (data.rubrics.length > 0)
      await tx.insert(t.rubric).values(
        data.rubrics.map((r) => ({
          lineItemId: r.assignmentId,
          schoolId: data.school.id,
          criteria: r.criteria,
        })),
      );
    if (data.quizzes.length > 0)
      await tx.insert(t.quiz).values(
        data.quizzes.map(({ assignmentId, ...q }) => ({
          ...q,
          lineItemId: assignmentId,
          schoolId: data.school.id,
        })),
      );
    if (data.discussions.length > 0) await tx.insert(t.discussion).values(data.discussions);
    if (data.discussionReplies.length > 0)
      await tx.insert(t.discussionReply).values(data.discussionReplies);
    if (data.conferenceSlots.length > 0)
      await tx.insert(t.conferenceSlot).values(data.conferenceSlots);
    if (data.lunch.weeks.length > 0) {
      await tx.insert(t.lunchWeek).values(data.lunch.weeks);
      await tx.insert(t.lunchOption).values(data.lunch.options);
      await tx.insert(t.lunchOrder).values(data.lunch.orders);
    }
    if (data.projects.length > 0) await tx.insert(t.project).values(data.projects);
    if (data.staffLinks.length > 0) await tx.insert(t.staffLink).values(data.staffLinks);
    await tx.insert(t.standardSet).values(data.standardSets.map((x) => x.set));
    await tx.insert(t.standard).values(data.standardSets.flatMap((x) => x.standards));
    if (data.groups.length > 0) await tx.insert(t.studentGroup).values(data.groups);
    if (data.syllabi.length > 0)
      await tx.insert(t.syllabus).values(
        data.syllabi.map((s) => ({
          ...s,
          sectionId: SectionId.parse(s.sectionId),
          schoolId: data.school.id,
        })),
      );
    // shortcut: school-wide events start public, as in the fake school, until admins mark events public (#36).
    await tx.insert(t.calendarEvent).values(
      data.events.map((e) => ({
        ...e,
        public: !e.ownerId && e.kind !== "project" && e.audience.scope === "school",
      })),
    );
    if (data.announcements.length > 0) await tx.insert(t.announcement).values(data.announcements);
    for (const th of data.threads) {
      const { participantIds, messages, readAt, starredBy, archivedBy, ...thread } = th;
      await tx.insert(t.messageThread).values({ ...thread, childrenKnown: true });
      await tx.insert(t.threadParticipant).values(
        participantIds.map((personId, position) => ({
          threadId: th.id,
          personId,
          position,
          readAt: readAt[personId],
          starred: starredBy.includes(personId),
          archived: archivedBy.includes(personId),
        })),
      );
      if (messages.length > 0)
        await tx.insert(t.message).values(messages.map((m) => ({ ...m, threadId: th.id })));
    }
    await tx
      .insert(t.devViewer)
      .values(Object.values(DEMO).map((personId, position) => ({ personId, position })));
  });
  return data;
}

if (import.meta.main) {
  const data = await seed();
  console.log(
    `Seeded ${data.school.name}: ${data.people.length} people, ${data.sections.length} classes`,
  );
  await closeAll();
}
