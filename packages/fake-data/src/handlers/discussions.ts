import { ORPCError } from "@orpc/server";
import {
  dueAtFor,
  hasRole,
  isPrincipal,
  type LineItem,
  plainText,
  wordCount,
} from "@school-os/contract";
import { type FakeContext, type Helpers } from "./helpers.ts";

export function discussionsHandlers(h: Helpers) {
  const {
    db,
    os,
    viewer,
    stamp,
    personById,
    teachesSection,
    sectionFor,
    assignmentMeta,
    submissions,
    periodForDue,
    lineItemFor,
    resultFor,
    dueDates,
  } = h;
  /** A class whose discussions this viewer may read and join: its teachers, the office and principal, and its students. */
  const discussionSection = (context: FakeContext, sectionId: string) => {
    const viewing = viewer(context);
    const section = db.sections.find((s) => s.id === sectionId);
    if (!section) throw new ORPCError("NOT_FOUND");
    if (hasRole(viewing, "student") && section.studentIds.includes(viewing.id)) return section;
    return sectionFor(context, sectionId);
  };
  const openDiscussion = (context: FakeContext, id: string) => {
    const discussion = db.discussions.find((d) => d.id === id);
    if (!discussion) throw new ORPCError("NOT_FOUND");
    discussionSection(context, discussion.sectionId);
    return discussion;
  };
  return {
    list: os.discussions.list.handler(({ context, input }) => {
      const section = discussionSection(context, input.sectionId);
      return db.discussions
        .filter((d) => d.sectionId === section.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((d) => ({
          ...d,
          replyCount: db.discussionReplies.filter((r) => r.discussionId === d.id).length,
        }));
    }),
    get: os.discussions.get.handler(({ context, input }) => {
      const viewing = viewer(context);
      const discussion = openDiscussion(context, input.id);
      const all = db.discussionReplies
        .filter((r) => r.discussionId === discussion.id)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      // A student in a post-first discussion sees only their own replies until they answer the prompt.
      const mustPost =
        discussion.postFirst &&
        hasRole(viewing, "student") &&
        !all.some((r) => r.authorId === viewing.id && r.parentId === null);
      const replies = mustPost ? all.filter((r) => r.authorId === viewing.id) : all;
      const ids = new Set([discussion.authorId, ...replies.map((r) => r.authorId)]);
      const people = [...ids]
        .map(personById)
        .map(({ id, givenName, familyName, arabicName, roles }) => ({
          id,
          givenName,
          familyName,
          arabicName,
          roles,
        }));
      return { discussion, replies, people, mustPost };
    }),
    create: os.discussions.create.handler(({ context, input }) => {
      const viewing = viewer(context);
      const section = db.sections.find((s) => s.id === input.sectionId);
      if (!section) throw new ORPCError("NOT_FOUND");
      if (!teachesSection(section, viewing.id) && !isPrincipal(viewing))
        throw new ORPCError("FORBIDDEN");
      const { graded } = input;
      let assignmentId: string | null = null;
      if (graded) {
        sectionFor(context, section.id, "grade");
        if (!db.categories.some((c) => c.id === graded.categoryId && c.sectionId === section.id))
          throw new ORPCError("BAD_REQUEST", { message: "Pick one of the class's categories." });
        const lineItem: LineItem = {
          id: `assignment-${crypto.randomUUID()}`,
          schoolId: db.school.id,
          sectionId: section.id,
          categoryId: graded.categoryId,
          gradingPeriodId: periodForDue(graded.dueAt),
          title: input.title,
          kind: "homework",
          description: plainText(input.prompt).slice(0, 10_000),
          assignedAt: stamp(),
          dueAt: graded.dueAt,
          pointsPossible: graded.pointsPossible,
          source: "assignments",
        };
        db.lineItems.push(lineItem);
        // Posted from the start, like seeded work: the teacher holds scores from the grading view.
        assignmentMeta.set(lineItem.id, {
          attachments: [],
          submission: "discussion",
          posted: true,
        });
        assignmentId = lineItem.id;
      }
      const discussion = {
        id: `disc-${db.discussions.length + 1}-${Date.now().toString(36)}`,
        schoolId: section.schoolId,
        sectionId: section.id,
        authorId: viewing.id,
        title: input.title,
        prompt: input.prompt,
        minWords: input.minWords,
        postFirst: input.postFirst,
        assignmentId,
        createdAt: stamp(),
      };
      db.discussions.push(discussion);
      return discussion;
    }),
    reply: os.discussions.reply.handler(({ context, input }) => {
      const viewing = viewer(context);
      const discussion = openDiscussion(context, input.id);
      const parent = input.parentId
        ? db.discussionReplies.find(
            (r) => r.id === input.parentId && r.discussionId === discussion.id,
          )
        : undefined;
      if (input.parentId && !parent) throw new ORPCError("NOT_FOUND");
      if (parent?.parentId)
        throw new ORPCError("BAD_REQUEST", {
          message: "Reply to the first reply in the thread.",
        });
      const student = hasRole(viewing, "student");
      if (
        parent &&
        student &&
        discussion.postFirst &&
        !db.discussionReplies.some(
          (r) =>
            r.discussionId === discussion.id && r.authorId === viewing.id && r.parentId === null,
        )
      )
        throw new ORPCError("FORBIDDEN");
      // The minimum is for answers to the prompt; a reply to a classmate can be short.
      if (!parent && student && wordCount(input.body) < discussion.minWords)
        throw new ORPCError("BAD_REQUEST", {
          message: `A reply needs at least ${discussion.minWords} words.`,
        });
      if (wordCount(input.body) === 0 && input.attachments.length === 0)
        throw new ORPCError("BAD_REQUEST", { message: "The reply is empty." });
      const reply = {
        id: `disc-reply-${db.discussionReplies.length + 1}-${Date.now().toString(36)}`,
        schoolId: discussion.schoolId,
        discussionId: discussion.id,
        parentId: parent?.id ?? null,
        authorId: viewing.id,
        body: input.body,
        attachments: input.attachments,
        createdAt: stamp(),
      };
      db.discussionReplies.push(reply);
      // A student's answer to a graded discussion hands it in; the newest answer is the one graded.
      const work = discussion.assignmentId && lineItemFor(discussion.assignmentId);
      if (work && student && !parent) {
        const submittedAt = reply.createdAt;
        const i = submissions.findIndex(
          (x) => x.lineItemId === work.id && x.studentId === viewing.id,
        );
        if (i >= 0) submissions.splice(i, 1);
        submissions.push({
          lineItemId: work.id,
          studentId: viewing.id,
          text: plainText(input.body),
          attachments: [],
          submittedAt,
        });
        const result = resultFor(work.id, viewing.id);
        if (result.status !== "graded" && result.status !== "excused")
          result.status =
            submittedAt > dueAtFor(work, viewing.id, dueDates()) ? "late" : "submitted";
        result.submittedAt = submittedAt;
      }
      return reply;
    }),
  };
}
