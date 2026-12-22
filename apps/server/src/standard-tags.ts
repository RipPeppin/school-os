// Curriculum standards on units and assignments (issue 607): the tags, and what a teacher can pick from.
// Callers check access first: whoever may read or edit the unit or assignment may do the same to its tags.
import { ORPCError } from "@orpc/server";
import { searchKey, type Section, STANDARDS_PAGE, type TaggedStandard } from "@school-os/contract";
import { and, asc, count, desc, eq, inArray, or, type SQL, sql } from "drizzle-orm";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { shared } from "./db/share.ts";
import { phrasePattern } from "./search-query.ts";

const s = t.standard;
const set = t.standardSet;

/** A heading, such as a strand, has standards under it that people can still pick. */
const isHeading = sql`exists (select 1 from ${s} child where child.parent_id = ${s.id} and not child.retired)`;
/** What new work may be tagged with. Every query that uses it joins the set. */
const pickable = sql<boolean>`(${set.active} and not ${s.retired} and not ${isHeading})`;
const inSetOrder = [asc(set.title), asc(set.id), asc(s.position), asc(s.id)];

const taggedRows = shared(
  async (db: SchoolDb, ids: string[]) =>
    await db
      .select({
        id: s.id,
        code: s.code,
        text: s.text,
        retired: s.retired,
        pickable,
        notice: set.notice,
      })
      .from(s)
      .innerJoin(set, eq(set.id, s.setId))
      .where(inArray(s.id, ids))
      .orderBy(...inSetOrder),
);

type Tagged = { standardIds: string[] };
/** The standards on each of these units or assignments, in their sets' order. */
export async function standardsOn(
  db: SchoolDb,
  work: Tagged[],
): Promise<(work: Tagged) => TaggedStandard[]> {
  const ids = inOrder(work.flatMap((w) => w.standardIds));
  const rows = ids.length ? await taggedRows(db, ids) : [];
  return ({ standardIds }) => rows.filter((row) => standardIds.includes(row.id));
}

/** Each once and always in one order, so saving the same standards again changes nothing. */
export const inOrder = (ids: string[]) => [...new Set(ids)].sort();

/** Refuses standards that can't be picked today. One that was there `before` stays all the same. */
export async function checkPickable(db: SchoolDb, ids: string[] = [], before: string[] = []) {
  const added = ids.filter((id) => !before.includes(id));
  if (!added.length) return;
  const allowed = await db
    .select({ id: s.id })
    .from(s)
    .innerJoin(set, eq(set.id, s.setId))
    .where(and(inArray(s.id, added), pickable));
  const refused = added.filter((id) => !allowed.some((x) => x.id === id));
  if (refused.length)
    throw new ORPCError("BAD_REQUEST", {
      message: "Pick current standards from a set that is on.",
      data: { reason: "standardUnavailable", ids: refused },
    });
}

