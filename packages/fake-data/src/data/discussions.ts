// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import {
  type Discussion,
  type DiscussionReply,
  type Category,
  type LineItem,
  type Section,
} from "@school-os/contract";
import { SCHOOL_ID, Q2, doc } from "./base.ts";

/**
 * An Algebra I discussion with two replies and one reply to a reply, and a graded Geometry one
 * (issue 196) where students post before they see others; Layla (grade 10) hasn't posted yet.
 */
export function buildDiscussions(sections: Section[], categories: Category[]) {
  const algebra = sections.find((s) => s.courseName === "Algebra I")!;
  const discussion: Discussion = {
    id: "disc-algebra-real-life",
    schoolId: SCHOOL_ID,
    sectionId: algebra.id,
    authorId: algebra.teacherIds[0]!,
    title: "Where do you see linear equations outside school?",
    prompt: doc(
      "Think of one place in your own life where a quantity changes at a **steady rate**: a phone plan, saving money, a car trip.",
      "Write the equation, say what each letter means, and explain what the slope tells you. Reply to at least one classmate.",
    ),
    minWords: 60,
    postFirst: false,
    assignmentId: null,
    createdAt: "2026-12-07T08:15:00",
  };
  const replies: [number, string, string[]][] = [
    [
      0,
      "2026-12-07T19:02:00",
      [
        "My phone plan costs $15 a month plus $2 for every gigabyte over the limit. So the cost is c = 2g + 15, where g is the extra gigabytes and c is the bill.",
        "The slope is 2, which means every extra gigabyte adds two dollars. The 15 is the y-intercept: what I pay even if I use nothing extra. I never noticed that my bill was a straight line until this unit.",
      ],
    ],
    [
      1,
      "2026-12-08T16:40:00",
      [
        "I am saving for a bike. I already have $40 and I save $12 every week from helping at my uncle's shop, so s = 12w + 40.",
        "The slope of 12 is how fast my savings grow each week. If the bike costs $220 I can solve 220 = 12w + 40 and get w = 15, so about fifteen weeks. That is before winter break next year, inshallah.",
      ],
    ],
  ];
  const discussionReplies = replies.map(([n, postedAt, text], i): DiscussionReply => ({
    id: `disc-reply-${i + 1}`,
    schoolId: SCHOOL_ID,
    discussionId: discussion.id,
    parentId: null,
    authorId: algebra.studentIds[n]!,
    body: doc(...text),
    attachments:
      i === 0 ? [{ name: "phone-bill-graph.png", size: 48213, mimeType: "image/png" }] : [],
    createdAt: postedAt,
  }));
  discussionReplies.push({
    id: "disc-reply-3",
    schoolId: SCHOOL_ID,
    discussionId: discussion.id,
    parentId: "disc-reply-1",
    authorId: algebra.studentIds[1]!,
    body: doc("Mine is a line too! Does your plan have a cap, where the line goes flat?"),
    attachments: [],
    createdAt: "2026-12-08T17:05:00",
  });

  const geometry = sections.find((s) => s.courseName === "Geometry")!;
  const homework = categories.find((c) => c.sectionId === geometry.id && c.name === "Homework")!;
  const lineItem: LineItem = {
    id: `${geometry.id}-discussion-1`,
    schoolId: SCHOOL_ID,
    sectionId: geometry.id,
    categoryId: homework.id,
    gradingPeriodId: Q2.id,
    title: "Congruent shapes around you",
    kind: "homework",
    description: "Reply in the class discussion.",
    assignedAt: "2026-12-08T08:00:00",
    dueAt: "2026-12-16T23:59:00",
    pointsPossible: 10,
    source: "assignments",
  };
  const graded: Discussion = {
    id: "disc-geometry-congruent",
    schoolId: SCHOOL_ID,
    sectionId: geometry.id,
    authorId: geometry.teacherIds[0]!,
    title: lineItem.title,
    prompt: doc(
      "Find two **congruent** shapes at home or on the way to school. Say which test (SSS, SAS, ASA) shows they are congruent.",
      "You will see your classmates' answers after you post yours.",
    ),
    minWords: 30,
    postFirst: true,
    assignmentId: lineItem.id,
    createdAt: "2026-12-08T08:00:00",
  };
  const other = geometry.studentIds.find((id) => id !== "student-demo-10")!;
  discussionReplies.push({
    id: "disc-reply-4",
    schoolId: SCHOOL_ID,
    discussionId: graded.id,
    parentId: null,
    authorId: other,
    body: doc(
      "The two front windows of our house are congruent rectangles. I measured all four sides of each with a tape and they match, so with the right angles the two triangles made by each diagonal are congruent by SAS.",
    ),
    attachments: [],
    createdAt: "2026-12-08T18:30:00",
  });
  return { discussions: [discussion, graded], discussionReplies, lineItem };
}
