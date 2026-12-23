// Class discussions (issue 196).
// Who may read and join them is access.ts's. A graded discussion's assignment and hand-ins go
// through the gradebook and assignments, never their tables.
import { ORPCError } from "@orpc/server";
import { searchKey, plainText, wordCount } from "@school-os/contract";
import { and, asc, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { discussionAccess, authed, can, type SignedIn } from "./access.ts";
import { handIn } from "./assignments.ts";
import { schoolNow } from "./clock.ts";
import { sectionOf, toPerson } from "./core.ts";
import { schoolSchema as t } from "./db/index.ts";
import { graderIn, lineItemFor, saveLineItem } from "./gradebook.ts";
import { ALLOWED_TYPES, MAX_FILE_BYTES } from "./storage.ts";

import { editorText, recordMatch, rankedText, type SearchTerms } from "./search-query.ts";
const os = authed;

/** A discussion this viewer may read and join, and whether they join it as one of its students. */
async function openDiscussion(v: SignedIn, id: string) {
  const [discussion] = await v.db.select().from(t.discussion).where(eq(t.discussion.id, id));
  if (!discussion) throw new ORPCError("NOT_FOUND");
  const { student } = await can.discuss(v, discussion.sectionId);
  return { discussion, student };
}

/** Has this student answered the prompt? Until then a post-first discussion hides others' replies. */
async function hasAnswered(v: SignedIn, discussionId: string) {
  const [own] = await v.db
    .select({ id: t.discussionReply.id })
    .from(t.discussionReply)
    .where(
      and(
        eq(t.discussionReply.discussionId, discussionId),
        eq(t.discussionReply.authorId, v.viewer.id),
        isNull(t.discussionReply.parentId),
      ),
    )
    .limit(1);
  return !!own;
}

export const discussions = {
  list: os.discussions.list.handler(async ({ context, input }) => {
    const { db } = context;
    await sectionOf(db, input.sectionId);
    await can.discuss(context, input.sectionId);
    const rows = await db
      .select()
      .from(t.discussion)
      .where(eq(t.discussion.sectionId, input.sectionId))
      .orderBy(desc(t.discussion.createdAt));
    const counts = rows.length
      ? await db
          .select({ id: t.discussionReply.discussionId, n: count() })
          .from(t.discussionReply)
          .where(
            inArray(
              t.discussionReply.discussionId,
              rows.map((r) => r.id),
            ),
          )
          .groupBy(t.discussionReply.discussionId)
      : [];
    return rows.map((d) => ({ ...d, replyCount: counts.find((c) => c.id === d.id)?.n ?? 0 }));
  }),

  get: os.discussions.get.handler(async ({ context, input }) => {
    const { db } = context;
    const { discussion, student } = await openDiscussion(context, input.id);
    // A student in a post-first discussion reads only their own replies until they answer the prompt,
    // so others' replies never leave the server (issue 196).
    const mustPost =
      discussion.postFirst && student && !(await hasAnswered(context, discussion.id));
    const replies = await db
      .select()
      .from(t.discussionReply)
      .where(
        and(
          eq(t.discussionReply.discussionId, discussion.id),
          mustPost ? eq(t.discussionReply.authorId, context.viewer.id) : undefined,
        ),
      )
      .orderBy(asc(t.discussionReply.createdAt));
    const ids = [...new Set([discussion.authorId, ...replies.map((r) => r.authorId)])];
    const rows = await db.select().from(t.person).where(inArray(t.person.id, ids));
    const people = ids.flatMap((id) => {
      const row = rows.find((p) => p.id === id);
      if (!row) return [];
      const { givenName, familyName, arabicName, roles } = toPerson(row);
      return [{ id, givenName, familyName, arabicName, roles }];
    });
    return { discussion, replies, people, mustPost };
  }),

  create: os.discussions.create.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    await sectionOf(db, input.sectionId);
    await can.gradeWork(context, input.sectionId);
    const { graded } = input;
    const grader = await graderIn(context, input.sectionId);
    return db.transaction(async (tx) => {
      const createdAt = await schoolNow(tx);
      // A graded discussion is an assignment, handed in by replying; posted from the start: the
      // teacher holds scores from the grading view.
      const work = graded
        ? await saveLineItem(
            tx,
            schoolId,
            grader,
            {
              sectionId: input.sectionId,
              categoryId: graded.categoryId,
              title: input.title,
              kind: "homework",
              description: plainText(input.prompt).slice(0, 10_000),
              dueAt: graded.dueAt,
              pointsPossible: graded.pointsPossible,
              submission: "discussion",
            },
            { assignedAt: createdAt, source: "assignments", posted: true },
          )
        : null;
      const [row] = await tx
        .insert(t.discussion)
        .values({
          id: `disc-${crypto.randomUUID()}`,
          schoolId,
          sectionId: input.sectionId,
          authorId: context.viewer.id,
          title: input.title,
          prompt: input.prompt,
          minWords: input.minWords,
          postFirst: input.postFirst,
          assignmentId: work?.id ?? null,
          createdAt,
        })
        .returning();
      if (!row) throw new ORPCError("INTERNAL_SERVER_ERROR");
      return row;
    });
  }),

  reply: os.discussions.reply.handler(async ({ context, input }) => {
    const { db } = context;
    const { discussion, student } = await openDiscussion(context, input.id);
    // The office reads class work and changes none of it (docs/privacy.md, issue 875).
    if (!student) await can.gradeWork(context, discussion.sectionId);
    // Threads are one level deep, and only within this discussion.
    const [parent] = input.parentId
      ? await db
          .select()
          .from(t.discussionReply)
          .where(
            and(
              eq(t.discussionReply.id, input.parentId),
              eq(t.discussionReply.discussionId, discussion.id),
            ),
          )
      : [];
    if (input.parentId && !parent) throw new ORPCError("NOT_FOUND");
    if (parent?.parentId)
      throw new ORPCError("BAD_REQUEST", { message: "Reply to the first reply in the thread." });
    // A student answers the prompt before replying to replies they can't yet read.
    if (parent && student && discussion.postFirst && !(await hasAnswered(context, discussion.id)))
      throw new ORPCError("FORBIDDEN");
    // The minimum is for answers to the prompt; a reply to a classmate can be short.
    const words = wordCount(input.body);
    if (!parent && student && words < discussion.minWords)
      throw new ORPCError("BAD_REQUEST", {
        message: `A reply needs at least ${discussion.minWords} words.`,
      });
    if (words === 0 && input.attachments.length === 0)
      throw new ORPCError("BAD_REQUEST", { message: "The reply is empty." });
    // The same rules as stored files (storage.ts); only names, sizes and types are kept for now.
    if (input.attachments.some((a) => a.size > MAX_FILE_BYTES || !ALLOWED_TYPES.has(a.mimeType)))
      throw new ORPCError("BAD_REQUEST", {
        message: "Attach PDF, image, CSV or text files of up to 10 MB.",
      });
    return db.transaction(async (tx) => {
      const [reply] = await tx
        .insert(t.discussionReply)
        .values({
          id: `disc-reply-${crypto.randomUUID()}`,
          schoolId: discussion.schoolId,
          discussionId: discussion.id,
          parentId: parent?.id ?? null,
          authorId: context.viewer.id,
          body: input.body,
          attachments: input.attachments,
          createdAt: await schoolNow(tx),
        })
        .returning();
      if (!reply) throw new ORPCError("INTERNAL_SERVER_ERROR");
      // A student's answer to a graded discussion hands it in; the newest answer is the one graded.
      if (discussion.assignmentId && student && !parent) {
        const work = await lineItemFor(tx, discussion.assignmentId);
        await handIn(
          tx,
          work,
          context.viewer.id,
          { text: plainText(input.body), attachments: [] },
          reply.createdAt,
        );
      }
      return reply;
    });
  }),
};

/** Only the prompt is public to the class. A post-first discussion must never reveal replies. */
export async function searchDiscussions(c: SignedIn, q: SearchTerms) {
  const d = t.discussion;
  const rows = await c.db
    .select()
    .from(d)
    .where(recordMatch(q, "discussion", d.id, d.title, editorText(d.prompt)))
    .orderBy(desc(d.createdAt));
  if (!rows.length) return [];
  const access = await discussionAccess(c);
  return rows.flatMap((r) => {
    const place = access(r.sectionId);
    if (!place) return [];
    const prompt = plainText(r.prompt);
    if (q.text && ![r.title, prompt].some((field) => searchKey(field).includes(searchKey(q.text))))
      return [];
    const section = encodeURIComponent(r.sectionId);
    const path = place.student
      ? "/discussions?class=" + section + "&"
      : "/classes/" + section + "/discussions?";
    return [
      rankedText(
        q,
        {
          kind: "discussion",
          id: r.id,
          title: r.title,
          href: path + "open=" + encodeURIComponent(r.id),
        },
        prompt,
      ),
    ];
  });
}
