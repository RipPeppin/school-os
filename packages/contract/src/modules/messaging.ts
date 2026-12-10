import * as z from "zod";
import { api, id } from "../procedure.ts";
import { Person, PersonId, Section, SectionId, Thread } from "../schemas.ts";

const MessageBody = z.string().trim().min(1).max(5000);

/** A thread as the signed-in person sees it: everyone in it, and their own read, star and archive. */
export const ThreadWithPeople = Thread.omit({ starredBy: true, archivedBy: true }).extend({
  participants: z.array(Person),
  /** The class's name, when the thread is about one. */
  sectionName: z.string().optional(),
  unread: z.boolean(),
  starred: z.boolean(),
  archived: z.boolean(),
});

/** A class the signed-in person may write about. Families are reached through their child. */
export const RecipientClass = z.object({
  section: Section.pick({ id: true, courseName: true }),
  students: z.array(z.object({ student: Person, guardians: z.array(Person) })),
});

export type ThreadWithPeople = z.infer<typeof ThreadWithPeople>;
export type RecipientClass = z.infer<typeof RecipientClass>;

export const messagingProcedures = {
  threads: api
    .route({
      method: "GET",
      path: "/me/threads",
      summary: "The signed-in person's conversations, newest first. Only threads they are in.",
    })
    .output(z.array(ThreadWithPeople)),
  recipients: api
    .route({
      method: "GET",
      path: "/me/recipients",
      summary: "The classes the signed-in person may write about, each with its families",
    })
    .output(z.array(RecipientClass)),
  start: api
    .route({
      method: "POST",
      path: "/threads",
      summary: "Start conversations: one per family, so families never see each other",
    })
    .errors({ FORBIDDEN: {} })
    .input(
      z.object({
        sectionId: SectionId,
        studentIds: z.array(PersonId).min(1).max(100),
        subject: z.string().trim().min(1).max(200),
        body: MessageBody,
      }),
    )
    .output(z.array(ThreadWithPeople)),
  send: api
    .route({ method: "POST", path: "/threads/{threadId}/messages", summary: "Reply" })
    .errors({ NOT_FOUND: {} })
    .input(z.object({ threadId: id, body: MessageBody }))
    .output(ThreadWithPeople),
  update: api
    .route({
      method: "PATCH",
      path: "/threads/{threadId}",
      summary: "Mark read or unread, star, or archive, for the signed-in person only",
    })
    .errors({ NOT_FOUND: {} })
    .input(
      z.object({
        threadId: id,
        unread: z.boolean().optional(),
        starred: z.boolean().optional(),
        archived: z.boolean().optional(),
      }),
    )
    .output(ThreadWithPeople),
  /** Principal and Office open a thread they are not in, with a recorded reason (docs/privacy.md). */
  oversee: api
    .route({
      method: "POST",
      path: "/threads/{threadId}/oversee",
      summary: "Open someone else's thread with a reason, which the audit log records",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ threadId: id, reason: z.string().trim().min(3).max(500) }))
    .output(ThreadWithPeople),
};
