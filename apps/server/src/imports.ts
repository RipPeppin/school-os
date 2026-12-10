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
  planRecords,
  proposeFamilies,
  readRows,
  type RecordKind,
  SectionId,
} from "@school-os/contract";
import { and, eq, inArray, sql } from "drizzle-orm";
import { authed, can } from "./access.ts";
import * as audit from "./audit.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { sectionsWhere, toPerson } from "./core.ts";
import { grade, saveLineItem, toLineItem, toResult } from "./gradebook.ts";

const os = authed;

/** The import's own time: a school-os edit after it (`person.updated_at`) is flagged by the next one. */
const imported = sql<string>`now()`;

/** People edited in school-os since their last import (#22). */
const editedSinceImport = async (db: Pick<SchoolDb, "select">) =>
  (
    await db
      .select({ id: t.person.id })
      .from(t.person)
      .where(sql`${t.person.updatedAt} > ${t.person.importedAt}`)
  ).map((p) => p.id);

/** Everything the import rules compare a file with: people, where imports put them, and families. */
async function known(db: Pick<SchoolDb, "select">) {
  const [people, refs, familyRows, members, edited] = await Promise.all([
    db.select().from(t.person),
    db.select().from(t.importRef),
    db.select().from(t.family),
    db.select().from(t.familyMember),
    editedSinceImport(db),
  ]);
  const of = (familyId: string, kind: "guardian" | "student") =>
    members.filter((m) => m.familyId === familyId && m.kind === kind).map((m) => m.personId);
  const families: FamilyLinks[] = familyRows.map((f) => ({
    id: f.id,
    guardianIds: of(f.id, "guardian"),
    studentIds: of(f.id, "student"),
  }));
  return { people: people.map(toPerson), refs, families, edited };
}

/** Staff, sections, enrolment and grades: what the import rules compare a file with. */
async function planFile(
  db: SchoolDb,
  today: string,
  input: { kind: RecordKind; csv: string; mapping?: Record<string, string> | undefined },
) {
  const [people, refs, sections, members, gradingPeriods, categories, lineItems, results, edited] =
    await Promise.all([
      db.select().from(t.person),
      db.select().from(t.importRef),
      sectionsWhere(db),
      db.select().from(t.sectionMember).where(eq(t.sectionMember.kind, "student")),
      db.select().from(t.gradingPeriod),
      db.select().from(t.category),
      db.select().from(t.lineItem),
      db.select().from(t.result),
      editedSinceImport(db),
    ]);
  return planRecords(
    input.kind,
    input.csv,
    {
      today,
      gradingPeriods,
      people: people.map(toPerson),
      refs,
      sections,
      enrolments: members.map((m) => ({ sectionId: m.sectionId, studentId: m.personId })),
      categories,
      lineItems: lineItems.map(toLineItem),
      results: results.map(toResult),
      edited,
    },
    input.mapping,
  );
}

