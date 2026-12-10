import { ORPCError } from "@orpc/server";
import {
  importPlanFor,
  type Person,
  PersonId,
  proposeFamilies,
  readRows,
} from "@school-os/contract";
import { type Helpers } from "./helpers.ts";

export function importsHandlers(h: Helpers) {
  const { db, os, viewer, admin } = h;
  const known = () => ({ refs: db.importRefs, families: db.families });
  return {
    preview: os.imports.preview.handler(({ context, input }) => {
      admin.officeOrPrincipal(viewer(context));
      const { rows, problems } = readRows(input.csv, input.mapping);
      const proposal = proposeFamilies(rows, db.people, db.importRefs);
      const plan = importPlanFor(
        input.csv,
        db.people,
        input.decisions ?? {},
        known(),
        input.mapping,
      );
      return { rows, problems, ...proposal, changes: plan.changes, rowsSkipped: plan.rowsSkipped };
    }),
    commit: os.imports.commit.handler(async ({ context, input }) => {
      admin.officeOrPrincipal(viewer(context));
      const plan = importPlanFor(input.csv, db.people, input.decisions, known(), input.mapping);
      if (plan.undecided)
        throw new ORPCError("BAD_REQUEST", {
          message: `${plan.undecided} families still need a decision.`,
        });
      const report = {
        studentsAdded: 0,
        studentsUpdated: 0,
        guardiansAdded: 0,
        familiesAdded: 0,
        rowsSkipped: plan.rowsSkipped,
      };
      const batch = Date.now().toString(36);
      let n = 0;
      const add = (p: Omit<Person, "id" | "schoolId">) => {
        const id = PersonId.parse(`import-${batch}-${++n}`);
        db.people.push({ id, schoolId: db.school.id, ...p });
        return id;
      };
      for (const fam of plan.families) {
        const newStudents: PersonId[] = [];
        const studentIds = fam.students.map(
          ({ existingId, sourceId, givenName, familyName, gradeLevel }) => {
            const st = { givenName, familyName, gradeLevel };
            const here = existingId && db.people.find((p) => p.id === existingId);
            if (here) {
              if (
                here.givenName !== givenName ||
                here.familyName !== familyName ||
                here.gradeLevel !== gradeLevel
              ) {
                Object.assign(here, st);
                report.studentsUpdated++;
              }
              return here.id;
            }
            const id = add({ ...st, roles: ["student"], permissions: [] });
            if (sourceId)
              db.importRefs.push({ kind: "person", source: "csv", sourceId, recordId: id });
            newStudents.push(id);
            return id;
          },
        );
        const guardianIds = fam.guardians.map((g) => {
          const here = g.existingId && db.people.find((p) => p.id === g.existingId);
          if (here) {
            // A teacher who is also a parent gains the parent role, so they see their child.
            if (!here.roles.includes("parent")) here.roles = [...here.roles, "parent"];
            return here.id;
          }
          report.guardiansAdded++;
          return add({
            givenName: g.givenName,
            familyName: g.familyName,
            ...(g.email ? { email: g.email } : {}),
            ...(g.phone ? { phone: g.phone } : {}),
            roles: ["parent"],
            permissions: [],
          });
        });
        report.studentsAdded += newStudents.length;
        const family = db.families.find((f) => f.id === fam.existingFamilyId);
        if (family) {
          family.studentIds = [...new Set([...family.studentIds, ...studentIds])];
          family.guardianIds = [...new Set([...family.guardianIds, ...guardianIds])];
        } else {
          db.families.push({
            id: `family-${batch}-${report.familiesAdded}`,
            schoolId: db.school.id,
            name: fam.name,
            guardianIds,
            studentIds,
          });
          report.familiesAdded++;
        }
        for (const guardianId of guardianIds)
          for (const studentId of studentIds)
            if (
              !db.guardianships.some(
                (x) => x.guardianId === guardianId && x.studentId === studentId,
              )
            )
              db.guardianships.push({
                id: `guardianship-${guardianId}-${studentId}`,
                schoolId: db.school.id,
                guardianId,
                studentId,
                seesGrades: true,
                receivesNotices: true,
                canPickUp: true,
                separateHousehold: false,
              });
        for (const studentId of newStudents) await admin.emit("student.enrolled", { studentId });
      }
      return report;
    }),
  };
}
