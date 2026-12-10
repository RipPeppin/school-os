import { ORPCError } from "@orpc/server";
import {
  hasRole,
  isOffice,
  type Person as SchoolPerson,
  PersonId,
  type RecipientClass,
  type Thread,
  type ThreadWithPeople,
} from "@school-os/contract";
import { type Helpers } from "./helpers.ts";

/** Unread when someone else wrote since the person last opened it, or they marked it unread. */
export function isUnread(thread: Pick<Thread, "messages" | "readAt">, personId: string) {
  const last = thread.messages.at(-1);
  if (!last) return false;
  const read = thread.readAt[personId];
  return read === undefined ? last.authorId !== personId : read < last.sentAt;
}

function toggle(ids: string[], id: string, on: boolean | undefined) {
  if (on === undefined) return ids;
  return on ? [...new Set([...ids, id])] : ids.filter((x) => x !== id);
}

export function messagingHandlers(h: Helpers) {
  const { db, os, viewer, admin } = h;
  return {
    threads: os.messaging.threads.handler(({ context }) => {
      const me = viewer(context);
      return db.threads
        .filter((t) => t.participantIds.includes(me.id))
        .sort((a, b) => b.messages.at(-1)!.sentAt.localeCompare(a.messages.at(-1)!.sentAt))
        .map((t) => threadView(t, me.id));
    }),
    recipients: os.messaging.recipients.handler(({ context }) => recipients(viewer(context))),
    start: os.messaging.start.handler(({ context, input }) => {
      const me = viewer(context);
      const section = recipients(me).find((r) => r.section.id === input.sectionId);
      const allowed = new Set(section?.students.map((s) => s.student.id));
      if (!section || !input.studentIds.every((id) => allowed.has(id)))
        throw new ORPCError("FORBIDDEN");
      // One conversation per family, so families never see each other. A child with two homes has two.
      const chosen = new Set(input.studentIds);
      return db.families
        .filter((f) => f.guardianIds.length > 0 && f.studentIds.some((id) => chosen.has(id)))
        .map((f) => {
          const thread: Thread = {
            id: `thread-${crypto.randomUUID()}`,
            schoolId: db.school.id,
            subject: input.subject,
            participantIds: [me.id, ...f.guardianIds],
            studentId: f.studentIds.find((id) => chosen.has(id)),
            sectionId: input.sectionId,
            messages: [],
            readAt: {},
            starredBy: [],
            archivedBy: [],
          };
          post(thread, me.id, input.body);
          db.threads.push(thread);
          return threadView(thread, me.id);
        });
    }),
    send: os.messaging.send.handler(({ context, input }) => {
      const me = viewer(context);
      const thread = ownThread(input.threadId, me.id);
      post(thread, me.id, input.body);
      return threadView(thread, me.id);
    }),
    update: os.messaging.update.handler(({ context, input }) => {
      const me = viewer(context);
      const thread = ownThread(input.threadId, me.id);
      if (input.unread !== undefined)
        thread.readAt[me.id] = input.unread ? "" : thread.messages.at(-1)!.sentAt;
      thread.starredBy = toggle(thread.starredBy, me.id, input.starred);
      thread.archivedBy = toggle(thread.archivedBy, me.id, input.archived);
      return threadView(thread, me.id);
    }),
    oversee: os.messaging.oversee.handler(({ context, input }) => {
      const me = viewer(context);
      if (!isOffice(me)) throw new ORPCError("FORBIDDEN");
      const thread = db.threads.find((t) => t.id === input.threadId);
      if (!thread) throw new ORPCError("NOT_FOUND");
      db.auditLog.push({
        id: `audit-${db.auditLog.length + 1}`,
        schoolId: db.school.id,
        at: admin.stamp(),
        actorId: me.id,
        action: "thread.opened",
        subjectId: thread.id,
        reason: input.reason,
      });
      return threadView(thread, me.id);
    }),
  };

  /** Someone else's thread answers NOT_FOUND, the same as a missing one, so IDs reveal nothing. */
  function ownThread(threadId: string, personId: PersonId) {
    const thread = db.threads.find((t) => t.id === threadId);
    if (!thread?.participantIds.includes(personId)) throw new ORPCError("NOT_FOUND");
    return thread;
  }

  function threadView(t: Thread, personId: string): ThreadWithPeople {
    const { starredBy, archivedBy, ...rest } = t;
    return {
      ...rest,
      participants: t.participantIds.flatMap((id) => db.people.find((p) => p.id === id) ?? []),
      sectionName: db.sections.find((s) => s.id === t.sectionId)?.courseName,
      unread: isUnread(t, personId),
      starred: starredBy.includes(personId),
      archived: archivedBy.includes(personId),
    };
  }

  /** A new message brings the thread back to everyone's inbox. */
  function post(thread: Thread, authorId: PersonId, body: string) {
    const sentAt = `${db.today}T${new Date().toTimeString().slice(0, 8)}`;
    thread.messages.push({ id: `${thread.id}-m${thread.messages.length}`, authorId, body, sentAt });
    thread.readAt[authorId] = sentAt;
    thread.archivedBy = [];
  }

  /**
   * Classes a person may write about: a teacher their own, the principal and office every class.
   * Parents and students reply only. Families are reached through their child.
   */
  function recipients(person: SchoolPerson): RecipientClass[] {
    const all = isOffice(person);
    if (!hasRole(person, "teacher") && !all) return [];
    const guardiansOf = (studentId: PersonId) =>
      db.families
        .filter((f) => f.studentIds.includes(studentId))
        .flatMap((f) => f.guardianIds)
        .flatMap((id) => db.people.find((p) => p.id === id) ?? []);
    return db.sections
      .filter((s) => all || s.teacherIds.includes(person.id))
      .map((s) => ({
        section: { id: s.id, courseName: s.courseName },
        students: s.studentIds
          .flatMap((id) => db.people.find((p) => p.id === id) ?? [])
          .map((student) => ({ student, guardians: guardiansOf(student.id) }))
          .filter((r) => r.guardians.length > 0)
          .sort((a, b) => a.student.familyName.localeCompare(b.student.familyName)),
      }));
  }
}