const SMALL_WORDS = new Set(["and", "of", "the", "for", "in", "grade", "grades", "standards"]);
/** A subject's words, without what publishers add: "Mathematics (B.E.S.T.)" is "mathematic". */
const subjectWords = (subject: string) =>
  searchKey(subject.replace(/\([^)]*\)/g, " "))
    .replace(/['’‘ʼ`]/g, "")
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length > 1 && !SMALL_WORDS.has(w))
    .map((w) => w.replace(/s$|^ال/gu, ""));
/** "math" and "mathematic" are one word; short words must be the same. */
const sameWord = (a: string, b: string) =>
  a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

/**
 * A class's subject is the school's own word and a standard's is its publisher's, so they match when every
 * word of the shorter name is in the longer one ("Math", "Mathematics (B.E.S.T.)"), or when one is the
 * other's initials ("ELA", "English Language Arts").
 */
export function sameSubject(one: string, other: string) {
  const [short, long] = [subjectWords(one), subjectWords(other)].sort(
    (a, b) => a.length - b.length,
  );
  if (!short?.length || !long) return false;
  return (
    short.every((w) => long.some((x) => sameWord(w, x))) ||
    (short.length === 1 && long.length > 1 && short[0] === long.map((w) => w[0]).join(""))
  );
}

/** A set whose standards name no subject goes by its title. */
const subjectOf = sql<string>`coalesce(${s.subject}, ${set.title})`;

// shortcut: reads every standard that is on, about 1 s for 20,000 (a state's four main subjects are under
// 10,000); store the searchable text in an indexed column if a school's search gets slow.
/** The current standards whose code or text, with the headings above them, has every word. */
const hasWords = (words: string[]) => sql`${s.id} in (
  with recursive tree(id, path) as (
    select top.id, search_norm(concat_ws(' ', top.code, top.text))
    from ${s} top join ${set} source on source.id = top.set_id
    where source.active and top.parent_id is null and not top.retired
    union all
    select child.id, tree.path || ' ' || search_norm(concat_ws(' ', child.code, child.text))
    from ${s} child join tree on child.parent_id = tree.id
    where not child.retired
  )
  select id from tree where ${and(...words.map((w) => sql`path like ${phrasePattern(w)}`))})`;

/** One page of what a class's teacher can pick (standards.choices). */
export async function choicesFor(
  db: SchoolDb,
  section: Pick<Section, "subject" | "gradeLevel">,
  query: string,
  offset: number,
) {
  const subjects = await db
    .selectDistinct({ name: subjectOf })
    .from(s)
    .innerJoin(set, eq(set.id, s.setId))
    .where(and(eq(set.active, true), eq(s.retired, false)));
  const matching = subjects.map((x) => x.name).filter((name) => sameSubject(name, section.subject));
  const forClass = matching.length
    ? and(
        inArray(subjectOf, matching),
        // A source that names no grade fits every class.
        or(sql`cardinality(${s.grades}) = 0`, sql`${section.gradeLevel} = any(${s.grades})`),
      )
    : undefined;
  const countOf = async (where: SQL | undefined) => {
    const [row] = await db
      .select({ total: count() })
      .from(s)
      .innerJoin(set, eq(set.id, s.setId))
      .where(and(pickable, where));
    return row?.total ?? 0;
  };
  const page = async (where: SQL | undefined, ...first: SQL[]) => {
    const rows = await db
      .select({
        id: s.id,
        code: s.code,
        text: s.text,
        parentId: s.parentId,
        setTitle: set.title,
        notice: set.notice,
        total: sql<number>`(count(*) over ())::int`,
      })
      .from(s)
      .innerJoin(set, eq(set.id, s.setId))
      .where(and(pickable, where))
      .orderBy(...first, ...inSetOrder)
      .limit(STANDARDS_PAGE)
      .offset(offset);
    const headings = await headingsAbove(db, rows);
    return {
      // A page past the end has no row to say how many there are.
      total: rows[0]?.total ?? (offset ? await countOf(where) : 0),
      choices: rows.map(({ parentId, total: _t, ...row }) => ({
        ...row,
        headings: headings(parentId),
      })),
    };
  };
  const words = searchKey(query).split(" ").filter(Boolean);
  if (words.length)
    // The class's own first.
    return {
      ...(await page(hasWords(words), ...(forClass ? [desc(sql`(${forClass})`)] : []))),
      forClass: false,
    };
  const own = forClass && (await page(forClass));
  if (own?.total) return { ...own, forClass: true };
  return { ...(await page(undefined)), forClass: false };
}

/** The headings above a standard, the widest first, given its parent. */
async function headingsAbove(db: SchoolDb, rows: { parentId: string | null }[]) {
  const parents = [...new Set(rows.flatMap((r) => r.parentId ?? []))];
  const above = parents.length
    ? await db
        .select({ id: s.id, code: s.code, text: s.text, parentId: s.parentId })
        .from(s)
        .where(
          sql`${s.id} in (
            with recursive up(id, parent_id) as (
              select base.id, base.parent_id from ${s} base where ${inArray(sql`base.id`, parents)}
              union
              select over.id, over.parent_id from ${s} over join up on over.id = up.parent_id
            )
            select id from up)`,
        )
    : [];
  const byHeading = new Map(above.map((h) => [h.id, h]));
  return (parentId: string | null) => {
    const path: { id: string; code: string | null; text: string }[] = [];
    for (let id = parentId; id !== null;) {
      const heading = byHeading.get(id);
      if (!heading) break;
      const { parentId: next, ...shown } = heading;
      path.unshift(shown);
      id = next;
    }
    return path;
  };
}
