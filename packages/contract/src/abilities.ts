import * as z from "zod";
import type { Access, AdminPermission, Person, Section, SectionId } from "./schemas.ts";

/**
 * What a staff role can allow in some grades or classes, or the whole school (issue 285). What
 * teachers, parents and students may do comes from their classes and children instead (access.ts).
 */
export const CLASS_ABILITIES = [
  /** Class lists, registers and a student's classes. */
  "viewStudents",
  "takeAttendance",
  /** What a class is doing: its assignments, units and syllabus, without anyone's work or grades. */
  "viewAssignments",
  /** Students' work, grades and discussions, with held scores. */
  "viewWork",
  /** Set and grade work. */
  "changeGrades",
  /** Correct grades in a grading period that has closed, unless the school lets no one (issue 893). */
  "changeClosedGrades",
  /** Post notices to families: a class, a grade or the school; school-wide holders may mark them urgent. */
  "sendAnnouncements",
  /** Start conversations with families. */
  "startConversations",
] as const;

/** What a staff role can allow only school-wide: a role limited to a class gives nothing here. */
export const SCHOOL_ABILITIES = [
  /** Every school and grade notice and calendar event. */
  "readNotices",
  /** The daily register: absences, corrections and its export. */
  "keepRegister",
  /** Publish official notices to all staff, every staff group and a group's staff (issue 566). */
  "postAllStaff",
  /**
   * Publish official notices to the staff groups this person is in, and in Staff Hub to those
   * groups' channels. Starting and replying to topics in a channel needs no ability, only membership.
   */
  "postStaffChannel",
  /** Make new Staff Hub channels. */
  "createStaffChannels",
  /** Moderate joined channels and redact a reported message when also an independent reviewer. */
  "moderateStaffChat",
  /** Change or remove notices other people posted. */
  "changeAnnouncements",
  /** Add items to the weekly memo, for review (issue 481). */
  "contributeToMemo",
  /** Approve, change, send back and publish the weekly memo's items. */
  "reviewMemo",
  /** Open other people's threads, with a recorded reason. */
  "overseeMessages",
  /** Turn "No school contact" on or off for one guardian and one child (issue 789). */
  "setNoContact",
  "grantCover",
  /** Add and import students, families, staff, classes and class lists. */
  "managePeople",
  /** Import grades, and any class from Google Classroom. */
  "importGrades",
  /** Change or delete projects other people own. */
  "manageProjects",
  /** Make and change groups that aren't classes, and set their kinds (issue 483). */
  "manageGroups",
  "manageCalendarFeeds",
  /** Add, change and delete shared calendar events: school, grade and class (issue 360). */
  "manageCalendar",
  "manageWebhooks",
  "manageRoles",
  "exportRecords",
  "readAudit",
  "readFeedback",
  "sendAlerts",
  /** Add and remove the links on the staff home page (issue 486). */
  "shareLinks",
  /** Send surveys and read their results, with names for a named one (issues 484, 594). */
  "runSurveys",
  /** Lunch menus, deadlines, who may order, and the order lists (issue 487). */
  "manageLunch",
  /** Record safety drills and staff training, and read the log (issue 485). */
  "recordDrills",
  /** The school's own settings, such as paper size and the confidentiality line on printouts (issue 672). */
  "changeSchoolSettings",
  /** Import curriculum standard sets, and turn them on or off (issue 606). */
  "manageStandards",
] as const;

export const Ability = z.enum([...CLASS_ABILITIES, ...SCHOOL_ABILITIES]);
export type Ability = z.infer<typeof Ability>;

export type StarterKey = AdminPermission | "assistant" | "head";

/** The roles every school starts with. A school can rename or copy them; only Principal's abilities are fixed. */
export const STARTER_ROLES = {
  principal: { id: "role-principal", name: "Principal", full: true, abilities: [] },
  office: {
    id: "role-office",
    name: "Office",
    full: false,
    abilities: [
      "viewStudents",
      "takeAttendance",
      "viewAssignments",
      "viewWork",
      "sendAnnouncements",
      "startConversations",
      "readNotices",
      "postAllStaff",
      "keepRegister",
      "overseeMessages",
      "setNoContact",
      "grantCover",
      "managePeople",
      "manageCalendar",
      "shareLinks",
      "manageLunch",
    ],
  },
  billing: { id: "role-billing", name: "Billing", full: false, abilities: ["readNotices"] },
  assistant: {
    id: "role-assistant",
    name: "Teaching assistant",
    full: false,
    // No grades and no family messages until the school ticks them (issue 383).
    abilities: ["viewStudents", "takeAttendance", "viewAssignments"],
  },
  // A department or division head posts to their own staff groups; nobody holds it until the school gives it (issue 566).
  head: { id: "role-head", name: "Department head", full: false, abilities: ["postStaffChannel"] },
} as const satisfies Record<
  StarterKey,
  { id: string; name: string; full: boolean; abilities: Ability[] }
