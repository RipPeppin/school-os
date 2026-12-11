import { ORPCError } from "@orpc/server";
import {
  hasRole,
  isOffice,
  limitsCustody,
  mayHoldTeacherRole,
  planPermissionChange,
  planTeacherRole,
} from "@school-os/contract";
import { DEMO } from "../generate.ts";
import { type Helpers } from "./helpers.ts";

export function coreHandlers(h: Helpers) {
  const {
    db,
    os,
    viewer,
    childrenOf,
    admin,
    personById,
    teachesSection,
    assertCanSeeStudent,
    coversSection,
    onRegister,
    classesToday,
    sectionFor,
  } = h;
  /** Students with a custody limit on any guardianship: staff ask the office. */
  const custodyLimited = new Set(db.guardianships.filter(limitsCustody).map((g) => g.studentId));
  return {
    me: os.core.me.handler(({ context }) => {
      const person = viewer(context);
      const students = hasRole(person, "parent")
        ? childrenOf(person.id)
        : hasRole(person, "student")
          ? [person]
          : [];
      return { person, school: db.school, students, today: db.today };
    }),
    viewers: os.core.viewers.handler(() =>
      Object.values(DEMO).flatMap((id) => db.people.filter((p) => p.id === id)),
    ),
    setLanguage: os.core.setLanguage.handler(({ context, input, errors }) => {
      if (!db.school.languages.includes(input.language)) throw errors.BAD_REQUEST();
      const person = viewer(context);
      person.language = input.language;
      return { ok: true };
    }),
    permissions: os.core.permissions.handler(({ context }) => {
      admin.principalOnly(viewer(context));
      return {
        admins: db.people.filter((p) => hasRole(p, "admin")),
        staff: db.people.filter(mayHoldTeacherRole),
        log: db.auditLog
          .filter((e) => e.action === "permissions.changed" || e.action === "cover.granted")
          .reverse(),
      };
    }),
    setPermissions: os.core.setPermissions.handler(({ context, input }) => {
      const actor = admin.principalOnly(viewer(context));
      const plan = planPermissionChange(db.people, actor.id, input.personId, input.permissions);
      if (!plan.ok) throw new ORPCError(plan.code, plan.message ? { message: plan.message } : {});
      const person = db.people.find((p) => p.id === input.personId)!;
      if (!plan.changed) return person;
      db.auditLog.push({
        id: `audit-${db.auditLog.length + 1}`,
        schoolId: db.school.id,
        at: admin.stamp(),
        actorId: actor.id,
        action: "permissions.changed",
        subjectId: person.id,
        before: plan.before,
        after: plan.after,
      });
      // shortcut: nobody is told by email yet, here or on the server (#26).
      person.permissions = plan.after;
      return person;
    }),
    setTeacher: os.core.setTeacher.handler(({ context, input }) => {
      const actor = viewer(context);
      const person = db.people.find((p) => p.id === input.personId);
      const plan = planTeacherRole(actor, person, input.teacher);
      if (!plan.ok || !person) throw new ORPCError(plan.ok ? "NOT_FOUND" : plan.code);
      if (!plan.changed) return person;
      db.auditLog.push({
        id: `audit-${db.auditLog.length + 1}`,
        schoolId: db.school.id,
        at: admin.stamp(),
        actorId: actor.id,
        action: "permissions.changed",
        subjectId: person.id,
        before: person.permissions,
        after: person.permissions,
        rolesBefore: plan.before,
        rolesAfter: plan.after,
      });
      person.roles = plan.after;
      return person;
    }),
    sections: os.core.sections.handler(({ context, input }) => {
      const viewing = viewer(context);
      const { studentId } = input;
      if (studentId) {
        assertCanSeeStudent(context, studentId);
        return db.sections.filter((s) => s.studentIds.includes(studentId));
      }
      // Billing sees no class lists (docs/privacy.md).
      if (isOffice(viewing)) return db.sections;
      return db.sections.filter(
        (s) =>
          teachesSection(s, viewing.id) ||
          coversSection(s, viewing.id) ||
          classesToday(viewing.id).includes(s.id),
      );
    }),
    roster: os.core.roster.handler(({ context, input }) =>
      onRegister(sectionFor(context, input.sectionId, "register"))
        .map((id) => ({
          ...personById(id),
          ...(custodyLimited.has(id) && { custody: "askOffice" as const }),
        }))
        .sort((a, b) => a.familyName.localeCompare(b.familyName)),
    ),
    grantCover: os.core.grantCover.handler(({ context, input }) => {
      const actor = admin.officeOrPrincipal(viewer(context));
      const section = db.sections.find((s) => s.id === input.sectionId);
      const teacher = db.people.find((p) => p.id === input.teacherId);
      if (!section) throw new ORPCError("NOT_FOUND");
      if (!teacher || !hasRole(teacher, "teacher"))
        throw new ORPCError("BAD_REQUEST", { message: "Cover goes to a teacher." });
      const grant = {
        id: `cover-${db.coverGrants.length + 1}`,
        schoolId: db.school.id,
        ...input,
        grantedBy: actor.id,
      };
      db.coverGrants.push(grant);
      db.auditLog.push({
        id: `audit-${db.auditLog.length + 1}`,
        schoolId: db.school.id,
        at: admin.stamp(),
        actorId: actor.id,
        action: "cover.granted",
        subjectId: teacher.id,
        sectionId: section.id,
        startsOn: input.startsOn,
        endsOn: input.endsOn,
      });
      return grant;
    }),
    teachers: os.core.teachers.handler(({ context }) => {
      admin.officeOrPrincipal(viewer(context));
      return db.people
        .filter((p) => hasRole(p, "teacher"))
        .toSorted(
          (x, y) =>
            x.familyName.localeCompare(y.familyName) || x.givenName.localeCompare(y.givenName),
        );
    }),
    // shortcut: the fake school sends no notices and keeps no devices; the server does (issue 124).
    inbox: os.core.inbox.handler(({ context }) => {
      viewer(context);
      return [];
    }),
    savePushSubscription: os.core.savePushSubscription.handler(({ context }) => {
      viewer(context);
      return { ok: true };
    }),
  };
}
