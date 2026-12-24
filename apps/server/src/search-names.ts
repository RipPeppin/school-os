import {
  and,
  arrayContains,
  asc,
  type Column,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { searchKey, holds, studentScope, type SectionId } from "@school-os/contract";
import { can, factsOf, inForceOn, type SignedIn } from "./access.ts";
import { schoolSchema as t } from "./db/index.ts";
import { classesToday, visibleGroups } from "./groups.ts";
import type { HubDirectory } from "./staff-hub/access.ts";
import { rankName, selected, type Ranked, type SearchTerms } from "./search-query.ts";

const { nameAlias: a, person: p, section: s, sectionMember: member } = t;

// Use the same expressions as the trigram indexes. Escape LIKE metacharacters even though
// these are bound values. A short partial name must never act as a wildcard.
function matches(field: SQL, text: string, fuzzy: boolean) {
  if (!text) return undefined;
  const key = searchKey(text);
  const all = and(
    ...key
      .split(" ")
      .map(
        (word) => sql`search_norm(${field}) like ${"%" + word.replace(/[\\%_]/g, "\\$&") + "%"}`,
      ),
  );
  return or(
    all,
    fuzzy && key.length >= 4
      ? sql`search_norm(${field}) operator(extensions.%>) ${key}::text`
      : undefined,
  );
}

/** Does a person's name, in English or Arabic and across the two scripts, match? */
export function personNameMatches(
  table: Record<"givenName" | "familyName" | "arabicName", Column>,
  text: string,
  fuzzy: boolean,
) {
  const fullName = sql`${table.givenName} || ' ' || ${table.familyName} || ' ' || coalesce(${table.arabicName}, '')`;
  const key = searchKey(text);
  const sounds = sql`search_sounds(${key}::text)`;
  const crossScript =
    fuzzy && key.length >= 3 && /\p{Script=Arabic}/u.test(key)
      ? sql`length(${sounds})>=3 and search_sounds(${fullName}) like '%' || ${sounds} || '%'`
      : undefined;
  return { fullName, key, crossScript, where: or(matches(fullName, text, fuzzy), crossScript) };
}

export async function approved(c: SignedIn, q: SearchTerms, fuzzy: boolean) {
  const { text, grade, intent } = q;
  const byTarget = new Map<string, string[]>();
  if (text) {
    const rows = await c.db
      .select()
      .from(a)
      .where(
        and(
          isNotNull(a.approvedAt),
          isNull(a.revokedAt),
          or(
            matches(sql`${a.name}`, text, fuzzy),
            // A teacher may combine a cohort nickname with a subject ("Gr. 8 boys maths").
            grade !== undefined && intent === "teacher"
              ? and(
                  isNotNull(a.sectionId),
                  or(...text.split(" ").map((word) => matches(sql`${a.name}`, word, false))),
                )
              : undefined,
          ),
        ),
      );
    for (const row of rows) {
      const key = row.personId
        ? "person:" + row.personId
        : row.sectionId
          ? "section:" + row.sectionId
          : row.studentGroupId
            ? "studentGroup:" + row.studentGroupId
            : "staffGroup:" + row.staffGroupId;
      const names = byTarget.get(key) ?? [];
      names.push(row.name);
      byTarget.set(key, names);
    }
  }
  return {
    ids: (kind: string) =>
      [...byTarget.keys()]
        .filter((k) => k.startsWith(kind + ":"))
        .map((k) => k.slice(kind.length + 1)),
    names: (kind: string, id: string) => byTarget.get(kind + ":" + id) ?? [],
  };
}

export async function lookup(c: SignedIn, q: SearchTerms, hub?: HubDirectory, legacy = false) {
  const { db, today } = c;
  const { text, type, grade, intent } = q;
  const hits: Ranked[] = [];
  const facts = await factsOf(c);
  const aliases = await approved(c, q, !legacy);
  const students = intent === "find" && (!type || type === "student");
  const staff =
    hub && grade === undefined && intent === "find" && (!type || type === "staff")
      ? hub.people.filter(
          (person) =>
            hub.preferences.acceptDirect && person.acceptDirect && person.id !== hub.viewerId,
        )
      : [];
  if (students || staff.length) {
    // Narrow the candidate set in SQL even for grade-only and type-only queries.
    // studentPage below still requires an actual destination before we rank a hit.
    const scope = studentScope(facts);
    const allowed =
      scope.sections === null
        ? undefined
        : or(
            inArray(p.id, scope.students),
            scope.sections.length
              ? inArray(
                  p.id,
                  db
                    .select({ id: member.personId })
                    .from(member)
                    .where(
                      and(
                        eq(member.kind, "student"),
                        inArray(member.sectionId, scope.sections),
                        inForceOn(member.startsOn, member.endsOn, today),
                      ),
                    ),
                )
              : undefined,
          );
    const name = personNameMatches(p, text, !legacy);
    const { key, crossScript, fullName } = name;
    const people = await db
      .select({
        id: p.id,
        givenName: p.givenName,
        familyName: p.familyName,
        arabicName: p.arabicName,
        gradeLevel: p.gradeLevel,
        roles: p.roles,
        transliteration: sql<boolean>`${crossScript ?? sql`false`}`,
        similarity:
          text && !legacy
            ? sql<number>`extensions.word_similarity(${key}::text,search_norm(${fullName}))`
            : sql<number>`0`,
      })
      .from(p)
      .where(
        and(
          or(
            students
              ? and(
                  arrayContains(p.roles, ["student"]),
                  allowed,
                  q.only ? inArray(sql`${p.id}`, selected(q, "student") ?? []) : undefined,
                )
              : undefined,
            staff.length
              ? inArray(
                  p.id,
                  staff
                    .filter((x) => !q.only || selected(q, "staff")?.includes(x.id))
                    .map((x) => x.id),
                )
              : undefined,
          ),
          grade !== undefined ? eq(p.gradeLevel, grade) : undefined,
          text ? or(name.where, inArray(sql`${p.id}`, aliases.ids("person"))) : undefined,
        ),
      )
      .orderBy(asc(p.familyName), asc(p.givenName), asc(p.id));
    const sections = await classesToday(
      db,
      people.filter((r) => r.roles.includes("student")).map((r) => r.id),
      today,
    );
    const directory = new Map(staff.map((x) => [x.id, x]));
    for (const row of people) {
      const { id, givenName, familyName, arabicName, gradeLevel } = row;
      const isStudent = row.roles.includes("student");
      const href = isStudent
        ? can.studentPage(facts, id, sections.get(id) ?? [])
        : directory.has(id)
          ? "/staff-hub?person=" + encodeURIComponent(id)
          : undefined;
      if (!href) continue;
      const title = givenName + " " + familyName;
      hits.push({
        ...(isStudent && { student: { id, givenName, familyName } }),
        hit: {
          id,
          kind: isStudent ? "student" : "staff",
          title,
          href,
          ...(arabicName && { arabicName }),
          ...(isStudent && gradeLevel !== null && { gradeLevel }),
        },
        aliases: aliases.names("person", id),
        score: Math.max(
          rankName(text, title, arabicName, ...aliases.names("person", id)),
          rankName(text, title + " " + (arabicName ?? "")) >= 3
            ? 3
            : row.transliteration
              ? 2.5
              : 1 + row.similarity,
        ),
      });
    }
  }

  if (!type || type === "class") {
    const classes = (
      await db
        .select()
        .from(s)
        .where(
          and(
            q.only ? inArray(sql`${s.id}`, selected(q, "class") ?? []) : undefined,
            grade !== undefined ? eq(s.gradeLevel, grade) : undefined,
            text
              ? or(
                  matches(sql`${s.courseName}`, text, !legacy),
                  intent === "teacher" ? matches(sql`${s.subject}`, text, false) : undefined,
                  inArray(sql`${s.id}`, aliases.ids("section")),
                )
              : undefined,
          ),
        )
        .orderBy(asc(s.courseName), asc(s.id))
    ).filter(
      (row) =>
        can.openClass(facts, row.id) &&
        (intent !== "teacher" ||
          grade === undefined ||
          !text ||
          rankName(
            text,
            [row.courseName, row.subject, ...aliases.names("section", row.id)].join(" "),
          ) >= 3),
    );
    const teachers = new Map<SectionId, string[]>();
    if (intent === "teacher" && classes.length) {
      const rows = await db
        .select({ sectionId: member.sectionId, givenName: p.givenName, familyName: p.familyName })
        .from(member)
        .innerJoin(p, eq(p.id, member.personId))
        .where(
          and(
            eq(member.kind, "teacher"),
            inArray(
              member.sectionId,
              classes.map((row) => row.id),
            ),
            inForceOn(member.startsOn, member.endsOn, today),
            eq(p.disabled, false),
          ),
        )
        .orderBy(asc(p.familyName), asc(p.id));
      for (const row of rows)
        teachers.set(row.sectionId, [
          ...(teachers.get(row.sectionId) ?? []),
          row.givenName + " " + row.familyName,
        ]);
    }
    for (const row of classes) {
      const { id, courseName: title, gradeLevel, days, startsAt, endsAt, room } = row;
      const names = teachers.get(id);
      if (intent === "teacher" && !names) continue;
      hits.push({
        hit: {
          kind: "class",
          id,
          title,
          gradeLevel,
          href: "/classes/" + encodeURIComponent(id) + (names ? "/people" : ""),
          ...(names && { answer: { kind: "teachers", names } }),
          ...(intent === "meeting" && {
            answer: { kind: "meeting", meeting: { days, startsAt, endsAt, room } },
          }),
        },
        aliases: aliases.names("section", id),
        score: rankName(text, title, ...aliases.names("section", id)),
      });
    }
  }

  if (!legacy && grade === undefined && intent !== "teacher" && (!type || type === "group")) {
    const group = t.studentGroup;
    const { visible } = await visibleGroups(
      c,
      text
        ? or(
            matches(sql`${group.name}`, text, true),
            inArray(group.id, aliases.ids("studentGroup")),
          )
        : q.only
          ? inArray(group.id, selected(q, "group") ?? [])
          : undefined,
    );
    for (const { id, name: title, schedule } of visible) {
      if (intent === "meeting" && !schedule) continue;
      hits.push({
        hit: {
          id,
          title,
          kind: "group",
          href: "/groups#group-" + encodeURIComponent(id),
          ...(intent === "meeting" &&
            schedule && { answer: { kind: "meeting", meeting: schedule } }),
        },
        aliases: aliases.names("studentGroup", id),
        score: rankName(text, title, ...aliases.names("studentGroup", id)),
      });
    }
    if (intent === "find") {
      const g = t.staffGroup;
      const staffGroups = await db
        .select({ id: g.id, title: g.name })
        .from(g)
        .where(
          text
            ? or(matches(sql`${g.name}`, text, true), inArray(g.id, aliases.ids("staffGroup")))
            : q.only
              ? inArray(g.id, selected(q, "staffGroup") ?? [])
              : undefined,
        );
      for (const { id, title } of staffGroups) {
        const channel = hub?.channels.find((ch) => ch.joined && ch.id === "group:" + id);
        if (!channel && !holds(c.viewer, "manageRoles")) continue;
        hits.push({
          hit: {
            id,
            title,
            kind: "staffGroup",
            href: channel ? "/staff-hub?channel=" + encodeURIComponent(channel.id) : "/permissions",
          },
          aliases: aliases.names("staffGroup", id),
          score: rankName(text, title, ...aliases.names("staffGroup", id)),
        });
      }
    }
  }
  return hits;
}
