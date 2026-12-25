import { BookOpenIcon } from "lucide-react";
import { hasRole } from "@school-os/contract";
import type { ModuleManifest } from "@school-os/contract";

// Teachers build units in a class tab; students and parents read them from the menu (issue 193).
export const manifest = {
  id: "units",
  name: "Units",
  roles: ["teacher", "admin", "parent", "student"],
  pages: [
    { path: "/units" },
    { path: "/classes/$sectionId/units", helpSlug: "units" },
    { path: "/classes/$sectionId/syllabus", helpSlug: "units" },
  ],
  nav: [
    {
      to: "/units",
      labelKey: "nav.units",
      hintKey: "navHint.units",
      icon: BookOpenIcon,
      helpSlug: "units",
      visible: (p) => hasRole(p, "parent") || hasRole(p, "student"),
    },
  ],
  commands: [],
  records: { document: "palette.documents" },
  permissions: ["units.read", "units.write"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
