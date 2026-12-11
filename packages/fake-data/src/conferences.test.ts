// Conference booking (issue 205): a teacher offers slots, a parent books one, both see it in the calendar.
import { createRouterClient } from "@orpc/server";
import { describe, expect, it } from "vitest";
import { ConferenceSlot } from "@school-os/contract";
import { DEMO, createFakeClient, createFakeRouter, generateDataset } from "./index.ts";

/** One school whose signed-in person can change between calls; another family booked the first slot. */
async function school() {
  let viewer: string = DEMO.teacher;
  const client = createFakeClient({ getViewerId: () => viewer });
  const as = (id: string) => {
    viewer = id;
    return client;
  };
  await as(otherParent).conferences.book({ slotId: "conference-1", studentId: otherChild });
  return as;
}

const data = generateDataset();
// Another family in the demo maths teacher's class.
const otherChild = data.sections.find((s) => s.teacherIds.includes(DEMO.teacher))!.studentIds[0]!;
const otherParent = data.guardianships.find((g) => g.studentId === otherChild)!.guardianId;
// A teacher of the demo parent's younger child, who isn't the demo maths teacher.
const siblingTeacher = data.sections.find(
  (s) => s.studentIds.includes(DEMO.studentK5) && !s.teacherIds.includes(DEMO.teacher),
)!.teacherIds[0]!;
const range = { from: "2026-12-07", to: "2026-12-20" };

