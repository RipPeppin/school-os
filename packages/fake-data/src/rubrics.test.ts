// Rubrics (issue 195): building one, picking levels, and who sees the picks.
import { describe, expect, it } from "vitest";
import { DEMO, createFakeClient, generateDataset } from "./index.ts";

const data = generateDataset();
const rubric = data.rubrics[0]!;
const id = rubric.assignmentId;
const layla = data.people.find((p) => p.id === "student-demo-10")!.id;
const criteria = [
  {
    title: "Accuracy",
    levels: [
      { title: "All", points: 6 },
      { title: "Some", points: 2 },
    ],
  },
  {
    title: "Neatness",
    levels: [
      { title: "Neat", points: 4 },
      { title: "Messy", points: 0 },
    ],
  },
];

/** One shared fake school, so the teacher's changes are there when others look. */
function school() {
  let viewer: string = DEMO.teacher;
  const client = createFakeClient({ getViewerId: () => viewer });
  return (who: string) => ((viewer = who), client);
}

describe("rubrics", () => {
  it("sets the assignment's points to the rubric's best total, and removes it when emptied", async () => {
    const as = school();
    await as(DEMO.teacher).rubrics.save({ assignmentId: id, criteria });
    const { assignment } = await as(DEMO.teacher).assignments.get({ assignmentId: id });
    expect(assignment.lineItem.pointsPossible).toBe(10);
    expect(await as(DEMO.teacher).rubrics.save({ assignmentId: id, criteria: [] })).toBeNull();
    expect((await as(DEMO.teacher).rubrics.get({ assignmentId: id })).rubric).toBeNull();
  });

  it("shows the student their picks once the work is posted", async () => {
    const as = school();
    await as(DEMO.teacher).rubrics.assess({
      assignmentId: id,
      studentId: layla,
      picks: [0, 1, null],
    });
    expect((await as(layla).rubrics.get({ assignmentId: id })).picks).toEqual([0, 1, null]);
    await as(DEMO.teacher).assignments.setPosted({ assignmentId: id, posted: false });
    const held = await as(layla).rubrics.get({ assignmentId: id });
    expect(held.rubric).toEqual(rubric);
    expect(held.picks).toBeNull();
    const staff = await as(DEMO.teacher).rubrics.get({ assignmentId: id, studentId: layla });
    expect(staff.picks).toEqual([0, 1, null]);
  });

  it("refuses picks that do not fit, and drops old picks when the criteria change", async () => {
    const as = school();
    const assess = (picks: (number | null)[]) =>
      as(DEMO.teacher).rubrics.assess({ assignmentId: id, studentId: layla, picks });
    await expect(assess([0, 1])).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(assess([0, 1, 3])).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await assess([2, 2, 2]);
    await as(DEMO.teacher).rubrics.save({ assignmentId: id, criteria });
    const staff = await as(DEMO.teacher).rubrics.get({ assignmentId: id, studentId: layla });
    expect(staff.picks).toBeNull();
  });

  it("keeps rubrics to the class's graders and off quizzes", async () => {
    const as = school();
    await expect(
      as(layla).rubrics.assess({ assignmentId: id, studentId: layla, picks: [0, 0, 0] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(as(layla).rubrics.save({ assignmentId: id, criteria })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const quiz = data.quizzes[0]!.assignmentId;
    await expect(
      as(DEMO.teacher).rubrics.save({ assignmentId: quiz, criteria }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
