// Curriculum standards on units and assignments (issue 607): the tags, and what a teacher can pick from.
// Callers check access first: whoever may read or edit the unit or assignment may do the same to its tags.
import { ORPCError } from "@orpc/server";
import {
  COVERAGE_PAGE,
  type CoverageState,
  searchKey,
  type Section,
  STANDARDS_PAGE,
  type TaggedStandard,
  type TaggedWork,
} from "@school-os/contract";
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

/** The standards for a class's subject and grade; undefined when no set that is on names its subject. */
async function forSection(db: SchoolDb, section: Pick<Section, "subject" | "gradeLevel">) {
  const subjects = await db
    .selectDistinct({ name: subjectOf })
    .from(s)
    .innerJoin(set, eq(set.id, s.setId))
    .where(and(eq(set.active, true), eq(s.retired, false)));
  const matching = subjects.map((x) => x.name).filter((name) => sameSubject(name, section.subject));
  if (!matching.length) return undefined;
  return and(
    inArray(subjectOf, matching),
    // A source that names no grade fits every class.
    or(sql`cardinality(${s.grades}) = 0`, sql`${section.gradeLevel} = any(${s.grades})`),
  );
}

/** Changes when a set is imported again, or turned on or off: each writes the set's row. */
const setsVersion = sql<string>`(select md5(string_agg(v.id || ' ' || v.xmin::text, ',' order by v.id)) from ${set} v where v.active)`;

/** One page of what a class's teacher can pick (standards.choices). */
export async function choicesFor(
  db: SchoolDb,
  section: Pick<Section, "subject" | "gradeLevel">,
  query: string,
  offset: number,
) {
  const forClass = await forSection(db, section);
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
        // In the same query, so it is the version these rows were read at.
        version: setsVersion,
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
      version: rows[0]?.version ?? "",
      choices: rows.map(({ parentId, total: _t, version: _v, ...row }) => ({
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

/**
 * One page of a class's coverage (standards.coverage, issue 608), worked out from the tags each time. A
 * standard with several facts shows the furthest: assessed, then taught, then planned. One that is tagged
 * stays listed when it retires, its set is turned off, or it is for another subject or grade.
 */
export async function coverageFor(
  db: SchoolDb,
  section: Pick<Section, "id" | "subject" | "gradeLevel">,
  offset: number,
  seesHidden: boolean,
) {
  const hasTags = (ids: typeof t.unit.standardIds | typeof t.lineItem.standardIds) =>
    sql`cardinality(${ids}) > 0`;
  const [units, works, forClass] = await Promise.all([
    db
      .select({
        id: t.unit.id,
        title: t.unit.title,
        hidden: t.unit.hidden,
        standardIds: t.unit.standardIds,
      })
      .from(t.unit)
      .where(
        and(
          eq(t.unit.sectionId, section.id),
          hasTags(t.unit.standardIds),
          // As in units.list: a unit the Units tab leaves out must not show, or change a count, here.
          seesHidden ? undefined : eq(t.unit.hidden, false),
        ),
      )
      .orderBy(asc(t.unit.position)),
    db
      .select({
        id: t.lineItem.id,
        title: t.lineItem.title,
        standardIds: t.lineItem.standardIds,
        // Drizzle writes a lone table's columns without its name, so the names are spelled out here.
        graded: sql<boolean>`exists (select 1 from ${t.result} r where r.line_item_id = ${t.lineItem}.id and r.score is not null)`,
      })
      .from(t.lineItem)
      .where(and(eq(t.lineItem.sectionId, section.id), hasTags(t.lineItem.standardIds)))
      .orderBy(asc(t.lineItem.dueAt), asc(t.lineItem.id)),
    forSection(db, section),
  ]);

  const tagged = new Map<string, { assessed: boolean; taught: boolean; work: TaggedWork[] }>();
  const tag = (ids: string[], work: TaggedWork, fact?: "assessed" | "taught") => {
    for (const id of ids) {
      const known = tagged.get(id) ?? { assessed: false, taught: false, work: [] };
      known.work.push(work);
      if (fact) known[fact] = true;
      tagged.set(id, known);
    }
  };
  for (const { standardIds, ...unit } of units)
    tag(standardIds, { kind: "unit", ...unit }, unit.hidden ? undefined : "taught");
  for (const { standardIds, graded, ...work } of works)
    tag(standardIds, { kind: "assignment", ...work }, graded ? "assessed" : undefined);
  const stateOf = (id: string): CoverageState => {
    const facts = tagged.get(id);
    if (!facts) return "notCovered";
    return facts.assessed ? "assessed" : facts.taught ? "taught" : "planned";
  };

  const matches = forClass && sql<boolean>`(${pickable} and ${forClass})`;
  const all =
    matches || tagged.size
      ? await db
          .select({ id: s.id, matches: matches ?? sql<boolean>`false` })
          .from(s)
          .innerJoin(set, eq(set.id, s.setId))
          .where(or(matches, tagged.size ? inArray(s.id, [...tagged.keys()]) : undefined))
          .orderBy(...inSetOrder)
      : [];
  const counts = { assessed: 0, taught: 0, planned: 0, notCovered: 0 };
  for (const { id } of all) counts[stateOf(id)]++;
  const ids = all.slice(offset, offset + COVERAGE_PAGE).map((row) => row.id);
  const rows = ids.length
    ? await db
        .select({
          id: s.id,
          code: s.code,
          text: s.text,
          retired: s.retired,
          parentId: s.parentId,
          setTitle: set.title,
          active: set.active,
          notice: set.notice,
        })
        .from(s)
        .innerJoin(set, eq(set.id, s.setId))
        .where(inArray(s.id, ids))
        .orderBy(...inSetOrder)
    : [];
  const headings = await headingsAbove(db, rows);
  return {
    standards: rows.map(({ parentId, ...row }) => ({
      ...row,
      headings: headings(parentId),
      state: stateOf(row.id),
      work: tagged.get(row.id)?.work ?? [],
    })),
    counts,
    forClass: all.some((row) => row.matches),
  };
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
