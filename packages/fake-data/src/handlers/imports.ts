import { ORPCError } from "@orpc/server";
import {
  ClassroomError,
  demoClassroom,
  type ClassroomDecisions,
  gradeChange,
  hasRole,
  isPrincipal,
  planClassroom,
  type RecordOp,
  importPlanFor,
  importRefsFor,
  isOffice,
  type Person,
  PersonId,
  planRecords,
  proposeFamilies,
  readRows,
  type RecordKind,
  SectionId,
} from "@school-os/contract";
import { type Helpers } from "./helpers.ts";

export function importsHandlers(h: Helpers) {
  const { db, os, viewer, admin, teachesSection } = h;
  const edited = () => Object.keys(db.importEdits).filter((id) => db.importEdits[id] === "edited");
  const imported = (id: string) => {
    db.importEdits[id] = "imported";
  };
  const known = () => ({ refs: db.importRefs, families: db.families, edited: edited() });
  // Office imports everything but grades; only the principal imports grades (owner, 2026-12-10).
  const mayImport = (person: Parameters<typeof admin.principalOnly>[0], kind: RecordKind) =>
    kind === "grades" ? admin.principalOnly(person) : admin.officeOrPrincipal(person);
  const state = () => ({
    today: db.today,
    gradingPeriods: db.school.gradingPeriods,
    people: db.people,
    refs: db.importRefs,
    sections: db.sections,
    enrolments: db.enrolments,
    categories: db.categories,
    lineItems: db.lineItems,
    results: db.results,
    edited: edited(),
  });
  const planFile = (input: {
    kind: RecordKind;
    csv: string;
    mapping?: Record<string, string> | undefined;
  }) => planRecords(input.kind, input.csv, state(), input.mapping);

  /** Carries out a planned run. Classroom and CSV imports write the same way. */
  const runOps = (ops: RecordOp[], source: "csv" | "classroom") => {
    const batch = Date.now().toString(36);
    let n = 0;
    const ref = (kind: "person" | "section" | "lineItem", sourceId: string, recordId: string) =>
      db.importRefs.push({ kind, source, sourceId, recordId });
    const itemIds = new Map(
      db.importRefs
        .filter((r) => r.kind === "lineItem" && r.source === source)
        .map((r) => [r.sourceId, r.recordId]),
    );
    for (const o of ops) {
      switch (o.op) {
        case "createStaff": {
          const id = PersonId.parse(`import-${batch}-${++n}`);
          db.people.push({
            id,
            schoolId: db.school.id,
            ...o.person,
            // No role until the principal gives one on the Permissions page (issue 284).
            roles: [],
            permissions: [],
          });
          imported(id);
          ref("person", o.sourceId, id);
          break;
        }
        case "createStudent":
          db.people.push({
            id: o.id,
            schoolId: db.school.id,
            ...o.person,
            roles: ["student"],
            permissions: [],
          });
          imported(o.id);
          ref("person", o.sourceId, o.id);
          break;
        case "updateStaff": {
          const person = db.people.find((p) => p.id === o.id);
          if (!person) break;
          Object.assign(person, o.set);
          imported(person.id);
          if (o.link) ref("person", o.link.sourceId, person.id);
          break;
        }
        case "createSection": {
          const id = SectionId.parse(`section-import-${batch}-${++n}`);
          db.sections.push({
            id,
            schoolId: db.school.id,
            ...o.section,
            teacherIds: o.teacherId ? [o.teacherId] : [],
            studentIds: [],
          });
          ref("section", o.sourceId, id);
          break;
        }
        case "updateSection": {
          const section = db.sections.find((x) => x.id === o.id);
          if (!section) break;
          Object.assign(section, o.set);
          if (o.teacherId) section.teacherIds = [...section.teacherIds, o.teacherId];
          break;
        }
        case "enrol": {
          db.enrolments.push({
            id: `enrolment-import-${batch}-${++n}`,
            schoolId: db.school.id,
            sectionId: o.sectionId,
            studentId: o.studentId,
            startsOn: o.startsOn,
            endsOn: null,
          });
          const section = db.sections.find((x) => x.id === o.sectionId);
          if (section) section.studentIds = [...section.studentIds, o.studentId];
          break;
        }
        case "saveLineItem": {
          const due = o.item.dueAt.slice(0, 10);
          const periods = db.school.gradingPeriods;
          const period =
            periods.find((p) => p.startsOn <= due && due <= p.endsOn) ?? periods.at(-1);
          const existing = db.lineItems.find((li) => li.id === o.id);
          if (existing) {
            Object.assign(existing, o.item, period ? { gradingPeriodId: period.id } : {});
            break;
          }
          const id = `import-${batch}-${++n}`;
          db.lineItems.push({
            id,
            schoolId: db.school.id,
            ...o.item,
            gradingPeriodId: period?.id ?? "",
            kind: "homework",
            assignedAt: `${due}T08:00:00`,
            source: "import",
          });
          ref("lineItem", o.sourceId, id);
          itemIds.set(o.sourceId, id);
          break;
        }
        case "grade": {
          const lineItemId = itemIds.get(o.lineItemSourceId);
          if (!lineItemId) break;
          const before = db.results.find(
            (r) => r.lineItemId === lineItemId && r.studentId === o.studentId,
          );
          const values = gradeChange(
            before ?? null,
            { score: o.score, comment: o.comment },
            admin.stamp(),
          );
          const { comment, ...graded } = values;
          const rest = {
            ...graded,
            imported: { source, score: o.score },
            ...(o.readOnly ? { readOnly: o.readOnly } : {}),
          };
          if (before) Object.assign(before, rest, comment === null ? {} : { comment });
          else
            db.results.push({
              id: `${lineItemId}-${o.studentId}`,
              schoolId: db.school.id,
              lineItemId,
              studentId: o.studentId,
              submittedAt: null,
              ...rest,
              ...(comment === null ? {} : { comment }),
            });
          break;
        }
      }
    }
  };

  // Classroom (#22): the section's teacher or the principal; the office never imports grades.
  const classroomFor = (context: { viewerId: string }) => {
    const person = viewer(context);
    return demoClassroom({
      today: db.today,
      viewer: person,
      sections: db.sections,
      people: db.people,
      categories: db.categories,
    });
  };
  const mayImportClassroom = (context: { viewerId: string }, sectionId: string) => {
    const person = viewer(context);
    const section = db.sections.find((s) => s.id === sectionId);
    if (!section) throw new ORPCError("NOT_FOUND");
    const teaches = hasRole(person, "teacher") && teachesSection(section, person.id);
    if (!isPrincipal(person) && !teaches) throw new ORPCError("FORBIDDEN");
    return section;
  };
  /** A Classroom problem becomes the answer; anything else is a real error. */
  const problemOf = (e: unknown) => {
    if (e instanceof ClassroomError) return { kind: "problem" as const, problem: e.problem };
    throw e;
  };
  const planCourse = async (
    context: { viewerId: string },
    input: { courseId: string; sectionId: string; decisions?: ClassroomDecisions | undefined },
  ) => {
    const section = mayImportClassroom(context, input.sectionId);
    const cls = await classroomFor(context).read(input.courseId);
    // Only the office or a principal creates people (issue 284).
    return planClassroom(cls, section.id, state(), input.decisions ?? [], {
      createsPeople: isOffice(viewer(context)),
    });
  };

  return {
    classroomCourses: os.imports.classroomCourses.handler(async ({ context }) => {
      const person = viewer(context);
      const teaches = db.sections.some((s) => teachesSection(s, person.id));
      if (!isPrincipal(person) && !(hasRole(person, "teacher") && teaches))
        throw new ORPCError("FORBIDDEN");
      try {
        return { kind: "ok" as const, courses: await classroomFor(context).courses() };
      } catch (e) {
        return problemOf(e);
      }
    }),
    // The fake Classroom is always connected: back to the screen.
    classroomConnect: os.imports.classroomConnect.handler(({ input }) => ({ url: input.returnTo })),
    previewClassroom: os.imports.previewClassroom.handler(async ({ context, input }) => {
      try {
        const { ops: _ops, fileProblem, ...preview } = await planCourse(context, input);
        return {
          kind: "ok" as const,
          preview: { ...preview, ...(fileProblem ? { fileProblem } : {}) },
        };
      } catch (e) {
        return problemOf(e);
      }
    }),
    commitClassroom: os.imports.commitClassroom.handler(async ({ context, input }) => {
      let plan;
      try {
        plan = await planCourse(context, input);
      } catch (e) {
        return problemOf(e);
      }
      if (plan.undecided)
        throw new ORPCError("BAD_REQUEST", {
          message: `${plan.undecided} students or categories still need a decision.`,
        });
      runOps(plan.ops, "classroom");
      return {
        kind: "ok" as const,
        report: {
          created: plan.changes.filter((c) => c.action === "create").length,
          updated: plan.changes.filter((c) => c.action === "update").length,
          rowsSkipped: plan.rowsSkipped,
        },
      };
    }),
    previewRecords: os.imports.previewRecords.handler(({ context, input }) => {
      mayImport(viewer(context), input.kind);
      const { changes, rowsSkipped, fileProblem } = planFile(input);
      return { changes, rowsSkipped, ...(fileProblem ? { fileProblem } : {}) };
    }),
    commitRecords: os.imports.commitRecords.handler(({ context, input }) => {
      mayImport(viewer(context), input.kind);
      const { ops, changes, rowsSkipped, fileProblem } = planFile(input);
      if (fileProblem)
        throw new ORPCError("BAD_REQUEST", { message: "This file can't be imported." });
      runOps(ops, "csv");
      return {
        created: changes.filter((c) => c.action === "create").length,
        updated: changes.filter((c) => c.action === "update").length,
        rowsSkipped,
      };
    }),
    preview: os.imports.preview.handler(({ context, input }) => {
      admin.officeOrPrincipal(viewer(context));
      const { rows, problems } = readRows(input.csv, input.mapping);
      const proposal = proposeFamilies(rows, db.people, db.importRefs, known().families);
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
        imported(id);
        return id;
      };
      for (const fam of plan.families) {
        const newStudents: PersonId[] = [];
        const studentIds = fam.students.map(({ existingId, givenName, familyName, gradeLevel }) => {
          const st = { givenName, familyName, gradeLevel };
          const here = existingId && db.people.find((p) => p.id === existingId);
          if (here) {
            if (
              here.givenName !== givenName ||
              here.familyName !== familyName ||
              here.gradeLevel !== gradeLevel
            ) {
              Object.assign(here, st);
              imported(here.id);
              report.studentsUpdated++;
            }
            return here.id;
          }
          const id = add({ ...st, roles: ["student"], permissions: [] });
          newStudents.push(id);
          return id;
        });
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
        // Where each person came from, so a re-run finds them again (a known ref stays as it is).
        for (const ref of importRefsFor(fam, studentIds, guardianIds))
          if (
            !db.importRefs.some(
              (r) => r.kind === ref.kind && r.source === ref.source && r.sourceId === ref.sourceId,
            )
          )
            db.importRefs.push(ref);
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
