// @vitest-environment happy-dom-server
// What the screens say about a closed quarter (issue 893). The fake school's Quarter 1 ended on Oct 23.
import { PersonId, SectionId } from "@school-os/contract";
import { act } from "react";
import { beforeAll, expect, it } from "vitest";
import {
  buttons,
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findField,
  findText,
  queryText,
  renderApp,
  type,
  waitFor,
} from "../testing/app.tsx";

const NOW = "2026-12-09T15:00:00Z";
let setNow: (iso: string) => void;
beforeAll(async () => {
  ({ setNow } = await import("../../../server/src/clock.ts"));
});

type ResultInput = Parameters<ReturnType<typeof fakeSchool>["client"]["gradebook"]["setResult"]>[0];

/** Layla's essay quizzes in Geometry by the principal, who may still add to a closed quarter. */
async function essays() {
  const { school, sectionId } = await geometry(DEMO.principal);
  const student = fakeSchool(DEMO.studentHigh).client.quizzes;
  const studentId = PersonId.parse(DEMO.studentHigh);
  const [category] = (await school.client.assignments.list({ sectionId })).categories;
  /** One due on `due`, given `mark` first and handed in after it. */
  const handedIn = async (due: string, mark?: Pick<ResultInput, "score" | "status">) => {
    const { lineItem } = await school.client.assignments.save({
      sectionId,
      categoryId: category!.id,
      title: "Why do leaves fall?",
      kind: "quiz",
      description: "",
      dueAt: `${due}T15:00:00`,
      pointsPossible: 10,
      submission: "quiz",
      attachments: [],
    });
    const assignmentId = lineItem.id;
    await school.client.quizzes.save({
      assignmentId,
      questions: [{ kind: "essay", id: "q", prompt: "Why?", points: 10 }],
      attempts: 1,
      accommodations: [],
    });
    await school.client.assignments.setPosted({ assignmentId, posted: true });
    if (mark)
      await school.client.gradebook.setResult({ lineItemId: assignmentId, studentId, ...mark });
    await student.start({ assignmentId });
    await student.submit({ assignmentId, answers: [{ kind: "essay", text: "To save water." }] });
    return assignmentId;
  };
  /** The result as the grading page gets it. */
  const resultOf = async (assignmentId: string) =>
    (await school.client.assignments.queue({ assignmentId })).entries.find(
      (e) => e.student.id === studentId,
    )!;
  return { school, sectionId, studentId, handedIn, resultOf };
}

/** The demo teacher's Geometry class, which the high-school demo student is in. */
async function geometry(viewer = DEMO.teacher) {
  const school = fakeSchool(viewer);
  const sections = await school.client.core.sections({});
  const { id } = sections.find((s) => s.courseName === "Geometry")!;
  return { school, sectionId: SectionId.parse(id) };
}

