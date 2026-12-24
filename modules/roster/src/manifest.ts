import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  GraduationCapIcon,
  UsersIcon,
  UsersRoundIcon,
} from "lucide-react";
import { lazy } from "react";
import { hasRole, holds, mayInSomeClass, mayManageGroups, sectionsHeld } from "@school-os/contract";
import type { ModuleCommand, ModuleManifest, Person } from "@school-os/contract";

// Only people who may see students' work reach the grading screen (issue 383).
const grades = (p: Person) => mayInSomeClass(p, "viewWork");

/** What the grading screen offers while it is open, with its shortcuts. */
export const gradeCommands = {
  saveNext: {
    kind: "action",
    id: "grade.saveNext",
    labelKey: "work.saveNext",
    keywordsKey: "palette.command.saveNextKeywords",
    icon: CheckIcon,
    // Ctrl+Enter on a Mac too: the hint under the form says Ctrl+Enter everywhere.
    shortcut: "mod+enter ctrl+enter",
    visible: (p) => mayInSomeClass(p, "changeGrades"),
  },
  next: {
    kind: "action",
    id: "grade.next",
    labelKey: "work.next",
    keywordsKey: "palette.command.nextStudentKeywords",
    icon: ArrowDownIcon,
    shortcut: "alt+arrowdown",
    visible: grades,
  },
  previous: {
    kind: "action",
    id: "grade.previous",
    labelKey: "work.previous",
    keywordsKey: "palette.command.previousStudentKeywords",
    icon: ArrowUpIcon,
    shortcut: "alt+arrowup",
    visible: grades,
  },
} as const satisfies Record<string, ModuleCommand>;

// The class list and each class's pages. The principal and office can open any class by link;
// teachers, and people whose role covers only some classes, get the menu entry (docs/privacy.md).
export const manifest = {
  id: "roster",
  name: "Classes",
  roles: ["teacher", "admin"],
  pages: [
    { path: "/classes" },
    { path: "/students" },
    { path: "/students/$studentId" },
    { path: "/groups/$groupId", helpSlug: "groups" },
    { path: "/groups/settings", helpSlug: "groups" },
    { path: "/classes/$sectionId/announcements" },
    { path: "/classes/$sectionId/assignments" },
    { path: "/classes/$sectionId/people" },
  ],
  nav: [
    {
      to: "/classes",
      labelKey: "nav.classes",
      hintKey: "navHint.classes",
      icon: UsersIcon,
      helpSlug: "take-attendance",
      sequence: "c",
      // Someone whose role covers only some classes works in them, as a teacher does (issue 383).
      visible: (p) => hasRole(p, "teacher") || sectionsHeld(p, "viewStudents").length > 0,
    },
    // Everyone at school, for the office to find a student or a family (issue 946).
    {
      to: "/students",
      labelKey: "nav.students",
      hintKey: "navHint.students",
      icon: GraduationCapIcon,
      helpSlug: "find-a-student",
      visible: (p) => holds(p, "managePeople"),
    },
    // Groups that aren't classes (issue 483): everyone who may see one. A role that never can, such as
    // Billing, has no entry (issue 962).
    {
      to: "/groups",
      labelKey: "nav.groups",
      hintKey: "navHint.groups",
      icon: UsersRoundIcon,
      helpSlug: "groups",
      visible: (p) =>
        mayManageGroups(p) ||
        holds(p, "viewStudents") ||
        (["teacher", "parent", "student"] as const).some((r) => hasRole(p, r)),
    },
  ],
  widgets: [
    {
      id: "classes.countdown",
      titleKey: "classes.countdown.title",
      roles: ["teacher"],
      homes: ["teacher"],
      width: "wide",
      defaultOrder: 10,
      defaultShown: true,
      component: lazy(() => import("./widgets/countdown.tsx")),
    },
  ],
  commands: [gradeCommands.saveNext, gradeCommands.next, gradeCommands.previous],
  records: {
    group: "palette.groups",
    student: "palette.students",
    class: "palette.classes",
    announcement: "palette.announcements",
  },
  permissions: ["sections.read.own", "roster.read.class", "announcements.read"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
