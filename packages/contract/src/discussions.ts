// Word counting, shared by the server (the minimum is enforced there) and the editor's counter.
const words = new Intl.Segmenter(undefined, { granularity: "word" });

/** Words in plain text. Works for Arabic and English alike; punctuation and spaces don't count. */
export function countWords(text: string): number {
  let n = 0;
  for (const s of words.segment(text)) if (s.isWordLike) n++;
  return n;
}

/** The text of an editor document, with a space between blocks so "one" and "two" never merge. */
export function plainText(node: unknown): string {
  if (typeof node !== "object" || node === null) return "";
  if ("text" in node && typeof node.text === "string") return node.text;
  if (!("content" in node) || !Array.isArray(node.content)) return "";
  return node.content.map(plainText).join(" ");
}

export const wordCount = (doc: unknown) => countWords(plainText(doc));
