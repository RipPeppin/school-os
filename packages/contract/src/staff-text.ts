// The message view, generated titles and server's quote check all use the same token boundaries.
// This separate entry keeps the Markdown lexer out of the application shell.
import { marked, type MarkedToken, type Token } from "marked";
export type { Token };

export function lexStaff(body: string) {
  if (!/[*_~`>[\]\n]|^(- |\d+\. )|https?:|www\./iu.test(body)) return null;
  try {
    return marked.lexer(body, { gfm: true });
  } catch {
    return null;
  }
}

// Unsupported tokens remain literal. Never turn HTML or remote images into live elements.
export function displayToken(token: Token): token is MarkedToken {
  return [
    "blockquote",
    "br",
    "code",
    "codespan",
    "del",
    "em",
    "escape",
    "link",
    "list",
    "list_item",
    "paragraph",
    "space",
    "strong",
    "text",
  ].includes(token.type);
}

const plain = (text: string) => text.replace(/\+\+([^+\n]+)\+\+/gu, "$1");

/** Link labels can be quoted. A URL hidden behind a label cannot be attributed to the author. */
export function hubPlain(body: string) {
  const tokens = lexStaff(body);
  if (!tokens) return plain(body);
  const visible = (list: Token[], depth: number): string =>
    list
      .map((token) => {
        if (depth > 10 || !displayToken(token)) return token.raw;
        switch (token.type) {
          case "text":
            return token.tokens ? visible(token.tokens, depth + 1) : plain(token.text);
          case "list":
            return token.items.map((item) => visible([item], depth + 1)).join("\n");
          case "paragraph":
            return visible(token.tokens, depth + 1) + (token.raw.endsWith("\n") ? "\n" : "");
          case "blockquote":
          case "list_item":
          case "em":
          case "strong":
          case "del":
            return visible(token.tokens, depth + 1);
          case "link":
          case "escape":
          case "codespan":
          case "code":
            return token.text;
          case "br":
            return "\n";
          case "checkbox":
          case "def":
          case "heading":
          case "hr":
          case "html":
          case "image":
          case "space":
          case "table":
            return token.raw;
          default:
            return token satisfies never;
        }
      })
      .join("");
  return visible(tokens, 0);
}

/** Preview and save exactly the same title, including for scripts without spaces. */
export function hubTitle(text: string) {
  const first =
    hubPlain(text)
      .trim()
      .split(/[\r\n]|(?<=[.!?؟。])\s/u, 1)[0] ?? "";
  if (first.length <= 80) return first;
  const prefix = first.slice(0, 79).replace(/[\uD800-\uDBFF]$/u, "");
  const boundary = prefix.lastIndexOf(" ");
  return (boundary > 0 ? prefix.slice(0, boundary) : prefix) + "…";
}
