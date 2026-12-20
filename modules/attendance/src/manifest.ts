import type { ModuleManifest } from "@school-os/contract";
import { classToolIcon } from "@school-os/ui/lib/icons";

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
  commands: [
    {
      kind: "navigate-in-class",
      to: "/classes/$sectionId/attendance",
      ability: "takeAttendance",
      labelKey: "palette.command.takeAttendance",
      keywordsKey: "palette.command.takeAttendanceKeywords",
      icon: classToolIcon.attendance,
    },
  ],
  records: {},
  permissions: ["attendance.read.class", "attendance.write.class"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