>;

/** What an ability can't work without: changing grades in a class means seeing its work and students. */
const NEEDS: Partial<Record<Ability, Ability>> = {
  takeAttendance: "viewStudents",
  viewAssignments: "viewStudents",
  viewWork: "viewAssignments",
  changeGrades: "viewWork",
  changeClosedGrades: "changeGrades",
  startConversations: "viewStudents",
  keepRegister: "viewStudents",
  grantCover: "viewStudents",
  manageGroups: "viewStudents",
  // It is set on the student's page, which only they open.
  setNoContact: "managePeople",
};

/** These abilities and everything they need. */
export function withNeeded(abilities: readonly Ability[]): Ability[] {
  const all = new Set(abilities);
  // A set visits what is added while it is walked, so needs of needs are followed too.
  for (const a of all) {
    const needed = NEEDS[a];
    if (needed) all.add(needed);
  }
  return Ability.options.filter((a) => all.has(a));
}

/** These abilities without one of them, and without whatever can't work once it is gone. */
export const withoutAbility = (abilities: readonly Ability[], gone: Ability) =>
  abilities.filter((a) => !withNeeded([a]).includes(gone));

/**
 * May this person do this in this class, as its teacher, through a staff role, or (for attendance)
 * while covering it? Screens use it to show only what works; the server decides in access.ts.
 */
export function mayInClass(
  person: Staff & Pick<Person, "id">,
  section: Pick<Section, "id" | "teacherIds" | "covering">,
  ability: (typeof CLASS_ABILITIES)[number],
) {
  if (holds(person, ability, section.id)) return true;
  if (!person.roles.includes("teacher")) return false;
  if (section.teacherIds.includes(person.id)) return true;
  return !!section.covering && (ability === "takeAttendance" || ability === "viewStudents");
}

/** Does this ability count only for the whole school? */
export const isSchoolAbility = (ability: Ability) => SCHOOL_ABILITIES.some((a) => a === ability);

/** What a role really allows its holder: limited to some classes, its whole-school abilities do nothing. */
export const roleAllows = (
  role: { full: boolean; abilities: readonly Ability[] },
  scope: { kind: "school" | "grades" | "classes" },
): Ability[] =>
  (role.full ? Ability.options : role.abilities).filter(
    (a) => scope.kind === "school" || !isSchoolAbility(a),
  );

/** A starter role held for the whole school. */
export const starterAccess = (key: StarterKey): Access => {
  const { id, name, full, abilities } = STARTER_ROLES[key];
  return {
    roleId: id,
    roleName: name,
    full,
    abilities: full ? [...Ability.options] : [...abilities],
    sectionIds: null,
    gradeLevels: [],
  };
};

/** Which starter role this is, while it still has its first name: screens translate that name. */
export const starterKey = (role: { id: string; name: string }) =>
  (["principal", "office", "billing", "assistant", "head"] as const).find(
    (key) => STARTER_ROLES[key].id === role.id && STARTER_ROLES[key].name === role.name,
  );

/** Only a Principal has these in docs/privacy.md, so adding one to another role asks first and is logged. */
export const beyondPrivacyTable = (abilities: readonly Ability[]) =>
  abilities.filter((a) => !STARTER_ROLES.office.abilities.some((o) => o === a));

type Staff = Pick<Person, "roles" | "access">;

const granting = (person: Staff, ability: Ability): Access[] =>
  person.roles.includes("admin") ? person.access.filter((a) => a.abilities.includes(ability)) : [];

/**
 * May this person do this: in the whole school, or with `sectionId` at least in that class? Roles
 * add up, and count only together with the admin role (issue 150).
 */
export const holds = (person: Staff, ability: Ability, sectionId?: SectionId) =>
  granting(person, ability).some(
    (a) => a.sectionIds === null || (sectionId !== undefined && a.sectionIds.includes(sectionId)),
  );

/** May this person do this for a whole grade? */
export const holdsForGrade = (person: Staff, ability: Ability, gradeLevel: number) =>
  granting(person, ability).some(
    (a) => a.sectionIds === null || a.gradeLevels.includes(gradeLevel),
  );

/** The classes a person's limited roles cover for this ability; a school-wide role isn't listed. */
export const sectionsHeld = (person: Staff, ability: Ability) =>
  granting(person, ability).flatMap((a) => a.sectionIds ?? []);

/** The one role that always allows everything: a school keeps at least one person with it. */
export const hasFullAccess = (person: Staff) =>
  person.roles.includes("admin") && person.access.some((a) => a.full);
