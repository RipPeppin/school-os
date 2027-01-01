// Students-and-families CSV import (issues 22 and 132) on PostgreSQL. The rules (reading the file, proposing
// families, the office's decisions, what a re-run updates) live in
// @school-os/contract; this file only stores the result, in one transaction so a failed import adds nobody.
// The file itself is never stored: the server reads it from the request (docs/privacy.md).
import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import {
  ClassroomError,
  dueAtFor,
  type FamilyLinks,
  type ImportPreview,
  nameKey,
  planClassroom,
  type RecordOp,
  type RecordsPlan,
  importPlanFor,
  importRefsFor,
  PersonId,
  planRecords,
  readRows,
  type RecordKind,
  hasFullAccess,
  holds,
  SectionId,
} from "@school-os/contract";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  authed,
  can,
  lockClosedAccess,
  sectionOf,
  type SignedIn,
  type Viewer,
  viewingNow,
} from "./access.ts";
import { classroomFor } from "./classroom.ts";
import * as audit from "./audit.ts";
import { excluded, inBatches, schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { byId } from "./db/share.ts";
import { sectionsWhere, toPerson } from "./core.ts";
import {
  addStandardCategories,
  type Grader,
  gradeMany,
  gradebookRecords,
  saveLineItem,
} from "./gradebook.ts";

const os = authed;

function reviewRoster(
  roster: Awaited<ReturnType<typeof known>>["roster"],
  grades: ReadonlySet<number>,
  plan: ReturnType<typeof importPlanFor>,
): ImportPreview["rosterReview"] {
  if (plan.undecided) return undefined;
  // A row left out could be someone who seems missing.
  if (plan.rowsSkipped.length) return { kind: "rowsSkipped" };
  if (!grades.size) return undefined;
  const covered = roster.filter(({ gradeLevel }) => grades.has(gradeLevel));
  const students = plan.families.flatMap((family) => family.students);
  const mentioned = new Set(students.flatMap(({ existingId }) => existingId ?? []));
  // Without a student ID, a row with a new or blank grade counts as a new student, but its name is on the list.
  const added = new Set(
    students.flatMap((student) => (student.existingId ? [] : nameKey(student))),
  );
  const missing = covered
    .filter((student) => !mentioned.has(student.id) && !added.has(nameKey(student)))
    .toSorted(
      (a, b) => a.familyName.localeCompare(b.familyName) || a.givenName.localeCompare(b.givenName),
    );
  if (missing.length * 2 > covered.length) return { kind: "incomplete" };
  return missing.length ? { kind: "missing", students: missing } : undefined;
}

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
  const [people, refs, familyRows, members, links, edited] = await Promise.all([
    db.select().from(t.person),
    db.select().from(t.importRef),
    db.select().from(t.family),
    db.select().from(t.familyMember),
    db
      .select({ guardianId: t.guardianship.guardianId, studentId: t.guardianship.studentId })
      .from(t.guardianship),
    editedSinceImport(db),
  ]);
  const membersOf = byId(members, (m) => m.familyId);
  const of = (familyId: string, kind: "guardian" | "student") =>
    membersOf(familyId)
      .filter((m) => m.kind === kind)
      .map((m) => m.personId);
  const families: FamilyLinks[] = familyRows.map((f) => ({
    id: f.id,
    guardianIds: of(f.id, "guardian"),
    studentIds: of(f.id, "student"),
  }));
  const roster = people.flatMap((person) =>
    person.roles.includes("student") &&
    !person.leftOn &&
    !person.disabled &&
    person.gradeLevel !== null
      ? [
          {
            id: PersonId.parse(person.id),
            givenName: person.givenName,
            familyName: person.familyName,
            ...(person.arabicName ? { arabicName: person.arabicName } : {}),
            gradeLevel: person.gradeLevel,
          },
        ]
      : [],
  );
  return { people: people.map(toPerson), roster, refs, families, links, edited };
}

