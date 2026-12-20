import {
  SectionId,
  usesStaffHub,
  type RecentRecord,
  recentRecord,
  searchKey,
  type SchoolHit,
  type SchoolResults,
} from "@school-os/contract";
import { sql } from "drizzle-orm";
import { authed, type SignedIn } from "./access.ts";
import { schoolMapSlice, type SchoolMapKind } from "./school-map.ts";
import { searchEvents } from "./calendar.ts";
import { searchMeals } from "./lunch.ts";
import { searchProjects } from "./projects.ts";
import { searchDiscussions } from "./discussions.ts";
import { searchSurveys } from "./surveys.ts";
import { addMaterialExcerpts, searchMaterials } from "./search-materials.ts";
import { searchNotes } from "./search-notes.ts";
import { withNameTarget } from "./nicknames.ts";
import { lookup } from "./search-names.ts";
import { accepts, parseSearch, type Ranked, type SearchTerms } from "./search-query.ts";
import { searchHousehold } from "./messaging.ts";
import { searchHub } from "./staff-hub/search.ts";
import { directory, type HubDirectory } from "./staff-hub/access.ts";

export { searchKey } from "@school-os/contract";
const LIMIT = 10;
type Owner = (c: SignedIn, q: SearchTerms, hub?: HubDirectory) => Promise<Ranked[]>;
const searchNames: Owner = (c, q, hub) =>
  c.db.transaction(async (db) => {
    // Keep the benchmark's typo threshold local to this read, never on the pool.
    await db.execute(sql`set local pg_trgm.word_similarity_threshold = 0.48`);
    return lookup({ ...c, db }, q, hub);
  });
const staffHub: Owner = async (c, q, hub) => (hub ? searchHub(c.db, hub, q) : []);

// Adding a kind to the contract requires its owner here and a heading in a module
// manifest. A module that returns several kinds runs once per search.
const owners: Record<SchoolHit["kind"], Owner[]> = {
  student: [searchNames],
  class: [searchNames],
  staff: [searchNames],
  group: [searchNames],
  staffGroup: [searchNames],
  channel: [staffHub],
  decision: [staffHub],
  message: [staffHub],
  thread: [searchHousehold],
  document: [staffHub, searchMaterials],
  note: [searchNotes],
  announcement: [searchNotes],
  event: [searchEvents],
  meal: [searchMeals],
  project: [searchProjects],
  discussion: [searchDiscussions],
  survey: [searchSurveys],
};

async function* pages(c: SignedIn, q: SearchTerms) {
  const kinds = recentRecord.shape.kind.options.filter(
    (kind) => accepts(q, kind) && (!q.only || q.only.some((r) => r.kind === kind)),
  );
  const sources = new Set(kinds.flatMap((kind) => owners[kind]));
  if (q.from || q.before) sources.delete(searchMaterials);
  const needsStaff =
    sources.has(staffHub) || kinds.includes("staff") || kinds.includes("staffGroup");
  const d = needsStaff && usesStaffHub(c.viewer) ? await directory(c, true) : undefined;
  const hub = d?.policy.enabled ? d : undefined;
  // Run one owner at a time. A palette must share the school's pool with the classroom.
  for (const read of sources) yield read(c, q, hub);
}

// A broad student match must not crowd the only matching class off the first page.
function shortlist(
  candidates: Ranked[],
  input: { sectionId?: string | undefined; recent?: RecentRecord[] | undefined },
) {
  function priority({ hit, score }: Ranked) {
    const context =
      input.sectionId &&
      ((hit.kind === "class" && hit.id === input.sectionId) ||
        hit.href.startsWith("/classes/" + encodeURIComponent(input.sectionId) + "/"));
    const recent = input.recent?.findIndex((r) => r.kind === hit.kind && r.id === hit.id) ?? -1;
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
  recent?: RecentRecord[] | undefined;
};
const missing = (): SchoolResults => ({ kind: "NOT_FOUND", items: [], next: "refine" });
async function discover(c: SignedIn, input: Request, question: boolean): Promise<SchoolResults> {
  const recentOnly = !input.query && input.recent?.length ? input.recent : undefined;
  const q = parseSearch(input.query, question);
  if (!q) return { kind: "INVALID_FILTER", items: [], next: "edit" };
  if (recentOnly) q.only = recentOnly;
  const { text, from, before, grade, type, intent } = q;
  if (
    (text && searchKey(text).length < 2) ||
    (!recentOnly && !text && !type && !from && !before && grade === undefined)
  )
    return missing();
  const eligible: Ranked[] = [];
  for await (const page of pages(c, q)) {
    for (const row of page) {
      const { kind, id } = row.hit;
      if (
        accepts(q, kind) &&
        (!recentOnly || recentOnly.some((r) => r.kind === kind && r.id === id))
      )
        eligible.push(row);
    }
  }
  // A single exact answer settles a question. A nickname shared by several records
  // keeps those choices, without weaker lookalikes (Math 1 for "Who teaches Math 7?").
  const exact = intent === "find" ? [] : eligible.filter((row) => row.score === 6);
  const ranked = shortlist(exact.length ? exact : eligible, input);
  const top = ranked[0];
  if (!top) return missing();
  await addMaterialExcerpts(c, ranked, text);
  const items: SchoolHit[] = ranked.map((row) => withNameTarget(c, row.hit));
  const map = input.includeMap ? contextFor(input.query, ranked) : undefined;
  if (!recentOnly && ranked[1]?.score === top.score)
    return { kind: "AMBIGUOUS", items, map, next: "choose" };
  return { kind: "FOUND", items, map };
}

export const find = authed.core.find.handler(({ context, input }) =>
  discover(context, input, false),
);
export const answer = authed.core.answer.handler(({ context, input }) =>
  discover(context, input, true),
);
