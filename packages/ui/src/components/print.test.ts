import { describe, expect, it } from "vitest";
import { pageRule } from "./print.tsx";

describe("pageRule", () => {
  it("sets the paper and numbers pages in the person's words", () => {
    const rule = pageRule("a4", "Page {page} of {pages}");
    expect(rule).toContain("size: A4");
    expect(rule).toContain('content: "Page " counter(page) " of " counter(pages);');
    expect(rule).not.toContain("@bottom-left");
  });

  it("keeps Arabic word order and adds the confidential line on every page", () => {
    const rule = pageRule("letter", "صفحة {page} من {pages}", "سري");
    expect(rule).toContain("size: letter");
    expect(rule).toContain('"صفحة " counter(page) " من " counter(pages)');
    expect(rule).toContain('@bottom-left { content: "سري";');
  });

  it("can't break out of the CSS string", () => {
    const rule = pageRule("letter", 'Page {page} "}; body{display:none', "a\\b");
    expect(rule).toContain('" \\"}; body{display:none"');
    expect(rule).toContain('"a\\\\b"');
  });
});
