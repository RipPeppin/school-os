// Students-and-families CSV import (issues 22 and 132) on PostgreSQL. The rules (reading the file, proposing
// families, the office's decisions, what a re-run updates) are shared with the fake server in
// @school-os/contract; this file only stores the result, in one transaction so a failed import adds nobody.
// The file itself is never stored: the server reads it from the request (docs/privacy.md).
import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import {
  type FamilyLinks,
  importPlanFor,
  PersonId,
  proposeFamilies,
  readRows,
} from "@school-os/contract";
import { and, eq, inArray, sql } from "drizzle-orm";
import { authed, can } from "./access.ts";
import * as audit from "./audit.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { toPerson } from "./core.ts";

const os = authed;

/** Everything the import rules compare a file with: people, where imports put them, and families. */
async function known(db: Pick<SchoolDb, "select">) {
  const [people, refs, familyRows, members] = await Promise.all([
    db.select().from(t.person),
    db.select().from(t.importRef),
    db.select().from(t.family),
    db.select().from(t.familyMember),
  ]);
  const of = (familyId: string, kind: "guardian" | "student") =>
    members.filter((m) => m.familyId === familyId && m.kind === kind).map((m) => m.personId);
  const families: FamilyLinks[] = familyRows.map((f) => ({
    id: f.id,
    guardianIds: of(f.id, "guardian"),
    studentIds: of(f.id, "student"),
  }));
  return { people: people.map(toPerson), refs, families };
}

export const imports = {
  preview: os.imports.preview.handler(async ({ context, input }) => {
    can.importPeople(context.viewer);
    const { rows, problems } = readRows(input.csv, input.mapping);
    const { people, ...rest } = await known(context.db);
    const plan = importPlanFor(input.csv, people, input.decisions ?? {}, rest, input.mapping);
    return {
      rows,
      problems,
      ...proposeFamilies(rows, people, rest.refs),
      changes: plan.changes,
      rowsSkipped: plan.rowsSkipped,
    };
  }),

  commit: os.imports.commit.handler(async ({ context, input }) => {
    const actor = context.viewer;
    can.importPeople(actor);
    const { db, schoolId } = context;
    return audit.change(db, async (tx) => {
      // One import at a time, and the duplicate check reads inside it, so a double submit adds nobody twice.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('school-os:import'))`);
      const { people, ...rest } = await known(tx);
      const plan = importPlanFor(input.csv, people, input.decisions, rest, input.mapping);
      if (plan.undecided)
        throw new ORPCError("BAD_REQUEST", {
          message: `${plan.undecided} families still need a decision.`,
        });
      const report = { studentsAdded: 0, studentsUpdated: 0, guardiansAdded: 0, familiesAdded: 0 };
      let guardiansReused = 0;
      const newId = () => PersonId.parse(`p-${randomUUID()}`);
      for (const fam of plan.families) {
        const updates = plan.changes.filter((c) => c.record === "student" && c.action === "update");
        const students = fam.students.map((s) => ({
          id: s.existingId ?? newId(),
          isNew: !s.existingId,
          update: updates.some((c) => c.line === s.line),
          sourceId: s.sourceId,
          values: { givenName: s.givenName, familyName: s.familyName, gradeLevel: s.gradeLevel },
        }));
        for (const s of students.filter((x) => x.update)) {
          await tx.update(t.person).set(s.values).where(eq(t.person.id, s.id));
          report.studentsUpdated++;
        }
        const added = students.filter((s) => s.isNew);
        if (added.length)
          await tx
            .insert(t.person)
            .values(
              added.map((s) => ({ id: s.id, schoolId, ...s.values, roles: ["student" as const] })),
            );
        const refs = added.flatMap((s) =>
          s.sourceId
            ? [
                {
                  schoolId,
                  kind: "person" as const,
                  source: "csv",
                  sourceId: s.sourceId,
                  recordId: s.id,
                },
              ]
            : [],
        );
        if (refs.length) await tx.insert(t.importRef).values(refs);

        const newGuardians = fam.guardians
          .filter((g) => !g.existingId)
          .map((g) => ({
            id: newId(),
            schoolId,
            givenName: g.givenName,
            familyName: g.familyName,
            email: g.email ?? null,
            phone: g.phone ?? null,
            roles: ["parent" as const],
          }));
        const reused = fam.guardians.flatMap((g) => (g.existingId ? [g.existingId] : []));
        // A teacher who is also a parent gains the parent role, so they see their child.
        if (reused.length)
          await tx
            .update(t.person)
            .set({ roles: sql`array_append(${t.person.roles}, 'parent')` })
            .where(and(inArray(t.person.id, reused), sql`not ('parent' = any(${t.person.roles}))`));
        if (newGuardians.length) await tx.insert(t.person).values(newGuardians);
        const guardianIds = [...reused, ...newGuardians.map((g) => g.id)];

        const familyId = fam.existingFamilyId ?? `family-${randomUUID()}`;
        if (!fam.existingFamilyId) {
          await tx.insert(t.family).values({ id: familyId, schoolId, name: fam.name });
          report.familiesAdded++;
        }
        await tx
          .insert(t.familyMember)
          .values([
            ...students.map((s) => ({ familyId, personId: s.id, kind: "student" as const })),
            ...guardianIds.map((personId) => ({ familyId, personId, kind: "guardian" as const })),
          ])
          .onConflictDoNothing();
        const links = guardianIds.flatMap((guardianId) =>
          students.map((s) => ({
            id: `guardianship-${randomUUID()}`,
            schoolId,
            guardianId,
            studentId: s.id,
            seesGrades: true,
            receivesNotices: true,
            canPickUp: true,
            separateHousehold: false,
          })),
        );
        // A re-run keeps the links already here, and any custody settings the office gave them.
        if (links.length) await tx.insert(t.guardianship).values(links).onConflictDoNothing();
        report.studentsAdded += added.length;
        report.guardiansAdded += newGuardians.length;
        guardiansReused += reused.length;
      }
      // shortcut: the fake server also emits student.enrolled per student; the server has no event bus yet, so add it with webhooks.
      return {
        result: { ...report, rowsSkipped: plan.rowsSkipped },
        audit: {
          schoolId,
          actorId: actor.id,
          subjectId: schoolId,
          action: "people.imported",
          source: "csv",
          ...(input.fileName ? { fileName: input.fileName } : {}),
          ...report,
          guardiansReused,
          rowsSkipped: plan.rowsSkipped.length,
        },
      };
    });
  }),
};
