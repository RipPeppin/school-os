// Contract test: the fake implementation must return exactly what the contract promises.
// shortcut: runs in-process against the fake only; move into a shared suite over HTTP (OpenAPILink) when a real server exists.
import { describe, expect, it } from "vitest";
import { RecipientClass, ThreadWithPeople } from "@school-os/contract";
import { DEMO, createFakeClient } from "./index.ts";

describe("messaging shows each person only the threads they are in", () => {
  // One school for the whole block, as with View as: what one person does, the next one sees.
  let viewer: string = DEMO.teacher;
  const client = createFakeClient({ getViewerId: () => viewer });
  const as = (id: string) => {
    viewer = id;
    return client;
  };

  it("lists a person's threads newest first, with everyone in them resolved", async () => {
    for (const id of Object.values(DEMO).filter((p) => p !== DEMO.newStaff)) {
      const threads = (await as(id).messaging.threads()).map((t) => ThreadWithPeople.parse(t));
      for (const t of threads) {
        expect(t.participantIds).toContain(id);
        expect(t.participants.map((p) => p.id)).toEqual(t.participantIds);
      }
      const times = threads.map((t) => t.messages.at(-1)!.sentAt);
      expect(times).toEqual([...times].sort().reverse());
    }
    const teacher = await as(DEMO.teacher).messaging.threads();
    expect(teacher.length).toBeGreaterThan(4);
    expect(teacher.some((t) => t.archived) && teacher.some((t) => t.starred)).toBe(true);
    expect(await as(DEMO.billing).messaging.threads()).toEqual([]);
  });

  it("keeps read, star and archive per person", async () => {
    const unread = (await as(DEMO.parent).messaging.threads()).find(
      (t) => t.id === "thread-missing-work",
    )!;
    expect(unread.unread).toBe(true);
    await as(DEMO.parent).messaging.update({ threadId: unread.id, unread: false, starred: true });
    await as(DEMO.parent).messaging.update({ threadId: unread.id, archived: true });
    const after = (await as(DEMO.parent).messaging.threads()).find((t) => t.id === unread.id)!;
    expect([after.unread, after.starred, after.archived]).toEqual([false, true, true]);
    const theirs = (await as(DEMO.teacher).messaging.threads()).find((t) => t.id === unread.id)!;
    expect([theirs.starred, theirs.archived]).toEqual([false, false]);
    // Marking unread works even when you wrote last.
    await as(DEMO.teacher).messaging.update({ threadId: unread.id, unread: true });
    expect(
      (await as(DEMO.teacher).messaging.threads()).find((t) => t.id === unread.id)!.unread,
    ).toBe(true);
  });

  it("puts a reply at the end and brings the thread back to everyone's inbox", async () => {
    await as(DEMO.parent).messaging.update({ threadId: "thread-geometry", archived: true });
    const t = await as(DEMO.teacher).messaging.send({ threadId: "thread-geometry", body: "Hi" });
    expect(t.messages.at(-1)).toMatchObject({ authorId: DEMO.teacher, body: "Hi" });
    const theirs = (await as(DEMO.parent).messaging.threads()).find((x) => x.id === t.id)!;
    expect([theirs.unread, theirs.archived]).toEqual([true, false]);
  });

  it("refuses threads the person is not in, as if they did not exist", async () => {
    await expect(
      as(DEMO.office).messaging.send({ threadId: "thread-geometry", body: "x" }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      as(DEMO.office).messaging.update({ threadId: "nope", starred: true }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("offers a teacher their own classes, the office every class, and parents none", async () => {
    const teacher = (await as(DEMO.teacher).messaging.recipients()).map((r) =>
      RecipientClass.parse(r),
    );
    expect(teacher.map((r) => r.section.courseName)).toContain("Geometry");
    expect(teacher.map((r) => r.section.courseName)).not.toContain("Biology");
    expect((await as(DEMO.office).messaging.recipients()).length).toBeGreaterThan(teacher.length);
    expect(await as(DEMO.parent).messaging.recipients()).toEqual([]);
    expect(await as(DEMO.billing).messaging.recipients()).toEqual([]);
    for (const s of teacher.flatMap((r) => r.students))
      expect(s.guardians.length).toBeGreaterThan(0);
  });

  it("starts one conversation per family, so families never see each other", async () => {
    const geometry = (await as(DEMO.teacher).messaging.recipients()).find(
      (r) => r.section.courseName === "Geometry",
    )!;
    const picked = geometry.students.slice(0, 3);
    const threads = await as(DEMO.teacher).messaging.start({
      sectionId: geometry.section.id,
      studentIds: picked.map((s) => s.student.id),
      subject: "Project",
      body: "Due Friday.",
    });
    expect(threads.length).toBeGreaterThanOrEqual(picked.length);
    const families = threads.map((t) => t.participantIds.filter((id) => id !== DEMO.teacher));
    expect(new Set(families.flat()).size).toBe(families.flat().length);
    for (const t of threads) expect(t.sectionName).toBe("Geometry");
    await expect(
      as(DEMO.teacher).messaging.start({
        sectionId: geometry.section.id,
        studentIds: [DEMO.studentK5],
        subject: "x",
        body: "x",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      as(DEMO.parent).messaging.start({
        sectionId: geometry.section.id,
        studentIds: [DEMO.studentHigh],
        subject: "x",
        body: "x",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
