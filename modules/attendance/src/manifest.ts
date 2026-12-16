import type { ModuleManifest } from "@school-os/contract";

// Reached from inside a class or a group (issue 511), not the menu. The office keeps the daily register (docs/privacy.md).
export const manifest = {
  id: "attendance",
  name: "Attendance",
  roles: ["teacher", "admin"],
  pages: [
    { path: "/classes/$sectionId/attendance", title: "Attendance", helpSlug: "take-attendance" },
    { path: "/groups/$groupId/attendance", title: "Attendance", helpSlug: "groups" },
  ],
  nav: [],
  permissions: ["attendance.read.class", "attendance.write.class"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
