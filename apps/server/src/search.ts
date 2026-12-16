// Palette search (issue 476): students and classes the signed-in person may already open, by name.
// access.ts decides with the same policy as every student read (canSeeStudent, docs/privacy.md),
// so it never names someone whose page the person couldn't open. It logs nothing, least of all the text.
import { and, arrayContains, asc, eq, inArray } from "drizzle-orm";
import type { SectionId } from "@school-os/contract";
import { authed, can, factsOf, inForceOn } from "./access.ts";
import { schoolSchema as t } from "./db/index.ts";

const LIMIT = 10;

/** Text as search compares it: no case, accents or Arabic diacritics; alef forms, and ة and ه, alike. */
export function searchKey(text: string) {
  return (
    text
      // NFD splits أ إ آ into ا and a mark, and é into e and a mark; the marks then go with the harakat.
      .normalize("NFD")
      .replace(/[\p{M}ـ]/gu, "")
      .replace(/ٱ/g, "ا")
      .replace(/ة/g, "ه")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** Whether every word of the query appears in one of the texts, joined. */
const matcher = (query: string) => {
  const words = searchKey(query).split(" ");
  return (...texts: (string | null)[]) => {
    const key = searchKey(texts.filter(Boolean).join(" "));
    return words.every((w) => key.includes(w));
  };
};

export const searchPeople = authed.core.search.handler(async ({ context, input }) => {
  const { db, today } = context;
  const facts = await factsOf(context);
  // Two marks with no letters pass the contract's 2 characters but would match every name.
  if (searchKey(input.query).length < 2) return [];
  const match = matcher(input.query);
  // shortcut: reads every student's name to match Arabic spellings here, not in SQL; move the match into
  // the database (an unaccented, normalised column) if a school passes a few thousand students.
  const students = (
    await db
      .select({
        id: t.person.id,
        givenName: t.person.givenName,
        familyName: t.person.familyName,
        arabicName: t.person.arabicName,
        gradeLevel: t.person.gradeLevel,
      })
      .from(t.person)
      .where(arrayContains(t.person.roles, ["student"]))
      .orderBy(asc(t.person.familyName), asc(t.person.givenName))
  ).filter((p) => match(p.givenName, p.familyName, p.arabicName));
  const enrolled = students.length
    ? await db
        .select({ personId: t.sectionMember.personId, sectionId: t.sectionMember.sectionId })
        .from(t.sectionMember)
        .where(
          and(
            inArray(
              t.sectionMember.personId,
              students.map((s) => s.id),
            ),
            eq(t.sectionMember.kind, "student"),
            inForceOn(t.sectionMember.startsOn, t.sectionMember.endsOn, today),
          ),
        )
    : [];
  const sectionsOf = new Map<string, SectionId[]>();
  for (const e of enrolled)
    sectionsOf.set(e.personId, [...(sectionsOf.get(e.personId) ?? []), e.sectionId]);
  const people = students.flatMap(({ arabicName, gradeLevel, ...p }) => {
    const sections = sectionsOf.get(p.id) ?? [];
    const href = can.studentPage(facts, p.id, sections);
    if (!href) return [];
    return [
      {
        kind: "student" as const,
        ...p,
        ...(arabicName !== null && { arabicName }),
        ...(gradeLevel !== null && { gradeLevel }),
        href,
      },
    ];
  });
  // The classes the Classes list shows them: taught, covered today, or within their role.
  const classes = (
    await db
      .select({ id: t.section.id, name: t.section.courseName })
      .from(t.section)
      .orderBy(asc(t.section.courseName))
  )
    .filter((s) => can.openClass(facts, s.id) && match(s.name))
    .map((s) => ({
      kind: "class" as const,
      ...s,
      href: `/classes/${encodeURIComponent(s.id)}`,
    }));
  return [...people, ...classes].slice(0, LIMIT);
});
