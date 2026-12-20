import { readFileSync } from "node:fs";
import {
  Ability,
  Person,
  Section,
  StudentGroup,
  StaffRole,
  StaffGroup,
  hubChannel,
  hubTopic,
  hubMessage,
  hubResolution,
} from "@school-os/contract";
import { getTableColumns } from "drizzle-orm";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import * as db from "./db/school-schema.ts";

// Only schema metadata is read here. These labels explain the owning procedure's
// checks to a caller. They never authorise a read.
const hubGuard = "Staff Hub access, conversation membership and visible history";
const { viewStudents, managePeople, manageRoles, manageGroups } = Ability.enum;
const records = {
  person: {
    schema: Person,
    table: db.person,
    term: "Person",
    guard: `Own or permitted family and roster records, scoped ${viewStudents} or ${managePeople}`,
    words: "people teacher teachers student students parent معلم معلمة طالب طلاب مدرس",
  },
  section: {
    schema: Section,
    table: db.section,
    term: "Section",
    guard: `Own classes or scoped ${viewStudents}`,
    words: "classes sections teaches teach room grade صف فصل شعبة يدرس قاعة",
  },
  studentGroup: {
    schema: StudentGroup,
    table: db.studentGroup,
    term: "Student group",
    guard: `${manageGroups} or group visibility with private membership filtered`,
    words: "group groups club circle hifdh مجموعة حلقة نادي",
  },
  staffGroup: {
    schema: StaffGroup,
    table: db.staffGroup,
    term: "Staff group",
    guard: `${manageRoles} for the permissions directory`,
    words: "groups الموظفين",
  },
  staffRole: {
    schema: StaffRole,
    table: db.staffRole,
    term: "Staff role",
    guard: `${manageRoles} for the permissions directory`,
    words: "role roles permissions abilities صلاحيات دور",
  },
  channel: {
    schema: hubChannel,
    table: db.hubChannel,
    term: "Staff Hub channel",
    guard: "Staff Hub access and membership, or limited open listing",
    words: "channel channels قناة قنوات",
  },
  topic: {
    schema: hubTopic,
    table: db.hubTopic,
    term: "Staff Hub topic",
    guard: hubGuard,
    words: "topic topics conversation موضوع نقاش",
  },
  resolution: {
    schema: hubResolution,
    table: db.hubResolution,
    term: "Resolution",
    guard: hubGuard,
    words: "decided resolved reopened decisions resolutions قرار قرر حسم",
  },
  message: {
    schema: hubMessage,
    table: db.hubMessage,
    term: "Staff Hub message",
    guard: hubGuard,
    words: "message messages receipts evidence رسالة رسائل دليل",
  },
};

export type SchoolMapKind = keyof typeof records;
type Link = { via: string; to: SchoolMapKind };
type Fields = {
  [K in SchoolMapKind]?: Partial<
    Record<keyof (typeof records)[K]["schema"]["shape"], SchoolMapKind>
  >;
};

// Relationships without a direct foreign key (arrays, JSON, computed
// membership, virtual channels and projections).
const projected: Fields = {
  person: { access: "staffRole" },
  section: { teacherIds: "person", studentIds: "person" },
  studentGroup: { studentIds: "person", staffIds: "person" },
  staffGroup: { members: "person", roles: "staffRole" },
  channel: { members: "person" },
  topic: { channelId: "channel", participants: "person", related: "topic", latest: "message" },
  resolution: { receipts: "message" },
  message: { mentions: "person", quote: "message", originalId: "message", forwardedBy: "person" },
};

const kinds = Object.keys(records).filter((k): k is SchoolMapKind => Object.hasOwn(records, k));
const tables = new Map<PgTable, SchoolMapKind>(kinds.map((k) => [records[k].table, k]));
function linksFor(kind: SchoolMapKind) {
  const table = records[kind].table;
  const links: Link[] = [];
  for (const fk of getTableConfig(table).foreignKeys) {
    const { columns, foreignTable } = fk.reference();
    const to = tables.get(foreignTable);
    if (!to) continue;
    for (const [via, column] of Object.entries(getTableColumns(table))) {
      if (columns.includes(column) && Object.hasOwn(records[kind].schema.shape, via))
        links.push({ via, to });
    }
  }
  for (const [via, to] of Object.entries(projected[kind] ?? {})) links.push({ via, to });
  return links;
}

const glossary = readFileSync(new URL("../../../GLOSSARY.md", import.meta.url), "utf8")
  .split(/\r?\n/u)
  .map((row) => row.split("|").map((cell) => cell.trim()));

export const schoolMap = kinds.map((kind) => {
  const { schema, term, guard } = records[kind];
  const [, label, meaning] = glossary.find(([, name]) => name?.split(" / ").includes(term)) ?? [];
  if (!label || !meaning) throw new Error("Missing glossary entry for " + term);
  const fields = Object.fromEntries(
    Object.entries(schema.shape).map(([name, field]) => {
      if (!field.description?.trim())
        throw new Error("Missing description for " + kind + "." + name);
      return [name, field.description] as const;
    }),
  );
  return { kind, terms: label.split(" / "), meaning, fields, links: linksFor(kind), guard };
});

function words(text: string) {
  return (
    text
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[\p{M}ـ]/gu, "")
      .match(/[\p{L}\p{N}]+/gu)
      ?.map((word) => word.replace(/^ال(?=\p{Script=Arabic})/u, "")) ?? []
  );
}

// Caller resolves and authorises names for this request. Never cache them or
// add them to the shared map. Match whole phrases, including multi-word names.
export function schoolMapSlice(
  question: string,
  approvedNames: readonly { kind: SchoolMapKind; name: string }[] = [],
  sources: readonly SchoolMapKind[] = [],
) {
  const tokens = words(question);
  if (!tokens.length) return [];
  const phrase = " " + tokens.join(" ") + " ";
  const matches = approvedNames.filter(({ name }) => {
    const key = words(name).join(" ");
    return key && phrase.includes(" " + key + " ");
  });
  return schoolMap
    .map((record) => {
      const names = matches
        .filter((m) => m.kind === record.kind)
        .slice(0, 3)
        .map((m) => m.name);
      const keywords = words(records[record.kind].words);
      const exact = record.terms.some((term) => {
        const name = words(term).join(" ");
        return phrase.includes(" " + name + " ") || phrase.includes(" " + name + "s ");
      });
      const score =
        (names.length ? 100 : 0) +
        (sources.includes(record.kind) ? 40 : 0) +
        (exact ? 20 : 0) +
        keywords.filter((w) => tokens.includes(w)).length;
      return { record, names, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ record, names }) => ({ ...record, names }));
}
