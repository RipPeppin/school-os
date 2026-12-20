import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { z } from "zod";
import type { SchoolHit, PersonId } from "@school-os/contract";

/** The same folding as migration 0059. Keep word boundaries for phrase and prefix ranking. */
export function searchKey(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\p{M}ـ]/gu, "")
    .replace(/ٱ/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 1632))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const filters = z.strictObject({
  type: z
    .enum([
      "student",
      "class",
      "staff",
      "group",
      "message",
      "document",
      "note",
      "announcement",
      "decision",
    ])
    .optional(),
  grade: z
    .string()
    .regex(/^\d{1,2}$/)
    .transform(Number)
    .optional(),
  before: z.iso.date().optional(),
  from: z.string().min(2).max(80).optional(),
});
export type SearchTerms = z.infer<typeof filters> & {
  text: string;
  intent: "find" | "teacher" | "meeting" | "decision";
};

export function parseSearch(query: string, question: boolean): SearchTerms | undefined {
  if ((query.match(/"/g)?.length ?? 0) % 2 !== 0) return undefined;
  const entries: [string, string][] = [];
  const words: string[] = [];
  for (const token of query.match(/(?:[^\s"]+|"[^"]*")+/gu) ?? []) {
    const field = /^([a-z]+):(.*)$/i.exec(token);
    if (field?.[1]) {
      const key = field[1].toLowerCase();
      if (entries.some(([k]) => k === key)) return undefined;
      entries.push([key, (field[2] ?? "").replace(/^"|"$/g, "")]);
    } else words.push(token);
  }
  const parsed = filters.safeParse(Object.fromEntries(entries));
  if (!parsed.success) return undefined;
  const f = parsed.data;
  if (f.from && searchKey(f.from).length < 2) return undefined;
  if (f.before && f.before < "1000-01-01") return undefined;
  if (
    f.grade !== undefined &&
    (f.before || f.from || (f.type && f.type !== "student" && f.type !== "class"))
  )
    return undefined;
  if ((f.before || f.from) && f.type && f.type !== "message" && f.type !== "document")
    return undefined;
  let text = words.join(" ").replace(/^"|"$/g, "").trim();
  let intent: SearchTerms["intent"] = "find";
  if (question && !f.before && !f.from) {
    const q = searchKey(text)
      .replace(/[?؟]+$/u, "")
      .trim();
    const forms = [
      [
        "teacher",
        /^(?:who teaches|who is teaching|who is the teacher (?:of|for)|من يدرس|من يعلم|من معلم|من مدرس) (?:the )?(.+)$/u,
      ],
      [
        "meeting",
        /^(?:(?:where|when|what time) (?:is|does|do|are)|اين تجتمع|متي تجتمع|اين تقام|متي تبدا|متي|اين) (?:the )?(.+?)(?: meet| start| held)?$/u,
      ],
      [
        "decision",
        /^(?:what (?:was decided|did we decide)(?: about| on)?|ما القرار (?:بشان|حول)|ماذا قررنا (?:بشان|حول)|ما الذي تقرر بشان) (.+)$/u,
      ],
    ] as const;
    for (const [kind, pattern] of forms) {
      const match = pattern.exec(q);
      if (match?.[1]) {
        intent = kind;
        text = match[1];
        break;
      }
    }
    if (intent === "teacher" || intent === "meeting") {
      text = text
        .replace(
          /\b(?:grade|gr\.?)\s*(\d{1,2})\b|الصف\s+(\d{1,2})/u,
          (_match, en: string | undefined, ar: string | undefined) => {
            f.grade ??= Number(en ?? ar);
            return "";
          },
        )
        .trim()
        .replace(/\bmaths\b/gu, "math")
        .replace(/الرياضيات|رياضيات/gu, "math")
        .replace(/العلوم/gu, "science");
    }
  }
  if (
    f.type &&
    intent !== "find" &&
    !(intent === "teacher" && f.type === "class") &&
    !(intent === "meeting" && (f.type === "class" || f.type === "group")) &&
    !(intent === "decision" && f.type === "decision")
  )
    return undefined;
  return { ...f, text, intent };
}

export type Ranked = {
  hit: SchoolHit;
  score: number;
  aliases?: string[];
  student?: { id: PersonId; givenName: string; familyName: string };
};
export function rankName(term: string, ...names: (string | undefined | null)[]) {
  if (!term) return 1;
  const key = searchKey(term);
  let score = 1;
  for (const name of names) {
    if (!name) continue;
    const value = searchKey(name);
    if (value === key) return 6;
    score = Math.max(
      score,
      value.startsWith(key)
        ? 5
        : value.includes(key)
          ? 4
          : key.split(" ").every((w) => value.includes(w))
            ? 3
            : 1,
    );
  }
  return score;
}

/** Literal phrase, including spaces and punctuation. Never let user input become a wildcard. */
export const containsText = (field: SQLWrapper, term: string): SQL =>
  sql`search_norm(${field}) like ${"%" + searchKey(term).replace(/[\\%_]/g, "\\$&") + "%"}`;

export function excerpt(text: string, term: string) {
  const start = Math.max(0, searchKey(text).indexOf(searchKey(term)) - 45);
  return (
    (start ? "…" : "") + text.slice(start, start + 160) + (text.length > start + 160 ? "…" : "")
  );
}
