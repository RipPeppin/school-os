// The OneRoster 1.2 CSV export (#35) from PostgreSQL. The file format is shared with the fake server in
// @school-os/contract; this file reads the school's records and logs the disclosure (docs/privacy.md).
import { buildOneRoster, type Family, type PersonId } from "@school-os/contract";
import { authed, can } from "./access.ts";
import * as audit from "./audit.ts";
import { schoolRecord, sectionsWhere, toPerson } from "./core.ts";
import { schoolSchema as t } from "./db/index.ts";

const os = authed;

export const exports = {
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
