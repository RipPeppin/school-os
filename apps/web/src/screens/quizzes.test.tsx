// @vitest-environment happy-dom-server
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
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

afterEach(() => {
  vi.useRealTimers();
});

/** The fake school's one quiz, in the demo teacher's Geometry class. */
async function geometryQuiz() {
  const school = fakeSchool(DEMO.teacher);
  const sections = await school.client.core.sections({});
  const geometry = sections.find((s) => s.courseName === "Geometry")!;
  return { school, sectionId: geometry.id, assignmentId: `${geometry.id}-quiz-1` };
}

describeServer("the quiz builder", () => {
  it("adds, reorders and removes questions, and won't save an unfinished one", async () => {
    const { school, sectionId, assignmentId } = await geometryQuiz();
    const before = await school.client.quizzes.get({ assignmentId });
    const count = before!.questions.length;
    await renderApp(`/classes/${sectionId}/assignments/${assignmentId}/questions`, school);

    await findText(`Question ${count}`);
    expect((await findButton("Move question 1 up")).hasAttribute("disabled")).toBe(true);
    expect((await findButton(`Move question ${count} down`)).hasAttribute("disabled")).toBe(true);

    await click(await findButton("Add a question"));
    await findText(`Question ${count + 1}`);
    // A blank question blocks the save and says what it still needs.
    await click(await findButton("Save questions"));
    await findText(
      "Write the question, give it points, fill in every option and tick the right one.",
    );
    expect((await school.client.quizzes.get({ assignmentId }))!.questions).toHaveLength(count);

    // Moving the new question to the top carries what was typed into it.
    const promptFields = () =>
      [...document.querySelectorAll("label")]
        .filter((l) => l.textContent === "Question")
        .map((l) => document.getElementById(l.htmlFor))
        .filter((el) => el instanceof HTMLTextAreaElement);
    const prompts = () => promptFields().map((t) => t.value);
    const saved = prompts().slice(0, count);
    await type(promptFields().at(-1)!, "What is 2 + 2?");
    await click(await findButton(`Move question ${count + 1} up`));
    expect(prompts()[count - 1]).toBe("What is 2 + 2?");
    expect(prompts()[count]).toBe(saved.at(-1));

    await click(await findButton(`Remove question ${count}`));
    expect(prompts()).toEqual(saved);
    await click(await findButton("Save questions"));
    await findText("Questions saved");
  });

  it("refuses an attempts count outside 1 to 10", async () => {
    const { school, sectionId, assignmentId } = await geometryQuiz();
    await renderApp(`/classes/${sectionId}/assignments/${assignmentId}/questions`, school);
    const attempts = await findField("Attempts allowed");
    await type(attempts, "11");
    await click(await findButton("Save questions"));
    await findText("Allow from 1 to 10 attempts.");
    expect(attempts.getAttribute("aria-invalid")).toBe("true");
  });
});

describeServer("taking a quiz", () => {
  it("shows one question at a time, counts down, and hands itself in when time runs out", async () => {
    const { school, assignmentId } = await geometryQuiz();
    const quiz = (await school.client.quizzes.get({ assignmentId }))!;
    await school.client.quizzes.save({
      ...quiz,
      timeLimit: 1,
      shuffle: false,
      oneAtATime: true,
    });
    school.viewAs(DEMO.studentHigh);
    // Only the clock is faked: the screen's own waits still run.
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    await renderApp(`/work/${assignmentId}`, school);

    await findText("Time limit: 1 min.");
    await click(await findButton("Start the quiz"));
    await findText("Time left: 1:00");
    await findText(`Question 1 of ${quiz.questions.length}`);
    expect(queryText(quiz.questions[0]!.prompt)).toBe(true);
    expect(queryText(quiz.questions[1]!.prompt)).toBe(false);
    expect((await findButton("Previous question")).hasAttribute("disabled")).toBe(true);

    await click(await findButton("Next question"));
    await findText(`Question 2 of ${quiz.questions.length}`);
    expect(queryText(quiz.questions[0]!.prompt)).toBe(false);
    // Focus follows to the question shown, so a screen reader reads it.
    expect(document.activeElement?.textContent).toContain(quiz.questions[1]!.prompt);
    await click(await findButton("Previous question"));
    await findText(`Question 1 of ${quiz.questions.length}`);

    await act(() => vi.advanceTimersByTimeAsync(30_000));
    await findText("Time left: 0:30");
    expect(queryText("Less than a minute left.")).toBe(true);

    await act(() => vi.advanceTimersByTimeAsync(31_000));
    await waitFor(() => queryText("Attempt 1"), "the attempt to be handed in");
    expect(queryText("Hand in")).toBe(false);
  });
});

// Office staff see a class's work but don't change it (issue 401).
describeServer("class pages for staff who don't change grades", () => {
  it("shows quiz questions with their answers and no editing", async () => {
    const { school, sectionId, assignmentId } = await geometryQuiz();
    const office = fakeSchool(DEMO.office);
    const [student] = await school.client.core.roster({ sectionId });
    const before = (await school.client.quizzes.get({ assignmentId }))!;
    await school.client.quizzes.save({
      ...before,
      accommodations: [
        {
          studentId: student!.id,
          extraMinutes: 17,
          extraAttempts: 1,
          dueAt: "2026-12-18T15:00:00",
        },
      ],
    });
    await renderApp(`/classes/${sectionId}/assignments/${assignmentId}/questions`, office);
    await findText(before.questions[0]!.prompt);
    await findText("Extra minutes: 17");
    await findText("Own due date: ");
    expect(buttons("Save questions")).toHaveLength(0);
    expect(buttons("Add a question")).toHaveLength(0);
  });

  it("says when an assignment has no rubric, instead of an empty page or a form", async () => {
    const { school, sectionId } = await geometryQuiz();
    const { assignments: rows } = await school.client.assignments.list({ sectionId });
    const assignments = rows.map((row) => row.assignment);
    const rubrics = await Promise.all(
      assignments.map((a) => school.client.rubrics.get({ assignmentId: a.lineItem.id })),
    );
    const plain = assignments.find((a, i) => a.submission !== "quiz" && !rubrics[i]!.rubric)!;
    await renderApp(
      `/classes/${sectionId}/assignments/${plain.lineItem.id}/rubric`,
      fakeSchool(DEMO.office),
    );
    await findText("This assignment has no rubric yet.");
    expect(buttons("Save rubric")).toHaveLength(0);
  });

  it("doesn't offer a new discussion", async () => {
    const { school, sectionId } = await geometryQuiz();
    await school.client.discussions.create({
      sectionId,
      title: "Where do you see right angles?",
      prompt: { type: "doc", content: [] },
      minWords: 0,
      postFirst: false,
      graded: null,
    });
    await renderApp(`/classes/${sectionId}/discussions`, fakeSchool(DEMO.office));
    await findText("Where do you see right angles?");
    expect(buttons("New discussion")).toHaveLength(0);
  });

  it("offers a new discussion to the class's teacher", async () => {
    const { school, sectionId } = await geometryQuiz();
    await renderApp(`/classes/${sectionId}/discussions`, school);
    expect(await findButton("New discussion")).toBeTruthy();
  });
});