describeServer("a closed quarter on the screens", () => {
  it("never saves grading rules over a promise the school has changed since", async () => {
    const { school, sectionId } = await geometry();
    const principal = fakeSchool(DEMO.principal);
    await principal.client.gradebook.setClosedGrades({ rules: "keep" });
    const averages = async () =>
      (await school.client.gradebook.section({ sectionId, gradingPeriodId: "q1" })).averages;
    const before = await averages();
    await renderApp(`/classes/${sectionId}/grades`, school);
    await click(await findButton("Grading rules"));
    await findText("Closed quarters keep their grades: Quarter 1.");
    await type(await findField("Missing work: percent given"), "60");
    await principal.client.gradebook.setClosedGrades({ rules: "change" });

    await click(await findButton("Save rules"));
    const mine = await findButton("Save mine in place of the other version");
    // By the time it asks again, the dialog and the question both say the new effect.
    expect(queryText("Closed quarters keep their grades")).toBe(false);
    expect(mine.closest("[role=group]")?.textContent).toContain(
      "Your school lets closed quarters change too: Quarter 1.",
    );
    expect(await averages()).toEqual(before);
    await click(mine);
    await findText("Grading rules saved");
    expect((await school.client.gradebook.gradingRules({ sectionId })).missingPercent).toBe(60);
    await principal.client.gradebook.setClosedGrades({ rules: "keep" });
  });

  it("saves only the choice that differs, when a refresh brings a newer one", async () => {
    const other = fakeSchool(DEMO.principal).client.gradebook;
    const start = await other.closedGrades({});
    const field = async (name: string) => {
      const found = await findField(name);
      if (!(found instanceof HTMLInputElement)) throw new Error(name);
      return found;
    };
    try {
      await other.setClosedGrades({ rules: "keep", scores: "teachers" });
      const { queryClient } = await renderApp("/school-settings", DEMO.principal);
      await click(await field("People the school picks"));
      await click(await field("The class's teachers"));
      await other.setClosedGrades({ scores: "noOne" });
      await act(() => queryClient.invalidateQueries());
      const noOne = await field("No one");
      await waitFor(() => noOne.checked, "the other person's choice");
      expect(queryText("Every teacher can then correct")).toBe(false);
      await click(await field("Closed quarters change too"));
      await click(await findButton("Save closed quarters"));
      await findText("Saved");
      expect(await other.closedGrades({})).toEqual({ rules: "change", scores: "noOne" });
    } finally {
      await other.setClosedGrades(start);
    }
  });

  it("says when a quiz was taken by its attempts, not by the score", async () => {
    const { school, sectionId } = await geometry();
    const [category] = (await school.client.assignments.list({ sectionId })).categories;
    const studentId = PersonId.parse(DEMO.studentHigh);
    const principal = fakeSchool(DEMO.principal);
    const student = fakeSchool(DEMO.studentHigh).client.quizzes;
    const quiz = async (essay = false) => {
      const { lineItem } = await principal.client.assignments.save({
        sectionId,
        categoryId: category!.id,
        title: "Angles",
        kind: "quiz",
        description: "",
        dueAt: "2026-10-20T15:00:00",
        pointsPossible: 10,
        submission: "quiz",
        attachments: [],
      });
      await principal.client.quizzes.save({
        assignmentId: lineItem.id,
        questions: [
          essay
            ? { kind: "essay", id: "q", prompt: "Why?", points: 10 }
            : { kind: "trueFalse", id: "q", prompt: "Is 2 even?", points: 10, correct: true },
        ],
        attempts: 2,
        accommodations: [],
      });
      return lineItem.id;
    };
    const take = async (assignmentId: string) => {
      await student.start({ assignmentId });
      await student.submit({ assignmentId, answers: [{ kind: "trueFalse", value: true }] });
    };
    const set = school.client.gradebook.setResult;
    const quizzes: string[] = [];
    try {
      setNow("2026-10-19T15:00:00Z");
      for (let n = 0; n < 6; n++) quizzes.push(await quiz());
      const [cleared, excused, late, typed, typedOver, plain] = quizzes;
      await take(cleared!);
      await set({ lineItemId: cleared!, studentId, score: null });
      await set({ lineItemId: excused!, studentId, score: null, status: "excused" });
      await take(excused!);
      await set({ lineItemId: late!, studentId, score: null, status: "missing" });
      await set({ lineItemId: typed!, studentId, score: 7 });
      await take(typedOver!);
      await set({ lineItemId: typedOver!, studentId, score: 7 });
      await take(plain!);
      const unmarked = await quiz(true);
      quizzes.push(unmarked);
      await student.start({ assignmentId: unmarked });
      await student.submit({ assignmentId: unmarked, answers: [{ kind: "essay", text: "So." }] });
    } finally {
      setNow(NOW);
    }
    await take(quizzes[2]!);
    const { entries } = await school.client.assignments.queue({ assignmentId: quizzes[0]! });
    const { givenName, familyName } = entries.find((e) => e.student.id === studentId)!.student;
    const said = [];
    let app: Awaited<ReturnType<typeof renderApp>> | undefined;
    for (const assignmentId of quizzes) {
      const path = `/classes/${sectionId}/assignments/${assignmentId}`;
      if (app) await act(async () => app?.router.history.push(path));
      else app = await renderApp(path, principal);
      await click(await findButton(new RegExp(`^${familyName}, ${givenName}`)));
      await waitFor(
        () => document.querySelector(`form[aria-label="${givenName} ${familyName}"]`),
        "the form",
      );
      const taken = await findText(/^(Took the quiz on|Hasn't taken the quiz)/);
      said.push([taken.textContent, queryText("It was turned in after Quarter 1 closed")]);
    }
    expect(said).toEqual([
      ["Took the quiz on Mon, Oct 19.", false],
      ["Took the quiz on Mon, Oct 19.", false],
      ["Took the quiz on Wed, Dec 9.", true],
      ["Hasn't taken the quiz yet.", false],
      ["Took the quiz on Mon, Oct 19.", false],
      ["Took the quiz on Mon, Oct 19. The best attempt is the score.", false],
      ["Took the quiz on Mon, Oct 19.", false],
    ]);
  });

  it.each(
    // Due in the open quarter, then in the closed one.
    ["2026-12-05", "2026-10-20"].flatMap((due) => [
      { due, mark: undefined },
      ...(["missing", "late", "excused", "graded"] as const).flatMap((status) =>
        [null, 0].map((score) => ({ due, mark: { score, status } })),
      ),
    ]),
  )("changes no score or mark when only a comment is saved: $due $mark", async ({ due, mark }) => {
    const { school, sectionId, studentId, handedIn, resultOf } = await essays();
    const parent = fakeSchool(DEMO.parent).client.gradebook;
    const missing = async () => {
      const gradingPeriodId = due === "2026-12-05" ? "q2" : "q1";
      const grades = await parent.studentGrades({ studentId, gradingPeriodId });
      return grades.find((g) => g.section.id === sectionId)!.missingCount;
    };
    const others = await missing();
    const id = await handedIn(due, mark);
    const { result, student } = await resultOf(id);
    // Handed in after its mark, which a typed zero and a closed quarter keep.
    const kept = mark?.status === "missing" && (mark.score === 0 || due === "2026-10-20");
    expect(result?.status === "missing").toBe(kept);
    expect(!!result?.handedInSince).toBe(kept);
    expect(await missing()).toBe(others + (kept ? 1 : 0));

    const name = `${student.givenName} ${student.familyName}`;
    await renderApp(`/classes/${sectionId}/assignments/${id}`, school);
    await click(await findButton(new RegExp(`^${student.familyName}, ${student.givenName}`)));
    const form = await waitFor(
      () => document.querySelector<HTMLElement>(`form[aria-label="${name}"]`),
      "the form",
    );
    await type(await findField("Comment for the student"), "Thank you.");
    await click(await findButton("Save and next", form));
    await findText(`Saved for ${name}`);
    expect((await resultOf(id)).result).toEqual({ ...result, comment: "Thank you." });
    expect(await missing()).toBe(others + (kept ? 1 : 0));
  });

  it("tells a parent that work turned in after its mark still counts as missing", async () => {
    const { sectionId, studentId, handedIn } = await essays();
    await handedIn("2026-12-05", { score: 0, status: "missing" });
    await renderApp(`/classes/${sectionId}/student/${studentId}`, DEMO.parent);
    // Exactly this: the open quarter's page doesn't say that it closed.
    expect((await findText("It still counts as missing.")).textContent).toBe(
      "Turned in. It still counts as missing.",
    );
  });

  it("says so when it can't tell who may change closed grades, and tries again", async () => {
    const { school, sectionId } = await geometry(DEMO.principal);
    const { client, network } = school;
    const { lineItems } = await client.gradebook.section({ sectionId, gradingPeriodId: "q1" });
    network.refuse = "gradebook/closedAccess";
    await renderApp(`/classes/${sectionId}/assignments/${lineItems[0]!.id}`, school);
    await findText("Quarter 1 is closed, so its grades are locked.");
    const retry = await findButton("Try again");
    network.refuse = undefined;
    await click(retry);
    await findText("Quarter 1 is closed. You can still correct its grades");
    expect(buttons("Try again")).toHaveLength(0);
  });
});
