// Issue 484: the answer checks and counts behind anonymous survey results.
import { type SurveyQuestion } from "@school-os/contract";
import { describe, expect, it } from "vitest";
import { checkAnswers, tally } from "./surveys.ts";

const questions: SurveyQuestion[] = [
  { kind: "agree", text: "I feel safe at school." },
  { kind: "choice", text: "Best day?", options: ["Mon", "Fri"] },
  { kind: "long", text: "Anything else?" },
];

describe("tally", () => {
  it("counts each point, sorts written answers, and hides a question fewer than five answered", () => {
    const rows = [
      [4, 0, "Zebra"],
      [4, 1, null],
      [3, 1, "apple"],
      [0, 1, null],
      [4, null, "Mango"],
    ];
    expect(tally(questions, rows, 5)).toEqual([
      { kind: "counts", answered: 5, counts: [1, 0, 0, 1, 3] },
      { kind: "hidden" },
      { kind: "hidden" },
    ]);
    expect(tally(questions, [...rows, [1, 0, "kiwi"], [2, 0, "Apple"]], 5)[2]).toEqual({
      kind: "texts",
      answered: 5,
      texts: ["Apple", "Mango", "Zebra", "apple", "kiwi"],
    });
  });
});

describe("checkAnswers", () => {
  it("takes one answer of the right kind per question, blank as skipped", () => {
    expect(checkAnswers(questions, [2, 1, "  "])).toEqual([2, 1, null]);
    expect(checkAnswers(questions, [null, null, null])).toEqual([null, null, null]);
  });

  it.each([
    ["too few answers", [1, 1]],
    ["a point past the scale", [5, 1, null]],
    ["an option that isn't there", [1, 2, null]],
    ["text for a scale", ["x", 1, null]],
    ["a number for text", [1, 1, 3]],
  ])("refuses %s", (_name, answers) => {
    expect(checkAnswers(questions, answers)).toBeUndefined();
  });
});
