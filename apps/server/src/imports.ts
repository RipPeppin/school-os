// Students-and-families CSV import (issues 22 and 132) on PostgreSQL. The rules (reading the file, proposing
// families, the office's decisions) are shared with the fake server in @school-os/contract; this file
// only stores the result, in one transaction so a failed import adds nobody.
import { randomUUID } from "node:crypto";
import { implement, ORPCError } from "@orpc/server";
import { contract, importPlanFor, PersonId, proposeFamilies, readRows } from "@school-os/contract";
import { can, viewer, type Context } from "./access.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { toPerson } from "./core.ts";

const os = implement(contract).$context<Context>();

const everyone = async (db: SchoolDb) => (await db.select().from(t.person)).map(toPerson);

export const imports = {
  preview: os.imports.preview.handler(async ({ context, input }) => {
    can.importPeople(await viewer(context));
    const { rows, problems } = readRows(input.csv);
    return { rows, problems, ...proposeFamilies(rows, await everyone(context.db)) };
  }),

  commit: os.imports.commit.handler(async ({ context, input }) => {
    can.importPeople(await viewer(context));
    const { db, schoolId } = context;
    const plan = importPlanFor(input.csv, await everyone(db), input.decisions);
    if (plan.undecided)
      throw new ORPCError("BAD_REQUEST", {
        message: `${plan.undecided} families still need a decision.`,
      });
    const report = { studentsAdded: 0, guardiansAdded: 0, familiesAdded: 0 };
    await db.transaction(async (tx) => {
      for (const fam of plan.families) {
        const newId = () => PersonId.parse(`p-${randomUUID()}`);
        const students = fam.students.map((s) => ({
          id: newId(),
          schoolId,
          givenName: s.givenName,
          familyName: s.familyName,
          gradeLevel: s.gradeLevel,
          roles: ["student" as const],
        }));
        const guardians = fam.guardians.map((g) => ({
          id: newId(),
          schoolId,
          givenName: g.givenName,
          familyName: g.familyName,
          email: g.email ?? null,
          phone: g.phone ?? null,
          roles: ["parent" as const],
        }));
        await tx.insert(t.person).values([...students, ...guardians]);
        const familyId = `family-${randomUUID()}`;
        await tx.insert(t.family).values({ id: familyId, schoolId, name: fam.name });
        await tx
          .insert(t.familyMember)
          .values([
            ...students.map((s) => ({ familyId, personId: s.id, kind: "student" as const })),
            ...guardians.map((g) => ({ familyId, personId: g.id, kind: "guardian" as const })),
          ]);
        const links = guardians.flatMap((g) =>
          students.map((s) => ({
            id: `guardianship-${randomUUID()}`,
            schoolId,
            guardianId: g.id,
            studentId: s.id,
            seesGrades: true,
            receivesNotices: true,
            canPickUp: true,
            separateHousehold: false,
          })),
        );
        if (links.length) await tx.insert(t.guardianship).values(links);
        report.studentsAdded += students.length;
        report.guardiansAdded += guardians.length;
        report.familiesAdded++;
      }
    });
    return { ...report, rowsSkipped: plan.rowsSkipped };
  }),
};
