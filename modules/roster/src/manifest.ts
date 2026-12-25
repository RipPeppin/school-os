import { UsersIcon } from "lucide-react";
import { hasRole } from "@school-os/contract";
import type { ModuleManifest } from "@school-os/contract";

// The class list and each class's pages. The principal and office can open any class by link;
// only teachers get the menu entry (docs/privacy.md).
export const manifest = {
  id: "roster",
  name: "Classes",
  roles: ["teacher", "admin"],
  pages: [
    { path: "/classes", title: "Your classes" },
    { path: "/classes/$sectionId/announcements", title: "Announcements" },
    { path: "/classes/$sectionId/assignments", title: "Assignments" },
    { path: "/classes/$sectionId/people", title: "People" },
  ],
  nav: [
    {
      to: "/classes",
      labelKey: "nav.classes",
      icon: UsersIcon,
      helpSlug: "take-attendance",
      visible: (p) => hasRole(p, "teacher"),
    },
  ],
  permissions: ["sections.read.own", "roster.read.class", "announcements.read"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
