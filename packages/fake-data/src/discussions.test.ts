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
    });
    expect(created.sectionId).toBe(section.id);
    await expect(
      as(student).discussions.create({
        sectionId: section.id,
        title: "Mine",
        prompt: words(1),
        minWords: 0,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
