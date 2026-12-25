import { describe, expect, it } from "vitest";
import { answered, emptyAnswer, mmss } from "./answers.ts";

describe("quiz answers", () => {
  it("starts a fill-in with one empty text per blank, and counts it blank until all are filled", () => {
    const a = emptyAnswer({ kind: "blank", id: "q1", prompt: "A ___ and a ___.", points: 2 });
    expect(a).toEqual({ kind: "blank", texts: ["", ""] });
    expect(answered({ kind: "blank", texts: ["cat", " "] })).toBe(false);
    expect(answered({ kind: "blank", texts: ["cat", "dog"] })).toBe(true);
  });

  it("counts a partly matched question as blank", () => {
    expect(answered({ kind: "matching", picked: [0, null] })).toBe(false);
    expect(answered({ kind: "matching", picked: [0, 1] })).toBe(true);
  });

  it("counts false as an answer to a true or false question", () => {
    expect(answered({ kind: "trueFalse", value: false })).toBe(true);
    expect(answered({ kind: "trueFalse", value: null })).toBe(false);
  });

  it("shows the clock as minutes and padded seconds", () => {
    expect(mmss(245)).toBe("4:05");
    expect(mmss(0)).toBe("0:00");
  });
});
