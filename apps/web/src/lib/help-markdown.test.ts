import { describe, expect, it } from "vitest";

import { parseHelp } from "./help-markdown.ts";

describe("parseHelp", () => {
  it("reads headings, paragraphs, nested lists and bold", () => {
    const blocks = parseHelp(
      "# Title\n\nOpen **Grades**.\n\n1. One\n2. Two:\n   - **A:** a\n   - B\n\n- Dot",
    );
    expect(blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "list", "list"]);
    expect(blocks[1]).toEqual({
      type: "paragraph",
      text: [
        { text: "Open ", bold: false },
        { text: "Grades", bold: true },
        { text: ".", bold: false },
      ],
    });
    const ol = blocks[2];
    if (ol?.type !== "list") throw new Error("expected a list");
    expect(ol.ordered).toBe(true);
    expect(ol.items).toHaveLength(2);
    expect(ol.items[1]!.children).toHaveLength(2);
  });

  it("shows a link as its text", () => {
    expect(parseHelp("See [How do I enter grades?](/enter-grades/).")).toEqual([
      { type: "paragraph", text: [{ text: "See How do I enter grades?.", bold: false }] },
    ]);
  });

  it("turns the frontmatter title into the first heading", () => {
    const [first, second] = parseHelp('---\ntitle: "How do I?"\n---\n\nBody.');
    expect(first).toEqual({
      type: "heading",
      level: 1,
      text: [{ text: "How do I?", bold: false }],
    });
    expect(second?.type).toBe("paragraph");
  });

  it("reads every help page without leaving Markdown marks behind", () => {
    const pages = import.meta.glob<string>("../../../help/src/content/docs/**/*.md", {
      query: "?raw",
      import: "default",
      eager: true,
    });
    expect(Object.keys(pages).length).toBeGreaterThan(5);
    for (const [file, md] of Object.entries(pages)) {
      const text = JSON.stringify(parseHelp(md));
      expect({ file, text }).not.toMatchObject({
        text: expect.stringMatching(/\*\*|"#|---|title:|\]\(/),
      });
    }
  });

  it("links only to help pages that exist", () => {
    const dir = "../../../help/src/content/docs/";
    const pages = import.meta.glob<string>("../../../help/src/content/docs/**/*.md", {
      query: "?raw",
      import: "default",
      eager: true,
    });
    for (const [file, md] of Object.entries(pages)) {
      for (const [, slug] of md.matchAll(/\]\(\/([^)]*?)\/?\)/g)) {
        // "/" and "/ar/" are folders, so they lead to index.md and ar/index.md.
        const found = `${dir}${slug}.md` in pages || `${dir}${slug}${slug && "/"}index.md` in pages;
        expect([file, slug, found]).toEqual([file, slug, true]);
      }
    }
  });

  it("gives each Arabic page the same steps, headings and links as its English page", () => {
    const dir = "../../../help/src/content/docs/";
    const pages = import.meta.glob<string>("../../../help/src/content/docs/**/*.md", {
      query: "?raw",
      import: "default",
      eager: true,
    });
    const shape = (md: string) =>
      [/^ *\d+\. /gm, /^## /gm, /^ *- /gm, /\]\(\//g].map((re) => md.match(re)?.length ?? 0);
    for (const [file, md] of Object.entries(pages)) {
      if (file.startsWith(`${dir}ar/`)) continue;
      const ar = pages[file.replace(dir, `${dir}ar/`)] ?? "";
      expect([file, shape(ar)]).toEqual([file, shape(md)]);
    }
  });
});