/** Staff, sections, enrolment and grades: what the import rules compare a file with. */
async function recordsState(
  db: SchoolDb,
  today: string,
  mayChangeClosed: (sectionId: SectionId) => boolean,
) {
  const [people, refs, sections, members, gradingPeriods, gradebook, edited] = await Promise.all([
    db.select().from(t.person),
    db.select().from(t.importRef),
    sectionsWhere(db),
    db.select().from(t.sectionMember).where(eq(t.sectionMember.kind, "student")),
    db.select().from(t.gradingPeriod),
    gradebookRecords(db),
    editedSinceImport(db),
  ]);
  // The same rule the gradebook refuses a score by (dueAfterLeaving).
  const leftOn = new Map(people.flatMap((p) => (p.leftOn ? [[p.id, p.leftOn] as const] : [])));
  const own = leftOn.size
    ? await db
        .select()
        .from(t.dueDate)
        .where(inArray(t.dueDate.studentId, [...leftOn.keys()]))
    : [];
  return {
    afterLeaving: (studentId: PersonId, lineItemId: string | undefined, dueAt: string) => {
      const left = leftOn.get(studentId);
      return (
        !!left && dueAtFor({ id: lineItemId ?? "", dueAt }, studentId, own).slice(0, 10) >= left
      );
    },
    today,
    gradingPeriods,
    people: people.map(toPerson),
    refs,
    sections,
    enrolments: members.map((m) => ({ sectionId: m.sectionId, studentId: m.personId })),
    ...gradebook,
    mayChangeClosed,
    edited,
  };
}

const planFile = async (
  db: SchoolDb,
  today: string,
  mayChangeClosed: (sectionId: SectionId) => boolean,
  input: { kind: RecordKind; csv: string; mapping?: Record<string, string> | undefined },
) =>
  planRecords(input.kind, input.csv, await recordsState(db, today, mayChangeClosed), input.mapping);

/** The classes this person teaches, now or later, with their grades. */
const teaching = async (tx: SchoolDb, id: PersonId) =>
  (
    await tx
      .select({ id: t.section.id, gradeLevel: t.section.gradeLevel })
      .from(t.sectionMember)
      .innerJoin(t.section, eq(t.section.id, t.sectionMember.sectionId))
      .where(and(eq(t.sectionMember.personId, id), eq(t.sectionMember.kind, "teacher")))
  ).map((s) => `${s.gradeLevel} ${s.id}`);

/**
 * `runOps`, refused whole when someone who only manages roles would give themselves a class or a
 * grade: teaching brings access, its groups' roles included, and nobody raises their own (issue 407).
 */
async function runImport(
  tx: SchoolDb,
  schoolId: string,
  actor: Viewer,
  mayChangeClosed: (sectionId: SectionId) => boolean,
  plan: RecordsPlan,
  source: "csv" | "classroom",
) {
  const checked = holds(actor, "manageRoles") && !hasFullAccess(actor);
  const before = checked ? await teaching(tx, actor.id) : [];
  const grader: Grader = {
    id: actor.id,
    // `can.importRecords` was asked under the run's lock.
    stillGrades: async () => {},
    mayChangeClosed: async (_: SchoolDb, id: SectionId) => mayChangeClosed(id),
  };
  const kept = await runOps(tx, { schoolId, grader }, plan.ops, source);
  if (checked && (await teaching(tx, actor.id)).some((s) => !before.includes(s)))
    throw new ORPCError("FORBIDDEN");
  return reportOf(plan, kept);
}

/**
 * What a run did. `kept` is why each of the plan's grades was left alone after all: a teacher saved it, or its
 * work moved into a closed grading period, while the run waited. The plan lists a grade and its change
 * together, so they are in the same order.
 */
