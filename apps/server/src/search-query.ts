import { or, inArray, type Column, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { z } from "zod";
import {
  searchTokens,
  recentRecord,
  searchKey,
  type SchoolHit,
  type RecentRecord,
  type PersonId,
} from "@school-os/contract";

const filters = z.strictObject({
  type: z
    .enum(
      recentRecord.shape.kind.options.filter((kind) => kind !== "staffGroup" && kind !== "thread"),
    )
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
  /** Present only when reopening the palette on a list of opaque record references. */
  only?: RecentRecord[];
  intent: "find" | "teacher" | "meeting" | "decision";
};

/** Filter vocabulary belongs to record kinds, not to a particular search backend. */
export function accepts(q: SearchTerms, kind: SchoolHit["kind"]) {
  const type = kind === "thread" ? "message" : kind === "staffGroup" ? "group" : kind;
  if (q.type && q.type !== type) return false;
  if (q.grade !== undefined && type !== "student" && type !== "class") return false;
  if ((q.before || q.from) && type !== "message" && type !== "document") return false;
  switch (q.intent) {
    case "teacher":
      return kind === "class";
    case "meeting":
      return kind === "class" || kind === "group";
    case "decision":
      return kind === "decision";
    case "find":
      return true;
    default:
      return false;
  }
}

export function selected(q: SearchTerms, kind: RecentRecord["kind"]) {
  return q.only?.filter((r) => r.kind === kind).map((r) => r.id);
}
export function parseSearch(query: string, question: boolean): SearchTerms | undefined {
  if ((query.match(/"/g)?.length ?? 0) % 2 !== 0) return undefined;
  const entries: [string, string][] = [];
  const words: string[] = [];
  for (const { key, token, value } of searchTokens(query)) {
    if (key) {
      if (entries.some(([k]) => k === key)) return undefined;
      entries.push([key, key === "grade" || key === "before" ? searchKey(value) : value]);
    } else words.push(token);
  }
  const parsed = filters.safeParse(Object.fromEntries(entries));
  if (!parsed.success) return undefined;
  const f = parsed.data;
  if (f.from && searchKey(f.from).length < 2) return undefined;
  if (f.before && f.before < "1000-01-01") return undefined;
  const phrase = words.join(" ");
  let text = phrase.replace(/^"|"$/g, "").trim();
  if (question && !phrase.endsWith('"')) text = text.replace(/[?؟]+$/u, "").trim();
  let intent: SearchTerms["intent"] = "find";
  if (question && !f.before && !f.from) {
    const q = searchKey(text);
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
        /^(?:what (?:was decided|did we decide)(?: about| on)?|ما القرار (?:بشان|حول)|ماذا قررنا (?:بشان|حول)|ما الذي تقرر بشان) (?:the )?(.+)$/u,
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
  const terms = { ...f, text, intent };
  return recentRecord.shape.kind.options.some((kind) => accepts(terms, kind)) ? terms : undefined;
}

export type Ranked = {
  hit: SchoolHit;
  score: number;
  /** Authorized matching file. Fetch its text only if it makes the final page. */
  excerptKey?: string;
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
export const phrasePattern = (term: string) =>
  "%" + searchKey(term).replace(/[\\%_]/g, "\\$&") + "%";
export const containsText = (field: SQLWrapper, term: string): SQL =>
  sql`search_norm(${field}) like ${phrasePattern(term)}`;

/** Project editor text in document order. Searching raw JSON would miss phrases
 * that cross a formatting change and match editor attributes. The reader still
 * checks the visible text with plainText before returning an excerpt. */
export const editorText = (field: SQLWrapper) =>
  sql`(select string_agg(fragment #>> '{}',' ' order by pos)
      from jsonb_path_query(${field}, 'strict $.** ? (exists(@.text)).text')
      with ordinality as nodes(fragment,pos))`;

export function excerpt(text: string, term: string) {
  // Long runs of PDF whitespace and Arabic vowel marks can move the folded match
  // outside a 160-character window. Keep the original spelling in the result.
  const source = text.replace(/\s+/gu, " ").trim();
  let match = searchKey(source).indexOf(searchKey(term));
  for (const mark of source.matchAll(/[\p{M}ـ]/gu)) {
    if (mark.index > match) break;
    match += mark[0].length;
  }
  const start = Math.max(0, match - 45);
  return (
    (start ? "…" : "") + source.slice(start, start + 160) + (source.length > start + 160 ? "…" : "")
  );
}

/** Use a bound literal phrase or the exact IDs being revalidated. The owner still
 * applies its own audience rules before returning candidates. */
export function recordMatch(
  q: SearchTerms,
  kind: SchoolHit["kind"],
  id: Column,
  ...fields: SQLWrapper[]
) {
  const ids = selected(q, kind);
  if (ids) return inArray(id, ids);
  return q.text ? or(...fields.map((field) => containsText(field, q.text))) : undefined;
}

export function rankedText(q: SearchTerms, hit: SchoolHit, body?: string | null): Ranked {
  return {
    score: rankName(q.text, hit.title, body),
    hit: body ? { ...hit, detail: excerpt(body, q.text) } : hit,
  };
}
