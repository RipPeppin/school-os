// Class discussions: who may read and reply, and the minimum word count (docs/privacy.md).
import { describe, expect, it } from "vitest";
import { Discussion, DiscussionReply } from "@school-os/contract";
import { DEMO, createFakeClient, generateDataset } from "./index.ts";

const as = (viewerId: string) => createFakeClient({ getViewerId: () => viewerId });
const data = generateDataset();
const discussion = data.discussions[0]!;
const section = data.sections.find((s) => s.id === discussion.sectionId)!;
const student = section.studentIds[0]!;
const words = (n: number) => ({
  type: "doc" as const,
  content: [{ type: "paragraph", content: [{ type: "text", text: "word ".repeat(n) }] }],
});

describe("discussions", () => {
  it("shows the class's teacher the discussion and its replies", async () => {
    const teacher = as(section.teacherIds[0]!);
    const list = await teacher.discussions.list({ sectionId: section.id });
    expect(list.map((d) => Discussion.parse(d).id)).toContain(discussion.id);
    const open = await teacher.discussions.get({ id: discussion.id });
    for (const r of open.replies) DiscussionReply.parse(r);
    expect(open.people.map((p) => p.id)).toContain(open.replies[0]!.authorId);
  });

  it("keeps a class's discussions from parents and students outside it", async () => {
    for (const outsider of [DEMO.parent, DEMO.student612])
      await expect(as(outsider).discussions.get({ id: discussion.id })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
  });

  it("refuses a student's reply under the minimum and takes one that meets it", async () => {
    const client = as(student);
    await expect(
      client.discussions.reply({ id: discussion.id, body: words(5), attachments: [] }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const reply = await client.discussions.reply({
      id: discussion.id,
      body: words(discussion.minWords),
      attachments: [],
    });
    expect(reply.authorId).toBe(student);
  });

  it("lets the teacher reply briefly and start a discussion", async () => {
    const teacher = as(section.teacherIds[0]!);
    await teacher.discussions.reply({ id: discussion.id, body: words(3), attachments: [] });
    const created = await teacher.discussions.create({
      sectionId: section.id,
      title: "Slope in sports",
      prompt: words(10),
      minWords: 0,
      postFirst: false,
      graded: null,
    });
    expect(created.sectionId).toBe(section.id);
    await expect(
      as(student).discussions.create({
        sectionId: section.id,
        title: "Mine",
        prompt: words(1),
        minWords: 0,
        postFirst: false,
        graded: null,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("takes a short reply to a reply, but not a reply to that", async () => {
    const client = as(student);
    const reply = await client.discussions.reply({
      id: discussion.id,
      parentId: "disc-reply-1",
      body: words(3),
      attachments: [],
    });
    expect(reply.parentId).toBe("disc-reply-1");
    await expect(
      client.discussions.reply({
        id: discussion.id,
        parentId: "disc-reply-3",
        body: words(3),
        attachments: [],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("hides others' replies from a student until they answer a post-first discussion, which hands it in", async () => {
    const graded = data.discussions.find((d) => d.postFirst)!;
    const layla = data.people.find((p) => p.id === "student-demo-10")!.id;
    let viewer: string = layla;
    const client = createFakeClient({ getViewerId: () => viewer });
    const before = await client.discussions.get({ id: graded.id });
    expect(before).toMatchObject({ mustPost: true, replies: [] });
    await expect(
      client.discussions.reply({
        id: graded.id,
        parentId: "disc-reply-4",
        body: words(3),
        attachments: [],
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await client.discussions.reply({
      id: graded.id,
      body: words(graded.minWords),
      attachments: [],
    });
    const after = await client.discussions.get({ id: graded.id });
    expect(after.mustPost).toBe(false);
    expect(after.replies).toHaveLength(2);
    viewer = data.sections.find((s) => s.id === graded.sectionId)!.teacherIds[0]!;
    const queue = await client.assignments.queue({ assignmentId: graded.assignmentId! });
    const entry = queue.entries.find((e) => e.student.id === layla)!;
    expect(entry.submission?.text.trim()).toBe(
      words(graded.minWords).content[0]!.content[0]!.text.trim(),
    );
    expect(entry.result?.status).toBe("submitted");
  });

  it("adds an assignment for a graded discussion", async () => {
    const teacher = as(section.teacherIds[0]!);
    const category = data.categories.find((c) => c.sectionId === section.id)!;
    const created = await teacher.discussions.create({
      sectionId: section.id,
      title: "Graded slope talk",
      prompt: words(10),
      minWords: 0,
      postFirst: true,
      graded: { categoryId: category.id, pointsPossible: 5, dueAt: "2026-12-20T23:59" },
    });
    const { assignment } = await teacher.assignments.get({ assignmentId: created.assignmentId! });
    expect(assignment).toMatchObject({ submission: "discussion", lineItem: { pointsPossible: 5 } });
  });
});
