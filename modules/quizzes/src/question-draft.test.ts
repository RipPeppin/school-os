import { describe, expect, it } from "vitest";
import {
  emptyDraft,
  fromBrackets,
  fromQuestion,
  toBrackets,
  toQuestion,
} from "./question-draft.ts";

describe("question drafts", () => {
  it("leaves an empty question unfinished", () => {
    expect(toQuestion(emptyDraft())).toBeNull();
  });

  it("turns a filled-in choice draft into a question and back", () => {
    const draft = {
      ...emptyDraft(),
      prompt: "2 + 2?",
      options: [
        { text: "4", right: true },
        { text: "5", right: false },
      ],
    };
    const question = toQuestion(draft);
    expect(question).toMatchObject({ kind: "choice", options: ["4", "5"], correct: [0] });
    expect(question && fromQuestion(question).options).toEqual(draft.options);
    // The draft key is the question ID both ways, so edits keep answers matched (issue 307).
    expect(question && fromQuestion(question).key).toBe(draft.key);
  });

  it("keeps a blank's answers in brackets while editing", () => {
    expect(fromBrackets("The sky is [blue|azure] and grass is [green].")).toEqual({
      prompt: "The sky is ___ and grass is ___.",
      blanks: [["blue", "azure"], ["green"]],
    });
    expect(toBrackets("The sky is ___ and grass is ___.", [["blue", "azure"], ["green"]])).toBe(
      "The sky is [blue|azure] and grass is [green].",
    );
  });

  it("needs a number answer before a number question is finished", () => {
    const draft = { ...emptyDraft(), kind: "number" as const, prompt: "Pi?", answer: "" };
    expect(toQuestion(draft)).toBeNull();
    expect(toQuestion({ ...draft, answer: "3.14" })).toMatchObject({ answer: 3.14, tolerance: 0 });
  });
});
