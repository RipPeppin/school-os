import type { ModuleManifest } from "@school-os/contract";

// Curriculum standards on a teacher's work (issue 607): the picker and the list sit inside the units and
// assignments screens, and a class's coverage (issue 608) opens from its Units tab, so no menu entry. Importing sets is the admin module's /standards.
export const manifest = {
  id: "standards",
  name: "Curriculum standards",
  roles: ["teacher", "admin", "parent", "student"],
  pages: [{ path: "/classes/$sectionId/units/coverage", helpSlug: "units" }],
  nav: [],
  commands: [],
  records: {},
  permissions: ["standards.read", "standards.tag"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
