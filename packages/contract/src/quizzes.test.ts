import { describe, expect, it } from "vitest";
import { QuizDraft, forStudent, markQuiz, type QuizQuestion } from "./quizzes.ts";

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
