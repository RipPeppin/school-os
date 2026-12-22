import type { ModuleManifest } from "@school-os/contract";

// Curriculum standards on a teacher's work (issue 607): the picker and the list sit inside the units and
// assignments screens, so no pages or menu entry. Importing sets is the admin module's /standards.
export const manifest = {
  id: "standards",
  name: "Curriculum standards",
  roles: ["teacher", "admin", "parent", "student"],
  pages: [],
  nav: [],
  commands: [],
  records: {},
  permissions: ["standards.read", "standards.tag"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
