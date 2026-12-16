import { UsersIcon, UsersRoundIcon } from "lucide-react";
import { hasRole, sectionsHeld } from "@school-os/contract";
import type { ModuleManifest } from "@school-os/contract";

// The class list and each class's pages. The principal and office can open any class by link;
// teachers, and people whose role covers only some classes, get the menu entry (docs/privacy.md).
export const manifest = {
  id: "roster",
  name: "Classes",
  roles: ["teacher", "admin"],
  pages: [
    { path: "/classes", title: "Your classes" },
    { path: "/classes/$sectionId/announcements", title: "Announcements" },
    { path: "/classes/$sectionId/assignments", title: "Assignments" },
    { path: "/classes/$sectionId/people", title: "People" },
    { path: "/groups", title: "Groups" },
  ],
  nav: [
    {
      to: "/classes",
      labelKey: "nav.classes",
      icon: UsersIcon,
      helpSlug: "take-attendance",
      sequence: "c",
      // Someone whose role covers only some classes works in them, as a teacher does (issue 383).
      visible: (p) => hasRole(p, "teacher") || sectionsHeld(p, "viewStudents").length > 0,
    },
    // Groups that aren't classes (issue 483): every staff member sees the ones they may.
    { to: "/groups", labelKey: "nav.groups", icon: UsersRoundIcon, helpSlug: "groups" },
  ],
  permissions: ["sections.read.own", "roster.read.class", "announcements.read"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
