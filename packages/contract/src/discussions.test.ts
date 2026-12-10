import { describe, expect, it } from "vitest";
import { countWords, wordCount } from "./discussions.ts";

const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

describe("wordCount", () => {
  it("counts English and Arabic words, not punctuation", () => {
    expect(countWords("Hello, world!")).toBe(2);
    expect(countWords("مرحبا بكم في المدرسة")).toBe(4);
    expect(countWords("  — ")).toBe(0);
  });

  it("keeps words in separate paragraphs apart", () => {
    expect(wordCount({ type: "doc", content: [p("one"), p("two three")] })).toBe(3);
  });

  it("counts an empty document as zero", () => {
    expect(wordCount({ type: "doc" })).toBe(0);
  });
});
