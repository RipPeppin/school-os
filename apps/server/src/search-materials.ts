// The owning modules decide what can be read. Rank their titles and check each
// linked file against the school's text index only after those checks.
import { holds, type PersonId, type SectionId, type WorkAttachment } from "@school-os/contract";
import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { factsOf, familySections, type SignedIn } from "./access.ts";
import { schoolSchema as t } from "./db/index.ts";
import { searchUnits } from "./units.ts";
import { searchWork } from "./assignments.ts";
import {
  containsText,
  excerpt,
  rankName,
  selected,
  type Ranked,
  type SearchTerms,
} from "./search-query.ts";

export type MaterialSearch = {
  text: string;
  visible: SectionId[];
  students: ReadonlyMap<SectionId, PersonId>;
  titles: ReadonlyMap<SectionId, string>;
  only: string[] | undefined;
  keys: string[];
  matchesFile: (file: SQL) => SQL;
  matchingText: SQL;
  add: (id: string, title: string, href: string, body?: string) => void;
  collect: (file: WorkAttachment, href: string) => void;
};

export async function searchMaterials(c: SignedIn, q: SearchTerms): Promise<Ranked[]> {
  const { text } = q;
  const only = selected(q, "document")?.filter((id) => !id.startsWith("hub:"));
  if (only && !only.length) return [];
  const keys = only?.flatMap((id) => (id.startsWith("attachment:") ? [id.slice(11)] : [])) ?? [];
  const { db, viewer } = c;
  const facts = await factsOf(c);
  const students = await familySections(c);
  const classes = await db
    .select({ id: t.section.id, title: t.section.courseName })
    .from(t.section);
  const teaches = (id: SectionId) => facts.teaches.has(id);
  const staff = classes
    .filter(({ id }) => teaches(id) || holds(viewer, "viewAssignments", id))
    .map((s) => s.id);
  const visible = [...new Set([...staff, ...students.keys()])];
  if (!visible.length) return [];
  const hits: Ranked[] = [];
  const files = new Map<string, { title: string; href: string }>();
  function collect(file: WorkAttachment, href: string) {
    if (file.kind === "file" && (!only || keys.includes(file.key)))
      files.set(file.key, { title: file.name, href });
  }
  function add(id: string, title: string, href: string, body = "") {
    if (only && !only.includes(id)) return;
    const score = rankName(text, title, body);
    if (!text || score > 1)
      hits.push({
        score,
        hit: { kind: "document", id, title, href, ...(body && { detail: excerpt(body, text) }) },
      });
  }

  const titles = new Map(classes.map((row) => [row.id, row.title]));
  // Match inside PostgreSQL. Even a school-wide search should not have to send
  // this year's entire list of submissions back to the application.
  const f = t.fileText;
  const matchingText = sql`select ${f.key} from ${f} where ${containsText(f.content, text)}`;
  const matchesFile = (file: SQL) => sql`(${file}->>'kind'='file' and (
    ${containsText(sql`${file}->>'name'`, text)} or
    ${file}->>'key' in (${matchingText})
  ))`;
  const scope = {
    text,
    only,
    keys,
    matchesFile,
    matchingText,
    visible,
    students,
    titles,
    add,
    collect,
  };
  await searchUnits(db, scope);
  await searchWork(c, scope);

  if (files.size) {
    // A Staff Hub key pasted into class materials cannot turn a private post into a class file.
    const hub = t.hubUpload;
    // One array parameter even if one common search phrase matches thousands of files.
    const fileKeys = sql.param([...files.keys()]);
    const privateFiles = new Set(
      (
        await db
          .select({ key: hub.key })
          .from(hub)
          .where(sql`${hub.key} = any(${fileKeys}::text[])`)
      ).map((r) => r.key),
    );
    const matches = new Set<string>();
    if (text) {
      const rows = await db
        .select({ key: f.key })
        .from(f)
        .leftJoin(hub, eq(hub.key, f.key))
        .where(
          and(
            sql`${f.key} = any(${fileKeys}::text[])`,
            isNull(hub.key),
            containsText(f.content, text),
          ),
        );
      for (const row of rows) matches.add(row.key);
    }
    for (const [key, { title, href }] of files) {
      if (privateFiles.has(key)) continue;
      const id = "attachment:" + key;
      // A literal match in the body ranks below an exact or prefix filename match.
      if (matches.has(key))
        hits.push({
          score: Math.max(4, rankName(text, title)),
          hit: { kind: "document", id, title, href },
          excerptKey: key,
        });
      else add(id, title, href);
    }
  }
  return hits;
}

/** A common phrase can match thousands of large PDFs. Load at most the final page. */
export async function addMaterialExcerpts({ db }: SignedIn, page: Ranked[], text: string) {
  const excerpts = new Map(
    page.flatMap(({ hit, excerptKey }) => (excerptKey ? [[excerptKey, hit] as const] : [])),
  );
  if (!excerpts.size) return;
  const f = t.fileText;
  const rows = await db
    .select({ key: f.key, content: f.content })
    .from(f)
    .where(inArray(f.key, [...excerpts.keys()]));
  for (const row of rows) {
    const hit = excerpts.get(row.key);
    if (hit && row.content) hit.detail = excerpt(row.content, text);
  }
}