describe("conferences", () => {
  it("shows a parent their children's teachers' open slots, never another family's booking", async () => {
    const as = await school();
    const slots = (await as(DEMO.parent).conferences.list()).map((s) => ConferenceSlot.parse(s));
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((s) => !s.booking)).toBe(true);
    expect(slots.map((s) => s.id)).not.toContain("conference-1");
    expect(slots.find((s) => s.teacherId === DEMO.teacher)?.studentIds).toContain(DEMO.student612);

    const theirs = await as(otherParent).conferences.list();
    expect(theirs.find((s) => s.id === "conference-1")?.booking?.studentId).toBe(otherChild);

    const teacher = await as(DEMO.teacher).conferences.list();
    expect(teacher).toHaveLength(8);
    expect(teacher[0]?.booking?.studentId).toBe(otherChild);
    expect(teacher.every((s) => s.studentIds.length === 0)).toBe(true);
  });

  it("books one slot per child and teacher, and puts it on both calendars only", async () => {
    const as = await school();
    const booked = await as(DEMO.parent).conferences.book({
      slotId: "conference-2",
      studentId: DEMO.student612,
    });
    expect(booked.booking?.studentId).toBe(DEMO.student612);

    const meeting = (events: { id: string }[]) => events.some((e) => e.id === "event-conference-2");
    expect(meeting(await as(DEMO.parent).calendar.events(range))).toBe(true);
    expect(meeting(await as(DEMO.teacher).calendar.events(range))).toBe(true);
    expect(meeting(await as(otherParent).calendar.events(range))).toBe(false);
    expect((await as(otherParent).conferences.list()).map((s) => s.id)).not.toContain(
      "conference-2",
    );
    // Narrowed to another child, the parent's calendar leaves it out.
    expect(
      meeting(await as(DEMO.parent).calendar.events({ ...range, studentId: DEMO.studentK5 })),
    ).toBe(false);

    await expect(
      as(DEMO.parent).conferences.book({ slotId: "conference-3", studentId: DEMO.student612 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      as(DEMO.parent).conferences.book({ slotId: "conference-1", studentId: DEMO.student612 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      as(DEMO.parent).conferences.book({ slotId: "conference-3", studentId: DEMO.studentK5 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      as(otherParent).conferences.book({ slotId: "conference-3", studentId: DEMO.student612 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("lets the family cancel their booking, and only the teacher remove a slot", async () => {
    const as = await school();
    await as(DEMO.parent).conferences.book({ slotId: "conference-2", studentId: DEMO.student612 });
    await expect(
      as(otherParent).conferences.cancel({ slotId: "conference-2" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await as(DEMO.parent).conferences.cancel({ slotId: "conference-2" });
    const open = await as(DEMO.parent).conferences.list();
    expect(open.find((s) => s.id === "conference-2")?.booking).toBeUndefined();

    await as(DEMO.teacher).conferences.cancel({ slotId: "conference-1" });
    expect((await as(otherParent).conferences.list()).map((s) => s.id)).not.toContain(
      "conference-1",
    );
  });

  it("refuses a booking that overlaps one the same family already has, naming the clash", async () => {
    const as = await school();
    await as(DEMO.parent).conferences.book({ slotId: "conference-2", studentId: DEMO.student612 });
    // The sibling's teacher offers a time that overlaps conference-2 (13:15–13:30).
    const [clashing] = await as(siblingTeacher).conferences.offer({
      date: "2026-12-11",
      time: "13:20",
      minutes: 15,
      count: 1,
    });
    await expect(
      as(DEMO.parent).conferences.book({ slotId: clashing!.id, studentId: DEMO.studentK5 }),
    ).rejects.toMatchObject({ code: "CONFLICT", data: { clashWith: "conference-2" } });

    // Once the first booking is cancelled, the time is free for the family again.
    await as(DEMO.parent).conferences.cancel({ slotId: "conference-2" });
    const booked = await as(DEMO.parent).conferences.book({
      slotId: clashing!.id,
      studentId: DEMO.studentK5,
    });
    expect(booked.booking?.studentId).toBe(DEMO.studentK5);
  });

  it("never names or counts a half-sibling's booking the parent isn't a guardian of (issue 281)", async () => {
    // The demo parent's child has a second home, with a half-sibling who isn't the demo parent's.
    const db = generateDataset();
    db.families.push({
      id: "family-second-home",
      schoolId: db.school.id,
      name: "Second home",
      guardianIds: [otherParent],
      studentIds: [DEMO.student612, otherChild],
    });
    let viewer: string = otherParent;
    const client = createRouterClient(createFakeRouter(db), {
      context: () => ({ viewerId: viewer }),
    });
    const halfSiblingTeacher = data.sections.find(
      (s) => s.studentIds.includes(otherChild) && !s.teacherIds.includes(DEMO.teacher),
    )!.teacherIds[0]!;
    viewer = halfSiblingTeacher;
    // Overlaps conference-2 (13:15–13:30).
    const [theirs] = await client.conferences.offer({
      date: "2026-12-11",
      time: "13:20",
      minutes: 15,
      count: 1,
    });
    viewer = otherParent;
    await client.conferences.book({ slotId: theirs!.id, studentId: otherChild });
    viewer = DEMO.parent;
    const booked = await client.conferences.book({
      slotId: "conference-2",
      studentId: DEMO.student612,
    });
    expect(booked.booking?.studentId).toBe(DEMO.student612);
  });

  it("tells the family which meeting was cancelled when the teacher removes a booked time", async () => {
    const as = await school();
    await as(DEMO.parent).conferences.book({ slotId: "conference-2", studentId: DEMO.student612 });
    const before = await as(otherParent).messaging.threads();
    await as(DEMO.teacher).conferences.cancel({ slotId: "conference-2" });

    // Find it by subject: its stamp is the wall-clock time, so it isn't always the newest thread.
    const notice = (await as(DEMO.parent).messaging.threads()).find((t) =>
      t.subject.startsWith("Conference cancelled"),
    );
    expect(notice?.unread).toBe(true);
    expect(notice?.studentId).toBe(DEMO.student612);
    expect(notice?.participantIds).toContain(DEMO.teacher);
    expect(notice?.messages.at(-1)?.body).toMatch(/cancelled.*December 11, 2026 at 13:15/);
    // Only that family hears about it, and removing an open time sends nothing.
    expect(await as(otherParent).messaging.threads()).toEqual(before);
    const count = (await as(DEMO.parent).messaging.threads()).length;
    await as(DEMO.teacher).conferences.cancel({ slotId: "conference-3" });
    expect(await as(DEMO.parent).messaging.threads()).toHaveLength(count);
  });

  it("tells each parent in their own language when the teacher cancels (issue 281)", async () => {
    const as = await school();
    await as(DEMO.parent).core.setLanguage({ language: "ar" });
    await as(DEMO.parent).conferences.book({ slotId: "conference-2", studentId: DEMO.student612 });
    await as(DEMO.teacher).conferences.cancel({ slotId: "conference-2" });
    const notice = (await as(DEMO.parent).messaging.threads()).find(
      (t) => t.studentId === DEMO.student612 && t.subject.startsWith("أُلغي"),
    );
    expect(notice?.messages.at(-1)?.body).toContain("13:15");
    expect(notice?.messages.at(-1)?.body).not.toMatch(/cancelled|December/);
  });

  it("lets a teacher offer back-to-back slots without overlaps or past dates", async () => {
    const as = await school();
    const offered = await as(DEMO.teacher).conferences.offer({
      date: "2026-12-14",
      time: "15:00",
      minutes: 20,
      count: 3,
    });
    expect(offered.map((s) => [s.startsAt, s.endsAt])).toEqual([
      ["2026-12-14T15:00:00", "2026-12-14T15:20:00"],
      ["2026-12-14T15:20:00", "2026-12-14T15:40:00"],
      ["2026-12-14T15:40:00", "2026-12-14T16:00:00"],
    ]);
    const slot = { date: "2026-12-14", time: "15:50", minutes: 15, count: 1 };
    await expect(as(DEMO.teacher).conferences.offer(slot)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(
      as(DEMO.teacher).conferences.offer({ ...slot, date: "2026-12-01" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      as(DEMO.teacher).conferences.offer({ ...slot, time: "23:50" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(as(DEMO.parent).conferences.offer(slot)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