function reportOf(plan: RecordsPlan, kept: Awaited<ReturnType<typeof gradeMany>>) {
  const rowsSkipped = [...plan.rowsSkipped];
  let grade = 0;
  const done = plan.changes.filter((c) => {
    if (c.action === "skip") {
      if (c.reason === "editedHere")
        rowsSkipped.push({ line: c.line, code: "editedHere", detail: c.name });
      return false;
    }
    const reason = c.record === "result" ? kept[grade++]?.reason : undefined;
    if (reason && reason !== "unchanged")
      rowsSkipped.push({ line: c.line, code: reason, detail: c.name });
    return !reason;
  });
  return {
    created: done.filter((c) => c.action === "create").length,
    updated: done.filter((c) => c.action === "update").length,
    rowsSkipped: rowsSkipped.sort((a, b) => a.line - b.line),
  };
}

/**
 * One import at a time, so what a run compares its file with is what it changes. Then no one can change the
 * school's choice or a role until it ends, so the person it returns, read after the wait, is who the
 * run must ask about: whether they may import at all, too (issue 893).
 */
async function lockImport(tx: SchoolDb, context: SignedIn) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('school-os:import'))`);
  await lockClosedAccess(tx);
  return viewingNow(tx, context);
}

/**
 * Carries out a planned run inside the caller's transaction, a few statements per kind of op however
 * many rows there are (issue 554). Classroom and CSV imports write the same way. Kinds run in an order
 * that puts every row before the ops that need it: people and classes, then members, line items, grades.
 */
async function runOps(
  tx: SchoolDb,
  w: { schoolId: string; grader: Grader },
  ops: RecordOp[],
  source: "csv" | "classroom",
) {
  const { schoolId, grader } = w;
  const of = <K extends RecordOp["op"]>(op: K) =>
    ops.filter((o): o is Extract<RecordOp, { op: K }> => o.op === op);
  const refs: (typeof t.importRef.$inferInsert)[] = [];
  const ref = (kind: "person" | "section" | "lineItem", sourceId: string, recordId: string) =>
    refs.push({ schoolId, kind, source, sourceId, recordId });

  const people = [
    ...of("createStaff").map((o) => {
      const id = PersonId.parse(`p-${randomUUID()}`);
      const { phone, title, ...person } = o.person;
      ref("person", o.sourceId, id);
      // No role until the principal gives one on the Permissions page (issue 284).
      return { id, schoolId, ...person, phone: phone ?? null, title: title ?? null, roles: [] };
    }),
    ...of("createStudent").map((o) => {
      ref("person", o.sourceId, o.id);
      return { id: o.id, schoolId, ...o.person, roles: ["student" as const] };
    }),
  ];
  await inBatches(people, (batch) =>
    tx.insert(t.person).values(batch.map((p) => ({ ...p, importedAt: imported }))),
  );
  /* oxlint-disable no-await-in-loop -- an update per changed staff member or class (each sets its own
     columns) and a save per assignment (with the gradebook's checks): never one per grade or student */
  for (const o of of("updateStaff")) {
    await tx
      .update(t.person)
      .set({ ...o.set, importedAt: imported })
      .where(eq(t.person.id, o.id));
    if (o.link) ref("person", o.link.sourceId, o.id);
  }
  const sections = of("createSection").map((o) => {
    const id = SectionId.parse(`section-${randomUUID()}`);
    ref("section", o.sourceId, id);
    return { o, id };
  });
  await inBatches(sections, (batch) =>
    tx.insert(t.section).values(batch.map(({ o, id }) => ({ id, schoolId, ...o.section }))),
  );
  await addStandardCategories(
    tx,
    schoolId,
    sections.map((s) => s.id),
  );
  const updated = of("updateSection");
  for (const o of updated)
    if (Object.keys(o.set).length)
      await tx.update(t.section).set(o.set).where(eq(t.section.id, o.id));
  const members = [
    ...sections.flatMap(({ o, id }) =>
      o.teacherId ? [{ sectionId: id, personId: o.teacherId, kind: "teacher" as const }] : [],
    ),
    ...of("enrol").map((o) => ({
      sectionId: o.sectionId,
      personId: o.studentId,
      kind: "student" as const,
      startsOn: o.startsOn,
    })),
  ];
  await inBatches(members, (batch) => tx.insert(t.sectionMember).values(batch));
  const teachers = updated.flatMap((o) =>
    o.teacherId ? [{ sectionId: o.id, personId: o.teacherId, kind: "teacher" as const }] : [],
  );
  await inBatches(teachers, (batch) =>
    tx.insert(t.sectionMember).values(batch).onConflictDoNothing(),
  );

  const itemIds = new Map(
    (
      await tx
        .select()
        .from(t.importRef)
        .where(and(eq(t.importRef.kind, "lineItem"), eq(t.importRef.source, source)))
    ).map((r) => [r.sourceId, r.recordId]),
  );
  // Line items go through the gradebook's own functions (ADR 0005).
  for (const o of of("saveLineItem")) {
    const row = await saveLineItem(
      tx,
      schoolId,
      grader,
      { ...o.item, ...(o.id ? { id: o.id } : {}), kind: "homework" },
      { assignedAt: `${o.item.dueAt.slice(0, 10)}T08:00:00`, source: "import", posted: true },
    );
    if (!o.id) {
      ref("lineItem", o.sourceId, row.id);
      itemIds.set(o.sourceId, row.id);
    }
  }
  /* oxlint-enable no-await-in-loop */
  await inBatches(refs, (batch) => tx.insert(t.importRef).values(batch));
  // Grades too, so each one is audited.
  return gradeMany(
    tx,
    { schoolId, grader, importedFrom: source },
    of("grade").map((o) => {
      const lineItemId = itemIds.get(o.lineItemSourceId);
      if (!lineItemId) throw new ORPCError("INTERNAL_SERVER_ERROR");
      return {
        lineItemId,
        studentId: o.studentId,
        edit: { score: o.score, ...(o.comment ? { comment: o.comment } : {}) },
      };
    }),
  );
}

/** A Classroom problem is the answer the screen shows; anything else is a real error. */
const problemOf = (e: unknown) => {
  if (e instanceof ClassroomError) return { kind: "problem" as const, problem: e.problem };
  throw e;
};

/** Checks who may import into the section, then reads the class whole, before any transaction. */
async function readCourse(c: SignedIn, input: { courseId: string; sectionId: SectionId }) {
  await sectionOf(c.db, input.sectionId);
  await can.importRecords(c, "classroom", input.sectionId);
  return (await classroomFor(c)).read(input.courseId);
}

export const imports = {
  classroomCourses: os.imports.classroomCourses.handler(async ({ context }) => {
    await can.browseClassroom(context);
    try {
      return { kind: "ok" as const, courses: await (await classroomFor(context)).courses() };
    } catch (e) {
      return problemOf(e);
    }
  }),

  classroomConnect: os.imports.classroomConnect.handler(({ input }) => ({
    url: `/classroom/connect?returnTo=${encodeURIComponent(input.returnTo)}`,
  })),

  previewClassroom: os.imports.previewClassroom.handler(async ({ context, input }) => {
    let cls;
    try {
      cls = await readCourse(context, input);
    } catch (e) {
      return problemOf(e);
    }
    const plan = planClassroom(
      cls,
      input.sectionId,
      await recordsState(context.db, context.today, await can.mayChangeClosedGrades(context)),
      input.decisions ?? [],
      { createsPeople: can.createPeople(context.viewer) },
    );
    const { ops: _ops, fileProblem, ...preview } = plan;
    return {
      kind: "ok" as const,
      preview: { ...preview, ...(fileProblem ? { fileProblem } : {}) },
    };
  }),

  commitClassroom: os.imports.commitClassroom.handler(async ({ context, input }) => {
    let cls;
    try {
      cls = await readCourse(context, input);
    } catch (e) {
      return problemOf(e);
    }
    const { db, schoolId } = context;
    return audit.change(db, async (tx) => {
      const now = await lockImport(tx, context);
      await can.importRecords(now, "classroom", input.sectionId);
      const { viewer } = now;
      const mayChangeClosed = await can.mayChangeClosedGrades(now);
      const plan = planClassroom(
        cls,
        input.sectionId,
        await recordsState(tx, context.today, mayChangeClosed),
        input.decisions ?? [],
        { createsPeople: can.createPeople(viewer) },
      );
      if (plan.undecided)
        throw new ORPCError("BAD_REQUEST", {
          message: `${plan.undecided} students or categories still need a decision.`,
        });
      const report = await runImport(tx, schoolId, viewer, mayChangeClosed, plan, "classroom");
      return {
        result: { kind: "ok" as const, report },
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: input.sectionId,
          action: "records.imported",
          kind: "grades",
          source: "classroom",
          courseId: input.courseId,
          ...report,
          rowsSkipped: report.rowsSkipped.length,
        },
      };
    });
  }),

  previewRecords: os.imports.previewRecords.handler(async ({ context, input }) => {
    await can.importRecords(context, input.kind);
    const { changes, rowsSkipped, fileProblem } = await planFile(
      context.db,
      context.today,
      await can.mayChangeClosedGrades(context),
      input,
    );
    return { changes, rowsSkipped, ...(fileProblem ? { fileProblem } : {}) };
  }),

  commitRecords: os.imports.commitRecords.handler(async ({ context, input }) => {
    await can.importRecords(context, input.kind);
    const { db, schoolId } = context;
    return audit.change(db, async (tx) => {
      const now = await lockImport(tx, context);
      await can.importRecords(now, input.kind);
      const { viewer: actor } = now;
      const mayChangeClosed = await can.mayChangeClosedGrades(now);
      const plan = await planFile(tx, context.today, mayChangeClosed, input);
      if (plan.fileProblem)
        throw new ORPCError("BAD_REQUEST", { message: "This file can't be imported." });
      const report = await runImport(tx, schoolId, actor, mayChangeClosed, plan, "csv");
      return {
        result: report,
        audit: {
          schoolId,
          actorId: actor.id,
          subjectId: schoolId,
          action: "records.imported",
          kind: input.kind,
          source: "csv",
          ...(input.fileName ? { fileName: input.fileName } : {}),
          ...report,
          rowsSkipped: report.rowsSkipped.length,
        },
      };
    });
  }),

  preview: os.imports.preview.handler(async ({ context, input }) => {
    can.importPeople(context.viewer);
    const { rows, problems, explicitGrades } = readRows(input.csv, input.mapping);
    const { people, roster, ...rest } = await known(context.db);
    const plan = importPlanFor(input.csv, people, input.decisions ?? {}, rest, input.mapping);
    const rosterReview = reviewRoster(roster, explicitGrades, plan);
    return {
      ...(rosterReview ? { rosterReview } : {}),
      rows,
      problems,
      ...plan.proposal,
      changes: plan.changes,
      rowsSkipped: plan.rowsSkipped,
    };
  }),

  commit: os.imports.commit.handler(async ({ context, input }) => {
    can.importPeople(context.viewer);
    const { db, schoolId } = context;
    return audit.change(db, async (tx) => {
      // The duplicate check reads inside the lock, so a double submit adds nobody twice.
      const { viewer: actor } = await lockImport(tx, context);
      can.importPeople(actor);
      const { people, ...rest } = await known(tx);
      const plan = importPlanFor(input.csv, people, input.decisions, rest, input.mapping);
      if (plan.undecided)
        throw new ORPCError("BAD_REQUEST", {
          message: `${plan.undecided} families still need a decision.`,
        });
      const newId = () => PersonId.parse(`p-${randomUUID()}`);
      // Every family's rows go in together, a few statements per table however long the file (issue 529).
      // A new child with two homes is in two of them, as one person.
      const newStudents = new Map<string, PersonId>();
      const rows = plan.families.map((fam) => {
        const students = fam.students.map((s) => {
          const already = s.existingId ?? newStudents.get(s.key);
          const id = already ?? newId();
          newStudents.set(s.key, id);
          return {
            id,
            isNew: !already,
            values: { givenName: s.givenName, familyName: s.familyName, gradeLevel: s.gradeLevel },
          };
        });
        const guardianRows = fam.guardians.map((g) => ({ g, id: g.existingId ?? newId() }));
        const newGuardians = guardianRows
          .filter(({ g }) => !g.existingId)
          .map(({ g, id }) => ({
            id,
            schoolId,
            givenName: g.givenName,
            familyName: g.familyName,
            email: g.email ?? null,
            phone: g.phone ?? null,
            roles: ["parent" as const],
            importedAt: imported,
          }));
        const reused = fam.guardians.flatMap((g) => (g.existingId ? [g.existingId] : []));
        const guardianIds = [...reused, ...newGuardians.map((g) => g.id)];
        const familyId = fam.existingFamilyId ?? `family-${randomUUID()}`;
        return {
          students,
          newGuardians,
          reused,
          // Where each person came from, so a re-run finds them again (a known ref stays as it is).
          refs: importRefsFor(
            fam,
            students.map((s) => s.id),
            guardianRows.map((r) => r.id),
          ).map((r) => ({ schoolId, ...r })),
          family: fam.existingFamilyId ? [] : [{ id: familyId, schoolId, name: fam.name }],
          members: [
            ...students.map((s) => ({ familyId, personId: s.id, kind: "student" as const })),
            ...guardianIds.map((personId) => ({ familyId, personId, kind: "guardian" as const })),
          ],
          links: guardianIds.flatMap((guardianId) =>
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
          ),
        };
      });
      const students = rows.flatMap((r) => r.students);
      const added = students.filter((s) => s.isNew);
      const newGuardians = rows.flatMap((r) => r.newGuardians);
      const reused = rows.flatMap((r) => r.reused);
      const families = rows.flatMap((r) => r.family);

      // In table order, so each row's references exist before it.
      await inBatches(
        plan.updates.map((student) => ({
          ...student,
          schoolId,
          roles: ["student" as const],
          importedAt: imported,
        })),
        (batch) =>
          tx
            .insert(t.person)
            .values(batch)
            .onConflictDoUpdate({
              target: t.person.id,
              set: {
                givenName: excluded(t.person.givenName),
                familyName: excluded(t.person.familyName),
                gradeLevel: excluded(t.person.gradeLevel),
                importedAt: excluded(t.person.importedAt),
              },
            }),
      );
      await inBatches(
        added.map((s) => ({
          id: s.id,
          schoolId,
          ...s.values,
          roles: ["student" as const],
          importedAt: imported,
        })),
        (batch) => tx.insert(t.person).values(batch),
      );
      await inBatches(newGuardians, (batch) => tx.insert(t.person).values(batch));
      // A teacher who is also a parent gains the parent role, so they see their child.
      await inBatches(plan.newParents, (ids) =>
        tx
          .update(t.person)
          .set({ roles: sql`array_append(${t.person.roles}, 'parent')` })
          .where(and(inArray(t.person.id, ids), sql`not ('parent' = any(${t.person.roles}))`)),
      );
      await inBatches(
        rows.flatMap((r) => r.refs),
        (batch) => tx.insert(t.importRef).values(batch).onConflictDoNothing(),
      );
      await inBatches(families, (batch) => tx.insert(t.family).values(batch));
      await inBatches(
        rows.flatMap((r) => r.members),
        (batch) => tx.insert(t.familyMember).values(batch).onConflictDoNothing(),
      );
      // A re-run keeps the links already here, and any custody settings the office gave them.
      await inBatches(
        rows.flatMap((r) => r.links),
        (batch) => tx.insert(t.guardianship).values(batch).onConflictDoNothing(),
      );
      const report = {
        studentsAdded: added.length,
        // With those who only get their new ID stored.
        studentsUpdated: plan.changes.filter((c) => c.record === "student" && c.action === "update")
          .length,
        guardiansAdded: newGuardians.length,
        familiesAdded: families.length,
        linksAdded: plan.changes.filter((c) => c.record === "link").length,
      };
      const guardiansReused = reused.length;
      // shortcut: the old in-browser fake emitted student.enrolled per student; the server has no event bus yet, so add it with webhooks.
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
