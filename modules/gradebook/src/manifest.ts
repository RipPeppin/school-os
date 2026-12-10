import { GraduationCapIcon } from "lucide-react";
import { hasRole } from "@school-os/contract";
import type { ModuleManifest } from "@school-os/contract";

// Teachers grade their own classes; parents and students see only their own grades (docs/privacy.md).
export const manifest = {
  id: "gradebook",
  name: "Gradebook",
  roles: ["teacher", "admin", "parent", "student"],
  pages: [
    { path: "/grades", title: "Grades" },
    { path: "/classes/$sectionId", title: "Class at a glance" },
    { path: "/classes/$sectionId/grades", title: "Gradebook", helpSlug: "enter-grades" },
  ],
  nav: [
    {
      to: "/grades",
      labelKey: "nav.grades",
      icon: GraduationCapIcon,
      helpSlug: "see-grades",
      visible: (p) => hasRole(p, "parent") || hasRole(p, "student"),
    },
  ],
  permissions: ["grades.read.own", "grades.write.class"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
