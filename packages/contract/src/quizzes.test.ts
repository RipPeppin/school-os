import { describe, expect, it } from "vitest";
import {
  QuizDraft,
  forStudent,
  inQuizOrder,
  layoutFor,
  markQuiz,
  shownQuestions,
  type QuizQuestion,
} from "./quizzes.ts";

const questions: QuizQuestion[] = [
  { kind: "choice", prompt: "2 + 2?", points: 1, options: ["3", "4"], correct: [1] },
  { kind: "choice", prompt: "Primes?", points: 2, options: ["2", "3", "4"], correct: [0, 1] },
  { kind: "trueFalse", prompt: "A square is a rectangle.", points: 1, correct: true },
  { kind: "short", prompt: "Capital of Egypt?", points: 1, accepted: ["Cairo", "القاهرة"] },
  { kind: "number", prompt: "Half of 7.5?", points: 1, answer: 3.75, tolerance: 0.01 },
];

describe("markQuiz", () => {
  it("gives full points for right answers, ignoring case and spaces in short answers", () => {
    const { score, right } = markQuiz(questions, [
      { kind: "choice", picked: [1] },
      { kind: "choice", picked: [1, 0] },
      { kind: "trueFalse", value: true },
      { kind: "short", text: "  cAIRO " },
      { kind: "number", value: 3.751 },
    ]);
    expect(right).toEqual([true, true, true, true, true]);
    expect(score).toBe(6);
  });

  it("needs every right option, and counts missing or wrong answers as zero", () => {
    const { score, right } = markQuiz(questions, [
      { kind: "choice", picked: [0] },
      { kind: "choice", picked: [0] },
      { kind: "trueFalse", value: null },
      { kind: "short", text: "" },
    ]);
    expect(right).toEqual([false, false, false, false, false]);
    expect(score).toBe(0);
  });

  it("hides the right answers from students", () => {
    const shown = forStudent(questions);
    expect(JSON.stringify(shown)).not.toMatch(/correct|accepted|Cairo|3\.75/);
    expect(shown[1]).toMatchObject({ kind: "choice", multiple: true });
  });

  it("refuses a right answer that isn't one of the options", () => {
    const bad = { kind: "choice", prompt: "?", points: 1, options: ["a", "b"], correct: [2] };
    expect(QuizDraft.safeParse({ assignmentId: "a", questions: [bad], attempts: 1 }).success).toBe(
      false,
    );
  });
});

describe("shuffled attempts", () => {
  // Fisher-Yates with a "random" of 0 moves each list's first item to the end.
  const first = () => 0;

  it("keeps the teacher's order when shuffle is off", () => {
    const layout = layoutFor(questions, false);
    expect(layout.order).toEqual([0, 1, 2, 3, 4]);
    expect(shownQuestions(questions, layout)).toEqual(forStudent(questions));
  });

  it("shuffles questions and options, and marks answers given in the shown order", () => {
    const layout = layoutFor(questions, true, first);
    const shown = shownQuestions(questions, layout);
    expect(shown.map((q) => q.prompt)).toEqual([
      "Primes?",
      "A square is a rectangle.",
      "Capital of Egypt?",
      "Half of 7.5?",
      "2 + 2?",
    ]);
    expect(shown[0]).toMatchObject({ options: ["3", "4", "2"], multiple: true });
    const answers = inQuizOrder(questions, layout, [
      { kind: "choice", picked: [0, 2] },
      { kind: "trueFalse", value: true },
      { kind: "short", text: "Cairo" },
      { kind: "number", value: 3.75 },
      { kind: "choice", picked: [0] },
    ]);
    expect(answers && markQuiz(questions, answers).score).toBe(6);
  });

  it("refuses answers that don't fit what was shown", () => {
    const layout = layoutFor(questions, false);
    const fits = [
      { kind: "choice" as const, picked: [1] },
      { kind: "choice" as const, picked: [0] },
      { kind: "trueFalse" as const, value: true },
      { kind: "short" as const, text: "" },
      { kind: "number" as const, value: null },
    ];
    expect(inQuizOrder(questions, layout, fits)).not.toBeNull();
    expect(inQuizOrder(questions, layout, fits.slice(1))).toBeNull();
    expect(
      inQuizOrder(questions, layout, [{ kind: "choice", picked: [2] }, ...fits.slice(1)]),
    ).toBeNull();
    expect(
      inQuizOrder(questions, layout, [...fits.slice(0, 4), { kind: "short", text: "5" }]),
    ).toBeNull();
  });
});
