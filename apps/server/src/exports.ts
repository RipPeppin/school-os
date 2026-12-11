// The OneRoster 1.2 CSV export (#35) from PostgreSQL. The file format is shared with the fake server in
// @school-os/contract; this file reads the school's records and logs the disclosure (docs/privacy.md).
import { buildOneRoster, type Family, type PersonId } from "@school-os/contract";
import { getTableName } from "drizzle-orm";
import { authed, can } from "./access.ts";
import * as audit from "./audit.ts";
import { schoolRecord, sectionsWhere, toPerson } from "./core.ts";
import { schoolSchema as t } from "./db/index.ts";

const os = authed;

/**
 * The tables in the full export, listed one by one so a new table stays out until someone adds it here.
 * Left out: sign-in sessions, keys and tokens (they would let someone act as a person), replay caches,
 * and private messages with the notices that name them (docs/privacy.md, Messages; the owner decides, issue 270).
 */
const exported = [
  t.school,
  t.gradingPeriod,
  t.person,
  t.family,
  t.familyMember,
  t.guardianship,
  t.section,
  t.sectionMember,
  t.coverGrant,
  t.attendanceMark,
  t.auditEntry,
  t.importRef,
  t.feedback,
  t.category,
  t.gradingRules,
  t.lineItem,
  t.result,
  t.finalGrade,
  t.submission,
  t.dueDate,
  t.calendarEvent,
  t.announcement,
];
const exportedFiles = exported.map((table) => `${getTableName(table)}.json`).toSorted();

export const exports = {
  // shortcut: uploaded files (attachments, hand-ins) stay in storage; add them to this download once exports run as a background job.
  full: os.exports.full.handler(async ({ context }) => {
    const { db, schoolId } = context;
    const actor = context.viewer;
    can.exportRecords(actor);
    return audit.change(db, async (tx) => {
      const tables = await Promise.all(
        exported.map(
          async (table) => [getTableName(table), await tx.select().from(table)] as const,
        ),
      );
      return {
        result: Object.fromEntries(
          tables.map(([name, rows]) => [`${name}.json`, JSON.stringify(rows, null, 2)]),
        ),
        audit: {
          schoolId,
          actorId: actor.id,
          subjectId: schoolId,
          action: "records.exported",
          format: "full",
          includes: ["email", "parents"],
          files: exportedFiles,
        },
      };
    });
  }),

  oneRoster: os.exports.oneRoster.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const actor = context.viewer;
    can.exportRecords(actor);
    const [school, people, sections, familyRows, members] = await Promise.all([
      schoolRecord(db, schoolId),
      db.select().from(t.person),
      sectionsWhere(db),
      db.select().from(t.family),
      db.select().from(t.familyMember),
    ]);
    const of = (familyId: string, kind: "guardian" | "student"): PersonId[] =>
      members.filter((m) => m.familyId === familyId && m.kind === kind).map((m) => m.personId);
    const families: Family[] = familyRows.map((f) => ({
      ...f,
      guardianIds: of(f.id, "guardian"),
      studentIds: of(f.id, "student"),
    }));
    const files = buildOneRoster(
      { school, people: people.map(toPerson), families, sections },
      input,
    );
    return audit.change(db, async () => ({
      result: files,
      audit: {
        schoolId,
        actorId: actor.id,
        subjectId: schoolId,
        action: "records.exported",
        format: "oneroster",
        includes: [
          ...(input.email ? ["email" as const] : []),
          ...(input.parents ? ["parents" as const] : []),
        ],
      },
    }));
  }),
};
