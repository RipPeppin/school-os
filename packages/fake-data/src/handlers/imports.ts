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
  return {
    preview: os.imports.preview.handler(({ context, input }) => {
      admin.officeOrPrincipal(viewer(context));
      const { rows, problems } = readRows(input.csv);
      return { rows, problems, ...proposeFamilies(rows, db.people) };
    }),
    commit: os.imports.commit.handler(async ({ context, input }) => {
      admin.officeOrPrincipal(viewer(context));
      const plan = importPlanFor(input.csv, db.people, input.decisions);
      if (plan.undecided)
        throw new ORPCError("BAD_REQUEST", {
          message: `${plan.undecided} families still need a decision.`,
        });
      const report = {
        studentsAdded: 0,
        guardiansAdded: 0,
        familiesAdded: 0,
        rowsSkipped: plan.rowsSkipped,
      };
      const batch = Date.now().toString(36);
      let n = 0;
      for (const fam of plan.families) {
        const add = (p: Omit<Person, "id" | "schoolId">) => {
          const id = PersonId.parse(`import-${batch}-${++n}`);
          db.people.push({ id, schoolId: db.school.id, ...p });
          return id;
        };
        const studentIds = fam.students.map((st) =>
          add({ ...st, roles: ["student"], permissions: [] }),
        );
        const guardianIds = fam.guardians.map((g) => {
          const known = g.existingId && db.people.find((p) => p.id === g.existingId);
          if (known) {
            // A teacher who is also a parent gains the parent role, so they see their child.
            if (!known.roles.includes("parent")) known.roles = [...known.roles, "parent"];
            return known.id;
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
        report.studentsAdded += studentIds.length;
        db.families.push({
          id: `family-${batch}-${report.familiesAdded}`,
          schoolId: db.school.id,
          name: fam.name,
          guardianIds,
          studentIds,
        });
        for (const guardianId of guardianIds)
          for (const studentId of studentIds)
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
        report.familiesAdded++;
        for (const studentId of studentIds) await admin.emit("student.enrolled", { studentId });
      }
      return report;
    }),
  };
}