export const imports = {
  previewRecords: os.imports.previewRecords.handler(async ({ context, input }) => {
    can.importRecords(context.viewer, input.kind);
    const { changes, rowsSkipped, fileProblem } = await planFile(context.db, context.today, input);
    return { changes, rowsSkipped, ...(fileProblem ? { fileProblem } : {}) };
  }),

  commitRecords: os.imports.commitRecords.handler(async ({ context, input }) => {
    const actor = context.viewer;
    can.importRecords(actor, input.kind);
    const { db, schoolId } = context;
    return audit.change(db, async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('school-os:import'))`);
      const { ops, changes, rowsSkipped, fileProblem } = await planFile(tx, context.today, input);
      if (fileProblem)
        throw new ORPCError("BAD_REQUEST", { message: "This file can't be imported." });
      const ref = (kind: "person" | "section" | "lineItem", sourceId: string, recordId: string) =>
        tx.insert(t.importRef).values({ schoolId, kind, source: "csv", sourceId, recordId });
      const itemIds = new Map(
        (await tx.select().from(t.importRef).where(eq(t.importRef.kind, "lineItem"))).map((r) => [
          r.sourceId,
          r.recordId,
        ]),
      );
      for (const o of ops) {
        switch (o.op) {
          case "createStaff": {
            const id = PersonId.parse(`p-${randomUUID()}`);
            const { phone, title, ...person } = o.person;
            await tx.insert(t.person).values({
              id,
              schoolId,
              ...person,
              phone: phone ?? null,
              title: title ?? null,
              roles: ["teacher"],
              importedAt: imported,
            });
            await ref("person", o.sourceId, id);
            break;
          }
          case "updateStaff":
            await tx
              .update(t.person)
              .set({ ...o.set, importedAt: imported })
              .where(eq(t.person.id, o.id));
            if (o.link) {
              await ref("person", o.link.sourceId, o.id);
              if (o.link.addTeacherRole)
                await tx
                  .update(t.person)
                  .set({ roles: sql`array_append(${t.person.roles}, 'teacher')` })
                  .where(eq(t.person.id, o.id));
            }
            break;
          case "createSection": {
            const id = SectionId.parse(`section-${randomUUID()}`);
            await tx.insert(t.section).values({ id, schoolId, ...o.section });
            if (o.teacherId)
              await tx
                .insert(t.sectionMember)
                .values({ sectionId: id, personId: o.teacherId, kind: "teacher" });
            await ref("section", o.sourceId, id);
            break;
          }
          case "updateSection":
            if (Object.keys(o.set).length)
              await tx.update(t.section).set(o.set).where(eq(t.section.id, o.id));
            if (o.teacherId)
              await tx
                .insert(t.sectionMember)
                .values({ sectionId: o.id, personId: o.teacherId, kind: "teacher" })
                .onConflictDoNothing();
            break;
          case "enrol":
            await tx.insert(t.sectionMember).values({
              sectionId: o.sectionId,
              personId: o.studentId,
              kind: "student",
              startsOn: o.startsOn,
            });
            break;
          // Grades go through the gradebook's own functions (ADR 0005), so each grade is audited.
          case "saveLineItem": {
            const row = await saveLineItem(
              tx,
              schoolId,
              { ...o.item, ...(o.id ? { id: o.id } : {}), kind: "homework" },
              {
                assignedAt: `${o.item.dueAt.slice(0, 10)}T08:00:00`,
                source: "import",
                posted: true,
              },
            );
            if (!o.id) {
              await ref("lineItem", o.sourceId, row.id);
              itemIds.set(o.sourceId, row.id);
            }
            break;
          }
          case "grade": {
            const lineItemId = itemIds.get(o.lineItemSourceId);
            if (!lineItemId) throw new ORPCError("INTERNAL_SERVER_ERROR");
            await grade(tx, {
              schoolId,
              actorId: actor.id,
              lineItemId,
              studentId: o.studentId,
              edit: { score: o.score, ...(o.comment ? { comment: o.comment } : {}) },
              importedFrom: "csv",
              ...(o.readOnly ? { readOnly: o.readOnly } : {}),
            });
            break;
          }
        }
      }
      const report = {
        created: changes.filter((c) => c.action === "create").length,
        updated: changes.filter((c) => c.action === "update").length,
      };
      return {
        result: { ...report, rowsSkipped },
        audit: {
          schoolId,
          actorId: actor.id,
          subjectId: schoolId,
          action: "records.imported",
          kind: input.kind,
          source: "csv",
          ...(input.fileName ? { fileName: input.fileName } : {}),
          ...report,
          rowsSkipped: rowsSkipped.length,
        },
      };
    });
  }),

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
          await tx
            .update(t.person)
            .set({ ...s.values, importedAt: imported })
            .where(eq(t.person.id, s.id));
          report.studentsUpdated++;
        }
        const added = students.filter((s) => s.isNew);
        if (added.length)
          await tx.insert(t.person).values(
            added.map((s) => ({
              id: s.id,
              schoolId,
              ...s.values,
              roles: ["student" as const],
              importedAt: imported,
            })),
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
            importedAt: imported,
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
