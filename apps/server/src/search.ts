import { SectionId, usesStaffHub, type SchoolHit, type SchoolResults } from "@school-os/contract";
import { sql } from "drizzle-orm";
import { authed, type SignedIn } from "./access.ts";
import { schoolMapSlice, type SchoolMapKind } from "./school-map.ts";
import { searchMaterials } from "./search-materials.ts";
import { searchNotes } from "./search-notes.ts";
import { lookup } from "./search-names.ts";
import { parseSearch, searchKey, type Ranked } from "./search-query.ts";
import { searchHousehold } from "./messaging.ts";
import { searchHub } from "./staff-hub/search.ts";
import { directory } from "./staff-hub/access.ts";

export { searchKey } from "./search-query.ts";
const LIMIT = 10;

// A broad student match must not crowd the only matching class off the first page.
function shortlist(
  candidates: Ranked[],
  input: { sectionId?: string | undefined; recent?: string[] | undefined },
) {
  function priority({ hit, score }: Ranked) {
    const context =
      input.sectionId &&
      ((hit.kind === "class" && hit.id === input.sectionId) ||
        hit.href.startsWith("/classes/" + encodeURIComponent(input.sectionId) + "/"));
    const recent = input.recent?.indexOf(hit.id) ?? -1;
    return 100 * score + (context ? 20 : 0) + (recent < 0 ? 0 : 10 - recent);
  }
  const unique = new Map<string, Ranked>();
  for (const row of candidates.toSorted((a, b) => priority(b) - priority(a))) {
    const key = row.hit.kind + ":" + row.hit.id;
    if (!unique.has(key)) unique.set(key, row);
  }
  const sorted = [...unique.values()];
  const page = sorted.slice(0, LIMIT);
  const course = sorted.find((row) => row.hit.kind === "class");
  if (course && !page.includes(course)) page[LIMIT - 1] = course;
  return page;
}

// Keep the original names-only response for existing clients.
export const searchPeople = authed.core.search.handler(async ({ context, input }) => {
  if (searchKey(input.query).length < 2) return [];
  const candidates = await lookup(context, { text: input.query, intent: "find" }, undefined, true);
  return shortlist(candidates, {}).map(({ student, hit }) =>
    student
      ? {
          ...student,
          kind: "student" as const,
          href: hit.href,
          ...(hit.arabicName && { arabicName: hit.arabicName }),
          ...(hit.gradeLevel !== undefined && { gradeLevel: hit.gradeLevel }),
        }
      : { kind: "class" as const, id: SectionId.parse(hit.id), name: hit.title, href: hit.href },
  );
});

const recordKind: Partial<Record<SchoolHit["kind"], SchoolMapKind>> = {
  student: "person",
  staff: "person",
  class: "section",
  group: "studentGroup",
  staffGroup: "staffGroup",
  decision: "resolution",
  channel: "channel",
  message: "message",
};

function contextFor(question: string, results: Ranked[]) {
  const sources = new Set<SchoolMapKind>();
  const names = results.flatMap(({ hit, aliases }) => {
    const kind = recordKind[hit.kind];
    if (!kind) return [];
    sources.add(kind);
    if (hit.answer?.kind === "teachers") sources.add("person");
    if (hit.answer?.kind === "decision") {
      sources.add("topic");
      sources.add("message");
    }
    return (aliases ?? []).map((name) => ({ kind, name }));
  });
  return schoolMapSlice(question, names, [...sources]);
}

type Request = {
  includeMap?: boolean | undefined;
  query: string;
  sectionId?: string | undefined;
  recent?: string[] | undefined;
};
const missing = (): SchoolResults => ({ kind: "NOT_FOUND", items: [], next: "refine" });
async function discover(c: SignedIn, input: Request, question: boolean): Promise<SchoolResults> {
  const q = parseSearch(input.query, question);
  if (!q) return { kind: "INVALID_FILTER", items: [], next: "edit" };
  const { text, from, before, grade, type, intent } = q;
  if (
    (text && searchKey(text).length < 2) ||
    (!text && !type && !from && !before && grade === undefined)
  )
    return missing();
  const d = usesStaffHub(c.viewer) ? await directory(c, true) : undefined;
  const hub = d?.policy.enabled ? d : undefined;
  const candidates: Ranked[] = [];
  if (
    !from &&
    !before &&
    intent !== "decision" &&
    (!type || ["student", "staff", "class", "group"].includes(type))
  ) {
    const records = await c.db.transaction(async (db) => {
      // Keep the benchmark's typo threshold local to this read, never on the pool.
      await db.execute(sql`set local pg_trgm.word_similarity_threshold = 0.48`);
      return lookup({ ...c, db }, q, hub);
    });
    candidates.push(...records);
  }
  if (grade === undefined && (intent === "find" || intent === "decision")) {
    if (hub && (!type || ["message", "document", "decision"].includes(type)))
      candidates.push(...(await searchHub(c.db, hub, q)));
    if (intent === "find" && (!type || type === "message"))
      candidates.push(...(await searchHousehold(c, q)));
    if (intent === "find" && !from && !before) {
      if (!type || type === "note" || type === "announcement")
        candidates.push(...(await searchNotes(c, q)));
      if (!type || type === "document") candidates.push(...(await searchMaterials(c, q)));
    }
  }
  const ranked = shortlist(candidates, input);
  const top = ranked[0];
  if (!top) return missing();
  const items: SchoolHit[] = ranked.map((row) => row.hit);
  const map = input.includeMap ? contextFor(input.query, ranked) : undefined;
  if (ranked[1]?.score === top.score) return { kind: "AMBIGUOUS", items, map, next: "choose" };
  return { kind: "FOUND", items, map };
}

export const find = authed.core.find.handler(({ context, input }) =>
  discover(context, input, false),
);
export const answer = authed.core.answer.handler(({ context, input }) =>
  discover(context, input, true),
);
